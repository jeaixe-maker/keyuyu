import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** One-line process row for a `propose_action` call: the card title and whether the card was shown. */
import { useState } from 'react';
import { DisclosureRow, IconAppsAddOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import css from './ProposeRow.module.css';
function stateOf(props) {
    if (props.phase === 'preparing')
        return 'preparing';
    if (props.phase === 'start')
        return 'running';
    if (props.block.error?.code === 'interrupted')
        return 'stopped';
    return props.block.isError ? 'error' : 'ok';
}
/**
 * Render a `propose_action` call from its recorded arguments and result. Only a refused call expands, to show
 * why no card followed the answer.
 * @param props - tool call and localized status copy.
 * @returns the status row.
 */
export function ProposeRow(props) {
    const { block, inspect, t } = props;
    const [expanded, setExpanded] = useState(false);
    const state = stateOf(props);
    const title = block.args.text('title') ?? '';
    const reason = props.phase === 'result' && props.block.isError
        ? props.block.content.flatMap(item => item.type === 'text' ? [item.text] : []).join('\n')
        : '';
    return _jsx("div", { "data-tool": "propose_action", "data-state": state, children: _jsxs(DisclosureRow, { title: t('row.title'), icon: _jsx(IconAppsAddOutlineRegular, { size: 14 }), running: state === 'preparing' || state === 'running', open: expanded && reason !== '', expandable: reason !== '', expandOnRowClick: true, keepContentWhenOpen: true, onToggle: () => { setExpanded(value => !value); }, collapsedContent: _jsxs("span", { className: css.summary, children: [_jsx("span", { children: t(`row.${state}`) }), _jsx("span", { className: css.title, children: title })] }), children: [_jsx("pre", { className: css.reason, children: reason }), inspect && _jsx("button", { type: "button", className: css.inspect, onClick: inspect, children: t('row.inspect') })] }) });
}
//# sourceMappingURL=ProposeRow.js.map