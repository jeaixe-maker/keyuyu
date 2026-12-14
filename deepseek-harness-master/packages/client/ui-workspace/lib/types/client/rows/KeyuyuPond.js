import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 刻鱼鱼的鱼塘：左侧边栏 `sidebar.workspaces` 座位的新占用者。
 *
 * 会话树在这里让位：顶层是「日期」文件夹（当天默认展开），展开就是当天的
 * 视频列表；点一条就地展开它的四类总结与音频，不跳转、不调模型。
 *
 * 它只替换 `WorkspaceBrowser` 这一个渲染组件，`uiWorkspace` 服务、槽位声明、
 * 行操作列表都由本包原来的注册提供，所以聊天、轨迹这些依赖该服务的插件不受影响。
 */
import { useCallback, useEffect, useState } from 'react';
import css from './KeyuyuPond.module.css';
/** 四类总结的中文名。 */
const LABELS = {
    video: '视频内容',
    danmaku: '弹幕',
    comment: '评论',
    highlight: '重点片段',
};
/** 一条视频属于哪一天（抓回来的那天，取不到退回发布时间）。 */
export function pondDay(video) {
    const raw = video.createdAt !== undefined && video.createdAt !== ''
        ? video.createdAt
        : (Number(video.pubdate) > 0 ? new Date(Number(video.pubdate) * 1000) : undefined);
    const date = raw === undefined ? undefined : new Date(raw);
    if (date === undefined || Number.isNaN(date.getTime()))
        return '未知日期';
    return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}
/** 按天分组，保持传入顺序。 */
export function pondGroups(videos) {
    const order = [];
    const buckets = new Map();
    for (const video of videos) {
        const day = pondDay(video);
        const bucket = buckets.get(day);
        if (bucket === undefined) {
            order.push(day);
            buckets.set(day, [video]);
        }
        else {
            bucket.push(video);
        }
    }
    return order.map(day => ({ day, items: buckets.get(day) ?? [] }));
}
/** 读取宿主状态；失败时给出可读原因。 */
async function loadPond(signal) {
    const response = await fetch('/api/keyuyu/state', { signal });
    const payload = await response.json();
    if (payload.ok !== true)
        throw new Error(payload.error ?? '读取鱼塘失败');
    return payload.videos ?? [];
}
/** 读取一条视频的完整记录。 */
async function loadVideo(bvid, signal) {
    const response = await fetch(`/api/keyuyu/video?bvid=${encodeURIComponent(bvid)}`, { signal });
    const payload = await response.json();
    if (payload.ok !== true || payload.video === undefined)
        throw new Error(payload.error ?? '读取这条视频失败');
    return payload.video;
}
/** 一条视频的详情：四类总结 + 音频。 */
export function VideoDetail(props) {
    const [record, setRecord] = useState(null);
    const [error, setError] = useState('');
    useEffect(() => {
        const controller = new AbortController();
        setRecord(null);
        setError('');
        loadVideo(props.bvid, controller.signal)
            .then(value => setRecord(value))
            .catch((reason) => {
            if (controller.signal.aborted)
                return;
            setError(reason instanceof Error ? reason.message : String(reason));
        });
        return () => controller.abort();
    }, [props.bvid]);
    if (error !== '')
        return _jsx("div", { className: css.error, children: error });
    if (record === null)
        return _jsx("div", { className: css.hint, children: "\u6B63\u5728\u8BFB\u53D6\u2026" });
    return (_jsxs("div", { className: css.detail, children: [_jsx("div", { className: css.detailTitle, children: record.title }), _jsx("div", { className: css.hint, children: `${record.ownername ?? ''} ·
          弹幕 ${record.counts?.danmaku ?? 0} 条 · 评论 ${record.counts?.comments ?? 0} 条` }), Object.keys(LABELS).map((kind) => {
                const text = record.summaries?.[kind];
                if (text === undefined || text.trim() === '')
                    return null;
                const hasAudio = record.audio?.[kind] === true;
                return (_jsxs("div", { className: css.section, children: [_jsx("div", { className: css.sectionTitle, children: LABELS[kind] }), _jsx("div", { className: css.sectionText, children: text }), hasAudio
                            ? _jsx("audio", { controls: true, preload: "none", src: `/api/keyuyu/audio?bvid=${encodeURIComponent(record.bvid)}&kind=${kind}`, className: css.audio })
                            : null] }, kind));
            })] }));
}
/**
 * 左侧鱼塘。
 * @param props - 座位所有者给的分享（这里只用到新会话入口）。
 * @returns 日期文件夹树。
 */
export function KeyuyuPond(props) {
    const [videos, setVideos] = useState([]);
    const [query, setQuery] = useState('');
    const [collapsed, setCollapsed] = useState({});
    const [error, setError] = useState('');
    const reload = useCallback((signal) => {
        loadPond(signal)
            .then(value => setVideos(value))
            .catch((reason) => {
            if (signal.aborted)
                return;
            setError(reason instanceof Error ? reason.message : String(reason));
        });
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        reload(controller.signal);
        const timer = setInterval(() => reload(controller.signal), 15000);
        return () => {
            controller.abort();
            clearInterval(timer);
        };
    }, [reload]);
    const needle = query.trim().toLowerCase();
    const groups = pondGroups(videos)
        .map(group => ({
        day: group.day,
        items: needle === ''
            ? group.items
            : group.items.filter(video => video.title.toLowerCase().includes(needle)),
    }))
        .filter(group => group.items.length > 0);
    const today = pondDay({ createdAt: new Date().toISOString() });
    return (_jsxs("div", { className: css.root, children: [_jsxs("div", { className: css.head, children: [_jsx("span", { className: css.title, children: "\u9C7C\u5858 v2" }), _jsx("button", { type: "button", className: css.action, onClick: () => { props.startSession(); }, children: "\uFF0B \u65B0\u4F1A\u8BDD" })] }), _jsx("input", { className: css.search, placeholder: "\u641C\u7D22\u6807\u9898", value: query, onChange: event => setQuery(event.target.value) }), error === '' ? null : _jsx("div", { className: css.error, children: error }), groups.length === 0
                ? _jsx("div", { className: css.hint, children: videos.length === 0 ? '鱼塘还是空的。' : '没有匹配的视频。' })
                : null, groups.map((group) => {
                const isOpen = collapsed[group.day] === undefined ? group.day === today : collapsed[group.day] === false;
                return (_jsxs("div", { className: css.fold, children: [_jsxs("button", { type: "button", className: css.foldHead, onClick: () => setCollapsed(previous => ({ ...previous, [group.day]: isOpen })), children: [_jsx("span", { className: css.caret, children: isOpen ? '▾' : '▸' }), _jsx("span", { className: css.foldName, children: group.day }), _jsx("span", { className: css.count, children: group.items.length })] }), isOpen
                            ? group.items.map(video => (_jsx("div", { className: css.itemWrap, children: _jsxs("button", { type: "button", className: css.item, title: video.title, onClick: () => {
                                        // 只通知宿主：内容显示在对话区，左侧不就地展开。
                                        void fetch('/api/keyuyu/select', {
                                            method: 'POST',
                                            headers: { 'content-type': 'application/json' },
                                            body: JSON.stringify({ bvid: video.bvid }),
                                        }).catch(() => { });
                                    }, children: [_jsx("span", { className: css.itemTitle, children: video.title }), _jsx("span", { className: css.count, children: video.status === 'done' ? '已看' : '进行中' })] }) }, video.bvid)))
                            : null] }, group.day));
            })] }));
}
//# sourceMappingURL=KeyuyuPond.js.map