import { type FetchLimits, type GitTransports } from './fetchers.ts';
import { type Display } from './metadata.ts';
import type { Source } from './sources.ts';
/** One generated version, in the field order of the format. */
export interface GeneratedVersion {
    readonly version: string;
    readonly publishTimestamp: number;
    readonly source: Readonly<Record<string, string>>;
    readonly engines?: {
        readonly dsh: string;
    };
}
/** One generated plugin, in the field order of the format. */
export interface GeneratedEntry extends Display {
    readonly name: string;
    readonly versions: readonly GeneratedVersion[];
}
/** Everything one run needs besides the network. */
export interface GenerateOptions {
    readonly sources: readonly Source[];
    readonly cacheDir: string;
    /** npm registry base URL ending in `/`. */
    readonly registry: string;
    /** Whether versions name `registry`; false for the public registry, which clients use by default. */
    readonly recordRegistry: boolean;
    readonly title: string;
    readonly description?: string;
    readonly inlineIconBytes: number;
    readonly limits: FetchLimits;
    readonly concurrency: number;
    readonly warn: (message: string) => void;
    /** Git transports allowed besides none; `['https', 'ssh']` when absent. Tests add `file` for local repositories. */
    readonly gitTransports?: GitTransports;
}
/** A finished run: the index document, the icon files it refers to, and the sources that could not be read. */
export interface GenerateResult {
    readonly index: {
        readonly format: 1;
        readonly title: string;
        readonly description?: string;
        readonly plugins: readonly GeneratedEntry[];
    };
    /** Icon files by index-relative path; contents live under the cache. */
    readonly icons: ReadonlyMap<string, string>;
    readonly failures: readonly string[];
}
/**
 * Generate an index. A source that cannot be read keeps its last successful result, so a transient outage does not
 * drop plugins; it is still reported in `failures`.
 * @param options - sources, cache, and limits.
 * @returns the index document, the icon files it refers to, and the failed sources in list order.
 */
export declare function generate(options: GenerateOptions): Promise<GenerateResult>;
//# sourceMappingURL=generate.d.ts.map