/** Shared CUA tool execution, application consent, and object-runtime integration. */
import { join } from 'node:path';
import { Buffer } from 'node:buffer';
import { tmpdir } from 'node:os';
import { withFileLock } from '@deepseek-ai/dsh-atomic-write';
import Schema from '@deepseek-ai/schemastery';
import { ComputerUseProviderName } from '@deepseek-ai/dsh-computer-use/brand';
import { admitEncodedImages } from '@deepseek-ai/dsh-attachment';
import { z } from 'zod';
import { NativeClient, NativeError } from "./native-client.js";
import { ApplicationAuthorizationResult, installCuaAccess } from "./access.js";
import { ApplicationIcon, AppResult, NativeScreenshotResult, Request, StateResult, WindowsResult } from "./protocol.js";
import { CuaCoordinates } from "./coordinates.js";
import { createScope } from '@deepseek-ai/dsh-scope';
export { CuaAccess } from "./access.js";
/** Validated host configuration; no driver is downloaded at runtime. */
export const CuaConfig = Schema.object({
    agentPreset: Schema.union([Schema.string().min(1), Schema.const(false)]).default('ptc'),
    allowedApps: Schema.array(Schema.object({
        id: Schema.string().pattern(/^[a-f0-9]{64}$/).required(),
        name: Schema.string().required(), executablePath: Schema.string().min(1).required(),
    })).default([]).volatile(),
    helperPath: Schema.string(),
    buildTimeoutMs: Schema.number().step(1).min(1).max(2 ** 31 - 1).default(300_000),
    timeoutMs: Schema.number().step(1).min(1).max(2 ** 31 - 1).default(30_000),
    connectTimeoutMs: Schema.number().step(1).min(1).max(2 ** 31 - 1).default(5000),
    screenshotTimeoutMs: Schema.number().step(1).min(1).max(2 ** 31 - 1).default(5000),
    axTimeoutMs: Schema.number().step(1).min(1).max(2 ** 31 - 1).default(3000),
    maxAppMatches: Schema.number().step(1).min(1).max(1000).default(20),
    maxClipboardBytes: Schema.number().step(1).min(1024).default(32 * 1024 * 1024),
    pasteReadTimeoutMs: Schema.number().step(1).min(1).max(2 ** 31 - 1).default(1000),
    maxRequestBytes: Schema.number().step(1).min(1024).default(1024 * 1024),
    dragDurationMs: Schema.number().step(1).min(1).max(5000).default(400),
    maxClickHoldMs: Schema.number().step(1).min(0).max(2 ** 31 - 1).default(5000),
    dragSteps: Schema.number().step(1).min(1).max(240).default(20),
    maxResponseBytes: Schema.number().step(1).min(1024).default(32 * 1024 * 1024),
    textEventIntervalMs: Schema.number().min(0).max(1000).default(0.25),
    graceMs: Schema.number().step(1).min(1).max(2 ** 31 - 1).default(3000),
    maxElements: Schema.number().step(1).min(1).max(10000).default(2000),
    maxDepth: Schema.number().step(1).min(1).max(100).default(25),
});
function executionAgent(execution) {
    if (!execution.agent)
        throw new Error('dsh-cua requires an agent-owned execution');
    return execution.agent;
}
/** Native values stay available to programs; only metadata and the stored image enter model content. */
function renderResult(args, value) {
    if (args.method !== 'screenshot')
        return [{ type: 'text', text: JSON.stringify(value) }];
    const { data: _data, mimeType: _mimeType, attachment, ...metadata } = value;
    return [{ type: 'text', text: JSON.stringify(metadata) }, { type: 'image', attachment }];
}
/** Resolve the exact calling model and attachment store before requesting a screenshot. */
async function screenshotStore(ctx, execution) {
    const attachments = ctx.get('attachments');
    if (!attachments)
        throw new Error('CUA screenshots require an attachment store');
    const agent = execution.agent;
    const routed = agent.session.requestHeader()?.config;
    const provider = routed?.provider ?? agent.options.provider;
    const model = routed?.model ?? agent.options.model;
    const llm = ctx.get('llm');
    if (provider === undefined || model === undefined || llm === undefined)
        throw new Error('CUA screenshot model route could not be resolved');
    const info = await llm.resolveModelInfo(provider, model, execution.signal);
    execution.signal.throwIfAborted();
    if (!info.inputModalities?.includes('image'))
        throw new Error(`CUA screenshots require model "${model}" to declare image input`);
    return { attachments, target: (image) => llm.imageRequestTarget(provider, model, image) };
}
/**
 * Install authorized CUA calls and Agent-owned native connections.
 * @param ctx - Provider context with computer-use, subprocess, tools, prompt, and Agent services.
 * @param config - Validated resource limits and live application grants.
 * @param backend - Platform-owned executable, connection factory, and instructions.
 */
export function installCua(ctx, config, backend) {
    const { helperPath } = backend;
    const guidance = `${backend.guidance}\n\nMaximum click holdMs: ${config.maxClickHoldMs} ms.`;
    const native = {
        helperPath, cwd: process.cwd(), timeoutMs: config.timeoutMs, axTimeoutMs: config.axTimeoutMs,
        connectTimeoutMs: config.connectTimeoutMs, screenshotTimeoutMs: config.screenshotTimeoutMs,
        maxRequestBytes: config.maxRequestBytes, maxResponseBytes: config.maxResponseBytes, graceMs: config.graceMs,
        textEventIntervalMs: config.textEventIntervalMs, maxClickHoldMs: config.maxClickHoldMs,
    };
    const entryId = ctx.fiber.entry?.options.id;
    ctx.inject(['settings'], scope => scope.effect(() => scope.settings.configure({ auto: false }, ctx.fiber)));
    const access = installCuaAccess(ctx, {
        settingsNamespace: entryId ?? null,
        native, createChannel: backend.createChannel,
        grants: () => config.allowedApps.get().map(grant => ({ ...grant, id: grant.id })),
        get save() {
            const settings = ctx.get('settings');
            if (entryId === undefined || settings === undefined)
                return undefined;
            const descriptor = settings.describe().find(entry => entry.ns === entryId);
            if (!descriptor)
                return undefined;
            return async (grants) => {
                await settings.mutate(entryId, [{ op: 'set', path: ['allowedApps'], value: grants }], descriptor.revision);
            };
        },
    });
    const clients = new Map();
    const lifetime = new AbortController();
    const pending = new Map();
    const ownerCleanups = new Map();
    const closedOwners = new WeakSet();
    function ownerFor(agent) {
        if (closedOwners.has(agent) || ctx.agents.get(agent.id) !== agent)
            throw new Error('dsh-cua agent has been disposed');
        const existing = ownerCleanups.get(agent);
        if (existing)
            return existing;
        const controller = new AbortController();
        let closing;
        const close = () => {
            closedOwners.add(agent);
            controller.abort();
            return closing ??= Promise.resolve().then(async () => {
                try {
                    await clients.get(agent)?.dispose();
                }
                finally {
                    await Promise.allSettled([...pending].filter(([, owner]) => owner === agent).map(([task]) => task));
                    clients.delete(agent);
                    access.forget(agent);
                    ownerCleanups.delete(agent);
                }
            });
        };
        const release = agent.ctx.effect(() => close, 'dsh-cua.agent');
        const owner = { close, release, signal: controller.signal, coordinates: new CuaCoordinates() };
        ownerCleanups.set(agent, owner);
        return owner;
    }
    ctx.effect(function* () {
        yield ctx.computerUse.register(ComputerUseProviderName('dsh-cua'));
        yield async () => {
            lifetime.abort();
            const permissions = Promise.allSettled([access.dispose()]);
            await Promise.allSettled(pending.keys());
            const owners = [...ownerCleanups.values()];
            const results = await Promise.allSettled(owners.map(owner => owner.close()));
            const releases = await Promise.allSettled(owners.map(owner => owner.release()));
            const errors = [];
            for (const result of [...await permissions, ...results, ...releases])
                if (result.status === 'rejected')
                    errors.push(result.reason);
            if (errors.length > 0)
                throw new AggregateError(errors, 'dsh-cua helper cleanup failed');
        };
        const callNative = async (request, execution) => {
            const { method, params: parsedParams } = request;
            const params = execution.coordinates.parameters(request);
            const agent = execution.agent;
            const signal = execution.signal;
            signal.throwIfAborted();
            const client = execution.nativeClient;
            const nativeParams = method === 'findApps'
                ? { ...params, maxAppMatches: config.maxAppMatches }
                : method === 'paste'
                    ? { ...params, maxClipboardBytes: config.maxClipboardBytes, pasteReadTimeoutMs: config.pasteReadTimeoutMs,
                        maxElements: config.maxElements, maxDepth: config.maxDepth }
                    : method === 'getState'
                        ? { ...params, maxElements: config.maxElements, maxDepth: config.maxDepth }
                        : method === 'drag' ? { ...params, durationMs: config.dragDurationMs, steps: config.dragSteps }
                            : params;
            const requestNative = () => client.request(method, nativeParams, signal, execution.callId);
            if (method === 'screenshot') {
                const { attachments, target } = await screenshotStore(ctx, execution);
                const screenshot = NativeScreenshotResult.parse(await requestNative());
                signal.throwIfAborted();
                const refs = await admitEncodedImages(attachments, [{ data: screenshot.data, mediaType: screenshot.mimeType }]);
                signal.throwIfAborted();
                const attachment = refs[0];
                const original = attachment.originalDimensions ?? attachment;
                if (original.width !== screenshot.pixelWidth || original.height !== screenshot.pixelHeight) {
                    throw new NativeError('NATIVE_PROTOCOL', 'Native screenshot dimensions disagree with its decoded image');
                }
                const image = await attachments.readImageRequest(attachment, target(attachment), signal);
                signal.throwIfAborted();
                execution.coordinates.screenshot(parsedParams.appHandle, screenshot.windowId, screenshot.bounds, image);
                return { ...screenshot, mimeType: image.mediaType, data: Buffer.from(image.data).toString('base64'),
                    pixelWidth: image.width, pixelHeight: image.height, coordinateSpace: 'screenshot-pixels', attachment };
            }
            const result = method === 'paste'
                ? await withFileLock(join(tmpdir(), 'dsh-cua-system-clipboard'), requestNative, { waitMs: config.timeoutMs, signal })
                : await requestNative();
            if (method === 'getApp') {
                const prepared = AppResult.extend({ pid: AppResult.shape.pid.nullable() }).parse(result);
                const { authorization, applicationIcon } = z.object({ authorization: ApplicationAuthorizationResult,
                    applicationIcon: ApplicationIcon.optional(),
                }).parse(result);
                await access.select(agent, client, prepared.appHandle, authorization, signal, applicationIcon);
                signal.throwIfAborted();
                const selected = prepared.pid === null
                    ? AppResult.parse(await access.run(client, prepared.appHandle, signal, signal => client.request('launchApp', { appHandle: prepared.appHandle }, signal, execution.callId)))
                    : AppResult.parse(prepared);
                if (selected.appHandle !== prepared.appHandle)
                    throw new NativeError('NATIVE_PROTOCOL', 'Launched application has another handle');
                return selected;
            }
            signal.throwIfAborted();
            if (method === 'getCapabilities')
                return { ...z.record(z.string(), z.json()).parse(result), coordinateSpace: 'screenshot-pixels' };
            if (method === 'getState') {
                const state = StateResult.parse(result);
                execution.coordinates.observe(state.appHandle, state.windows, state.windowId ?? undefined);
                return state;
            }
            if (method === 'listWindows')
                execution.coordinates.observe(parsedParams.appHandle, WindowsResult.parse(result));
            return result;
        };
        const tool = {
            name: 'cua', description: backend.description,
            parameters: { ...z.record(z.string(), z.json()).parse(z.toJSONSchema(Request)), type: 'object' },
            output: { schema: {}, render: renderResult },
            async execute(args, execution) {
                const request = Request.parse(args);
                const agent = executionAgent(execution);
                execution.signal.throwIfAborted();
                lifetime.signal.throwIfAborted();
                const owner = ownerFor(agent);
                const signal = AbortSignal.any([execution.signal, lifetime.signal, owner.signal]);
                signal.throwIfAborted();
                const operation = (async () => {
                    const previous = clients.get(agent);
                    if (previous?.disposed)
                        await previous.dispose();
                    signal.throwIfAborted();
                    let client = clients.get(agent);
                    if ('appHandle' in request.params && !client) {
                        throw new NativeError('APP_ACCESS_REQUIRED', 'Select the application with getApp before reading or controlling it');
                    }
                    if (!client || (client.disposed && !('appHandle' in request.params))) {
                        client = new NativeClient(ctx, native, backend.createChannel, (message) => { ctx.logger.debug(message); });
                        clients.set(agent, client);
                        owner.coordinates = new CuaCoordinates();
                    }
                    const nativeClient = client;
                    const dispatch = async (signal) => {
                        const scoped = { ...execution, agent, signal, nativeClient, coordinates: owner.coordinates };
                        const result = await callNative(request, scoped);
                        signal.throwIfAborted();
                        return result;
                    };
                    return 'appHandle' in request.params
                        ? access.run(nativeClient, request.params.appHandle, signal, dispatch)
                        : dispatch(signal);
                })();
                pending.set(operation, agent);
                try {
                    return await operation;
                }
                finally {
                    pending.delete(operation);
                }
            },
        };
        const prompt = {
            name: 'computer-use:dsh-cua', order: ctx.systemPrompt.getSectionOrder('TOOL_COMPUTER_USE'),
            text: () => ctx.get('ptcRuntime')?.programFormat !== 'repl' ? guidance : `${guidance}

Persistent PTC initialization:
var { connectCua } = await import(${JSON.stringify(new URL('../lib/bridge.js', import.meta.url).href)});
var cua = connectCua(() => tools.cua, text => console.log(text));`,
        };
        const register = (scope) => {
            scope.tools.register(tool);
            scope.systemPrompt.section(prompt);
        };
        if (config.agentPreset === false)
            register(ctx);
        else {
            const consumer = ctx.inject(['agentPresets'], async (presetCtx) => {
                const scopes = new Map();
                const sync = async (agent) => {
                    const previous = scopes.get(agent);
                    if (presetCtx.agentPresets.composedPreset(agent.ctx) !== config.agentPreset) {
                        scopes.delete(agent);
                        await previous?.dispose();
                        return;
                    }
                    if (previous !== undefined)
                        return;
                    const scope = createScope(agent.ctx, agent);
                    scopes.set(agent, scope);
                    scope.ctx.effect(() => () => {
                        if (scopes.get(agent) === scope)
                            scopes.delete(agent);
                    }, 'cua.agent-tools');
                    register(scope.ctx);
                };
                presetCtx.effect(() => async () => { await Promise.all([...scopes.values()].map(scope => scope.dispose())); }, 'cua.agent-tools');
                presetCtx.on('agent/created', async ({ agent }) => { await sync(agent); });
                presetCtx.on('agent-preset/selected', (id) => {
                    const agent = presetCtx.agents.get(id);
                    if (agent !== undefined)
                        void sync(agent).catch((error) => { presetCtx.logger.warn(`CUA tool scope update failed: ${String(error)}`); });
                });
                await Promise.all(presetCtx.agents.list().map(sync));
            });
            yield () => consumer.dispose();
        }
    }, 'dsh-cua.runtime');
}
/** Host marker for the optional Client contribution; platform providers install native execution separately. */
export function apply() { }
//# sourceMappingURL=index.js.map