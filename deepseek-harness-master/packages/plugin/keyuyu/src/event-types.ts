/**
 * 刻鱼鱼写进会话日志的记录类型声明。
 *
 * 宿主半用 `session.append('keyuyu/video', …)` 把一条视频的四类总结写进对话流，
 * 浏览器半用 `ConversationNodeDefinition` 把它渲染成卡片。
 * `pnpm run gen-persistence-catalog` 从这里收集类型，生成
 * `packages/core/session/src/known-event-types.ts` 与持久化目录文档。
 * @module @keyuyu/dsh-keyuyu/event-types
 */

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * 鱼塘里一条视频的总结卡。只在日志里存在：不进模型请求，也不进派生历史。
     */
    'keyuyu/video': KeyuyuVideoEventData
  }
}

/** 一张视频总结卡的数据。 */
export interface KeyuyuVideoEventData {
  /** B 站视频号。 */
  readonly bvid: string
  /** 视频标题。 */
  readonly title: string
  /** UP 主名，取不到时为空串。 */
  readonly owner: string
  /** 视频总时长（秒），卡片头部显示成「28 分 07 秒」。 */
  readonly duration: number
  /** 弹幕条数（去重后的展示口径以总结原文为准）。 */
  readonly danmaku: number
  /** 评论条数。 */
  readonly comments: number
  /** 五类总结原文，键为 `review`、`video`、`danmaku`、`comment`、`highlight`。 */
  readonly summaries: Readonly<Record<string, string>>
  /** 哪几类已经有合成音频：键同上，值为是否有音频。 */
  readonly audio: Readonly<Record<string, boolean>>
}
