import { createCuaApi } from "./api.js";
/**
 * Connect the object API without owning an evaluator or its lifetime.
 * @param getTool - Resolves the current execution's tools.cua binding on every operation; do not capture a completed execution's binding.
 * @param onText - Optional text output captured by the caller's execution environment.
 * @returns App objects retaining tool approval, logging, image delivery and screenshot metadata. Rejections propagate without retries.
 */
export function connectCua(getTool, onText) {
    return createCuaApi(operation => getTool()(operation), {
        text: value => onText?.(value),
        // The standard tools.cua result already carries the screenshot attachment.
        image: () => { },
    });
}
//# sourceMappingURL=bridge.js.map