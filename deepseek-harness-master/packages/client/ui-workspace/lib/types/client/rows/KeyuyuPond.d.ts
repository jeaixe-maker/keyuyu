import type { WorkspaceBrowserProps } from '../contract/slots.ts';
/** 一条鱼塘记录（宿主 /api/keyuyu/state 里 videos 的投影）。 */
interface PondBrief {
    readonly bvid: string;
    readonly title: string;
    readonly ownername?: string;
    readonly duration?: number;
    readonly createdAt?: string;
    readonly pubdate?: number;
    readonly status?: string;
    readonly counts?: {
        readonly danmaku?: number;
        readonly comments?: number;
    };
    readonly summaries?: Readonly<Record<string, string>>;
    readonly audio?: Readonly<Record<string, boolean>>;
}
/** 一条视频属于哪一天（抓回来的那天，取不到退回发布时间）。 */
export declare function pondDay(video: Pick<PondBrief, 'createdAt' | 'pubdate'>): string;
/** 按天分组，保持传入顺序。 */
export declare function pondGroups(videos: readonly PondBrief[]): ReadonlyArray<{
    day: string;
    items: readonly PondBrief[];
}>;
/** 一条视频的详情：四类总结 + 音频。 */
export declare function VideoDetail(props: {
    readonly bvid: string;
}): React.ReactElement;
/**
 * 左侧鱼塘。
 * @param props - 座位所有者给的分享（这里只用到新会话入口）。
 * @returns 日期文件夹树。
 */
export declare function KeyuyuPond(props: WorkspaceBrowserProps): React.ReactElement;
export {};
//# sourceMappingURL=KeyuyuPond.d.ts.map