/** Browser plugin owning ZIP download and Markdown copy state, plus feedback controls. */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store';
import { SessionLogDownloadController } from "./controller.js";
import { SessionMarkdownCopyController } from "./copy-controller.js";
import { SessionMarkdownCopyToast } from "./CopyToast.js";
import { SessionLogDownloadHeaderAction } from "./HeaderAction.js";
import { en, ja, es, fr, de, ru, pt, NS, zh } from "./locales.js";
export const inject = ['slots', 'locale'];
/**
 * Provide the download controller and mount its modal, the Markdown copy
 * controller and its root toast, and both Header actions.
 * @param ctx - browser context carrying slots and locale services.
 */
export function apply(ctx) {
    const controller = new SessionLogDownloadController();
    const copyController = new SessionMarkdownCopyController();
    ctx.provide('sessionLogDownload', controller);
    ctx.effect(() => async () => { await controller.dispose(); }, 'session-log-download: browser download lifecycle');
    ctx.effect(() => async () => { await copyController.dispose(); }, 'session-log-download: browser Markdown copy lifecycle');
    ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'session-log-download: browser dictionaries');
    const feedbackAvailable = createSnapshotStore(false);
    ctx.inject(['feedbackUi'], (scope) => {
        scope.effect(() => {
            feedbackAvailable.set(true);
            return () => { feedbackAvailable.set(false); };
        }, 'session-log-download: feedback availability');
    });
    ctx.on('command/executed', (sessionId, commandName, result) => {
        if (commandName === 'export' && result.kind === 'success')
            void controller.download(sessionId);
    });
    ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'session-log-download.copy-toast',
        locale: NS,
        inject: () => ({
            hooks: { sessionMarkdownCopy: copyController.store },
            dismiss: () => { copyController.dismiss(); },
        }),
    }, SessionMarkdownCopyToast));
    ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
        name: 'conversation.session.header.utilities',
        id: 'session-log-download',
        locale: NS,
        inject: () => ({
            hooks: {
                sessionLogDownload: controller.store,
                sessionMarkdownCopy: copyController.store,
                feedbackAvailable,
            },
            request: (sessionId) => controller.download(sessionId),
            copyMarkdown: (sessionId) => copyController.copy(sessionId),
            dismiss: (sessionId) => { controller.dismiss(sessionId); },
            // The feedback plugin can unload between the menu render and this click.
            openFeedback: (sessionId) => { ctx.get('feedbackUi')?.openSession(sessionId); },
        }),
    }, SessionLogDownloadHeaderAction));
}
//# sourceMappingURL=index.js.map