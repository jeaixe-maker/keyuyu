import { createProcessRpc } from "./rpc.js";
import { runProgram } from "./bootstrap.js";
import { clearProgramEnvironment } from "./environment.js";
/**
 * Serve one run and retain the endpoint until the host receives its result and closes it.
 * @param stream - Inherited, already-adopted control endpoint.
 * @param maxMessageBytes - Host-validated maximum message and queued-write bytes.
 * @param processState - Environment, output streams and exit status of this Node child.
 * @returns After host shutdown or a transport failure closes the endpoint.
 */
export async function runNodeMain(stream, maxMessageBytes, processState) {
    if (!Number.isSafeInteger(maxMessageBytes) || maxMessageBytes <= 0)
        throw new Error('invalid control message limit');
    clearProgramEnvironment(processState);
    const hostClosed = Promise.withResolvers();
    // Set once the result is returned or the endpoint closes; binding calls then never settle and output is dropped.
    let ended = false;
    const unsettled = new Promise(() => { });
    const connection = createProcessRpc(stream, maxMessageBytes, {
        async run(_cwd, data) {
            const result = await runProgram({
                invoke: (global, name, args) => ended ? unsettled : connection.invoke(global, name, args).catch((error) => {
                    // Closure rejects outstanding calls; an unawaited one would crash the child into the result logs.
                    if (ended)
                        return unsettled;
                    throw error;
                }),
                log: (text) => { if (!ended)
                    void connection.log(text); },
                outputLimit: () => { if (!ended)
                    void connection.outputLimit(); },
            }, data, processState);
            ended = true;
            return result;
        },
    }, ['ready', 'log', 'outputLimit'], (_error, kind) => {
        if (!ended || kind === 'protocol')
            processState.exitCode = 1;
        ended = true;
        hostClosed.resolve();
    });
    await connection.ready();
    await hostClosed.promise;
}
//# sourceMappingURL=process.js.map