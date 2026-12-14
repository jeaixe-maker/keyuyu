import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Button, IconCopyOutlineRegular, IconDownloadOutlineRegular, IconEllipsisOutlineRegular, IconPaperPlaneOutlineRegular, Menu, } from '@deepseek-ai/dsh-client-ui-primitives';
import { SessionLogDownloadDialog } from "./Dialog.js";
import css from './HeaderAction.module.css';
/**
 * Render the Session Header menu with Markdown copy, download, and optional
 * feedback actions.
 * @param props - Session runtime, download and copy state, and localized copy.
 * @returns the persistent Header action and Session-scoped dialog.
 */
export function SessionLogDownloadHeaderAction(props) {
    const { sessionId, useSessionLogDownload, useSessionMarkdownCopy, useFeedbackAvailable, request, copyMarkdown, openFeedback, t, } = props;
    const feedbackAvailable = useFeedbackAvailable(value => value);
    const entry = useSessionLogDownload(state => state.bySession[String(sessionId)]);
    const copying = useSessionMarkdownCopy(state => state.copying);
    const busy = entry?.status === 'downloading';
    const [open, setOpen] = useState(false);
    return (_jsxs(_Fragment, { children: [_jsx(Menu, { open: open, align: "end", dense: true, onClose: () => { setOpen(false); }, items: [
                    { id: 'copy', label: t('menu.copyMarkdown'), icon: _jsx(IconCopyOutlineRegular, {}), disabled: copying },
                    { id: 'download', label: t('menu.download'), icon: _jsx(IconDownloadOutlineRegular, {}), disabled: busy },
                    ...feedbackAvailable ? [{ id: 'feedback', label: t('menu.feedback'), icon: _jsx(IconPaperPlaneOutlineRegular, {}) }] : [],
                ], onSelect: (id) => {
                    setOpen(false);
                    if (id === 'feedback')
                        openFeedback(sessionId);
                    else if (id === 'copy')
                        void copyMarkdown(sessionId);
                    else
                        void request(sessionId);
                }, anchor: (_jsx(Button, { size: "sm", className: css.moreButton, "aria-label": t('header.more'), "aria-haspopup": "menu", "aria-expanded": open, "aria-busy": busy || copying, onClick: () => { setOpen(value => !value); }, children: _jsx(IconEllipsisOutlineRegular, {}) })) }), _jsx(SessionLogDownloadDialog, { ...props })] }));
}
//# sourceMappingURL=HeaderAction.js.map