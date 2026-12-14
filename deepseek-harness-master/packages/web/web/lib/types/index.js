/**
 * Service Definition for the web access capability seam (`ctx.web`): registries and provider-selecting execution for search and
 * fetch. Duplicate ids are rejected. At execution time, a configured provider must exist and
 * be usable; without one, exactly one usable provider is required, so selection never depends
 * on registration order.
 * @module @deepseek-ai/dsh-web
 */
import { Service } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { WebError } from "./types.js";
export { WebError, } from "./types.js";
/**
 * The web access service. Registered as `ctx.web` (one instance per context).
 *
 * Selection semantics (resolved at execution time, never order-dependent):
 * - A configured id that is registered and `available()` → that provider.
 * - A configured id not registered → `WEB_PROVIDER_CONFIGURED_MISSING`.
 * - A configured id registered but unavailable →
 *   `WEB_PROVIDER_CONFIGURED_UNAVAILABLE`.
 * - No id configured, exactly one registered usable provider → that provider.
 * - No id configured, multiple usable providers → `WEB_PROVIDER_AMBIGUOUS`.
 * - No id configured, no usable provider → `WEB_PROVIDER_UNAVAILABLE`.
 */
export class WebRuntime extends Service {
    config;
    /**
     * Provider selection config. Operational env overrides feed the SAME fields:
     * `$DSH_WEB_SEARCH_PROVIDER` / `$DSH_WEB_FETCH_PROVIDER` are equivalent to
     * `searchProvider` / `fetchProvider` and are NOT a hidden priority chain.
     */
    static Config = z.object({
        searchProvider: z.string().volatile(),
        fetchProvider: z.string().volatile(),
    });
    searchProviders = new Map();
    fetchProviders = new Map();
    searchProviderEnv;
    fetchProviderEnv;
    constructor(ctx, config) {
        super(ctx, 'web');
        this.config = config;
        this.searchProviderEnv = process.env.DSH_WEB_SEARCH_PROVIDER;
        this.fetchProviderEnv = process.env.DSH_WEB_FETCH_PROVIDER;
    }
    /**
     * Register a search provider. Throws {@link WebError} `WEB_DUPLICATE_PROVIDER`
     * if its id is already registered for search. Returns a disposer; disposed
     * with the calling fiber.
     * @param provider - the provider; its `id` is the registry key.
     * @returns the disposer that unregisters the provider.
     */
    registerSearchProvider(provider) {
        return this.registerProvider(this.searchProviders, provider);
    }
    /**
     * Register a fetch provider. Throws {@link WebError} `WEB_DUPLICATE_PROVIDER`
     * if its id is already registered for fetch. Returns a disposer; disposed
     * with the calling fiber.
     * @param provider - the provider; its `id` is the registry key.
     * @returns the disposer that unregisters the provider.
     */
    registerFetchProvider(provider) {
        return this.registerProvider(this.fetchProviders, provider);
    }
    registerProvider(store, provider) {
        if (store.has(provider.id)) {
            throw new WebError(`a web provider with id "${provider.id}" is already registered`, 'WEB_DUPLICATE_PROVIDER');
        }
        const dispose = this.ctx.effect(function* () {
            store.set(provider.id, provider);
            yield () => store.delete(provider.id);
        }, 'web.registerProvider()');
        // ctx.effect's disposer returns Promise<void>; our disposer API is
        // synchronous fire-and-forget — discard the (always-resolved) promise.
        return () => void dispose();
    }
    /**
     * Run one search through the selected provider. Resolves the provider at call
     * time with the selection rules above; throws {@link WebError} when the
     * capability cannot run. The seam enforces `request.maxResults` on the result:
     * if the provider over-returns, `sources[]` is truncated and `truncated` set.
     * @param request - the query and optional result limit.
     * @param signal - optional cancellation signal forwarded to the provider.
     * @returns the provider's results, capped to `request.maxResults`.
     */
    async search(request, signal) {
        const result = await this.selectSearchProvider().search(request, signal);
        return capSources(result, request.maxResults);
    }
    /**
     * Whether the provider `search()` would select can authenticate a search made for a
     * model request on the `llmProvider` chat route. Asks only that provider's `ready()`;
     * one without `ready()` counts as ready. Makes no network calls. A selection failure
     * answers true, because `search()` reports that failure as a structured `WebError`.
     * @param llmProvider - the provider route id of the model request, when known.
     * @returns false only when the selected provider reports that it cannot authenticate.
     */
    async searchReady(llmProvider) {
        return await selectedProviderReady(() => this.selectSearchProvider(), llmProvider);
    }
    /** Select the search provider with the rules above, throwing the matching {@link WebError}. */
    selectSearchProvider() {
        const configuredId = this.config.searchProvider.get() ?? this.searchProviderEnv;
        return resolveProvider({
            providers: this.searchProviders,
            ...configuredId !== undefined ? { configuredId } : {},
        });
    }
    /**
     * Retrieve one URL through the selected provider. Resolves the provider at
     * call time with the selection rules above; throws {@link WebError} when the
     * capability cannot run. A non-2xx response is a result, not a throw.
     * @param request - the URL plus retrieval options.
     * @param signal - optional cancellation signal forwarded to the provider.
     * @returns the retrieval outcome; non-2xx responses resolve descriptively.
     */
    async fetch(request, signal) {
        return await this.selectFetchProvider().fetch(request, signal);
    }
    /**
     * Whether the provider `fetch()` would select can authenticate a fetch made for a
     * model request on the `llmProvider` chat route. Asks only that provider's `ready()`;
     * one without `ready()` counts as ready. Makes no network calls. A selection failure
     * answers true, because `fetch()` reports that failure as a structured `WebError`.
     * @param llmProvider - the provider route id of the model request, when known.
     * @returns false only when the selected provider reports that it cannot authenticate.
     */
    async fetchReady(llmProvider) {
        return await selectedProviderReady(() => this.selectFetchProvider(), llmProvider);
    }
    /** Select the fetch provider with the rules above, throwing the matching {@link WebError}. */
    selectFetchProvider() {
        const configuredId = this.config.fetchProvider.get() ?? this.fetchProviderEnv;
        return resolveProvider({
            providers: this.fetchProviders,
            ...configuredId !== undefined ? { configuredId } : {},
        });
    }
}
/**
 * Ask the provider an operation selects whether it can authenticate for one chat route.
 * @param select - the operation's selection; throws its {@link WebError} when no provider qualifies.
 * @param llmProvider - the provider route id of the model request, when known.
 * @returns the provider's answer; true when it has no `ready()` or selection fails, because the
 *   operation reports that failure itself.
 */
async function selectedProviderReady(select, llmProvider) {
    let provider;
    try {
        provider = select();
    }
    catch (_selectionFailure) {
        return true; /* The operation surfaces the same failure when called. */
    }
    return await provider.ready?.(llmProvider) ?? true;
}
/** Resolve the selected provider or throw the matching {@link WebError}. */
function resolveProvider(selection) {
    const { configuredId, providers } = selection;
    if (configuredId !== undefined) {
        const provider = providers.get(configuredId);
        if (!provider) {
            throw new WebError(`configured web provider "${configuredId}" is not registered`, 'WEB_PROVIDER_CONFIGURED_MISSING');
        }
        if (!provider.available()) {
            throw new WebError(`configured web provider "${configuredId}" is registered but unavailable`, 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE');
        }
        return provider;
    }
    const usable = [...providers.values()].filter(provider => provider.available());
    const [single] = usable;
    if (single === undefined) {
        throw new WebError('no usable web provider is registered', 'WEB_PROVIDER_UNAVAILABLE');
    }
    if (usable.length > 1) {
        const ids = usable.map(provider => provider.id).join(', ');
        throw new WebError(`multiple usable web providers are registered (${ids}); configure one explicitly`, 'WEB_PROVIDER_AMBIGUOUS');
    }
    return single;
}
/** Enforce `maxResults` on a search result: truncate `sources[]` and flag it. */
function capSources(result, maxResults) {
    if (maxResults === undefined || result.sources.length <= maxResults)
        return result;
    return { ...result, sources: result.sources.slice(0, maxResults), truncated: true };
}
export default WebRuntime;
//# sourceMappingURL=index.js.map