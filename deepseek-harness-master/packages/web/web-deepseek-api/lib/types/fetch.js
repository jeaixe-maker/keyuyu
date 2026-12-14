import { DEEPSEEK_WEB_API_GUIDANCE } from "./search.js";
import { dispatchDeepSeekWeb, hasDeepSeekWebCredential, invalidResponse, isRecord, } from "./transport.js";
/** Stable id the Fetch API provider registers under in the fetch registry. */
export const DEEPSEEK_FETCH_API_PROVIDER_ID = 'deepseek-fetch-api';
/**
 * Fetch page Markdown through the DeepSeek Fetch API. The API reports neither the
 * target's status nor a final URL, and it fails when the target yields no usable
 * content, so a success is the requested page retrieved with HTTP 200.
 */
export class DeepSeekFetchApiProvider {
    resolveOptions;
    id = DEEPSEEK_FETCH_API_PROVIDER_ID;
    /** @param resolveOptions - the options for the NEXT fetch, read once at each fetch's entry. */
    constructor(resolveOptions) {
        this.resolveOptions = resolveOptions;
    }
    available() {
        const options = this.resolveOptions();
        return hasDeepSeekWebCredential(options) && URL.canParse(options.baseURL);
    }
    fetch(request, signal) {
        const options = this.resolveOptions();
        return dispatchDeepSeekWeb(options, {
            endpoint: `${options.baseURL.replace(/\/+$/u, '')}/fetch`,
            body: { url: request.url },
            decode: (payload) => {
                if (!isRecord(payload) || typeof payload.content !== 'string')
                    throw invalidResponse();
                return { url: request.url, statusCode: 200, body: { kind: 'text', content: payload.content }, truncated: false };
            },
            guidance: { subject: 'Fetch', ...DEEPSEEK_WEB_API_GUIDANCE },
        }, signal);
    }
}
//# sourceMappingURL=fetch.js.map