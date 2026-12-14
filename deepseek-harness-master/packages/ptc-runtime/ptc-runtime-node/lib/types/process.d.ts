/** Node child execution through typed host and program RPC methods. */
import type { Duplex } from 'node:stream';
import type { PatchableStream } from './bootstrap.ts';
/** Process-owned environment and output streams consumed by the child bootstrap. */
export interface ProgramProcess {
    env: NodeJS.ProcessEnv;
    stdout: PatchableStream;
    stderr: PatchableStream;
    exitCode: string | number | null | undefined;
}
/**
 * Serve one run and retain the endpoint until the host receives its result and closes it.
 * @param stream - Inherited, already-adopted control endpoint.
 * @param maxMessageBytes - Host-validated maximum message and queued-write bytes.
 * @param processState - Environment, output streams and exit status of this Node child.
 * @returns After host shutdown or a transport failure closes the endpoint.
 */
export declare function runNodeMain(stream: Duplex, maxMessageBytes: number, processState: ProgramProcess): Promise<void>;
//# sourceMappingURL=process.d.ts.map