/**
 * 刻鱼鱼的鱼塘：左侧边栏 `sidebar.workspaces` 座位的新占用者。
 *
 * 会话树在这里让位：顶层是「日期」文件夹（当天默认展开），展开就是当天的
 * 视频列表；点一条就地展开它的四类总结与音频，不跳转、不调模型。
 *
 * 它只替换 `WorkspaceBrowser` 这一个渲染组件，`uiWorkspace` 服务、槽位声明、
 * 行操作列表都由本包原来的注册提供，所以聊天、轨迹这些依赖该服务的插件不受影响。
 */
import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import css from './KeyuyuPond.module.css'

/** 五类总结的中文名与展示顺序（点评在最前，跟界面一致）。 */
const LABELS: Readonly<Record<string, string>> = {
  review: '刻鱼鱼点评',
  video: '视频内容',
  highlight: '重点片段',
  danmaku: '弹幕',
  comment: '评论',
}

/** 一条鱼塘记录（宿主 /api/keyuyu/state 里 videos 的投影）。 */
interface PondBrief {
  readonly bvid: string
  readonly title: string
  readonly ownername?: string
  readonly duration?: number
  readonly createdAt?: string
  readonly pubdate?: number
  readonly status?: string
  readonly counts?: { readonly danmaku?: number; readonly comments?: number }
  readonly summaries?: Readonly<Record<string, string>>
  readonly audio?: Readonly<Record<string, boolean>>
}

/** 一条视频属于哪一天（抓回来的那天，取不到退回发布时间）。 */
export function pondDay(video: Pick<PondBrief, 'createdAt' | 'pubdate'>): string {
  const raw = video.createdAt !== undefined && video.createdAt !== ''
    ? video.createdAt
    : (Number(video.pubdate) > 0 ? new Date(Number(video.pubdate) * 1000) : undefined)
  const date = raw === undefined ? undefined : new Date(raw)
  if (date === undefined || Number.isNaN(date.getTime())) return '未知日期'
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

/** 按天分组，保持传入顺序。 */
export function pondGroups(videos: readonly PondBrief[]): ReadonlyArray<{ day: string, items: readonly PondBrief[] }> {
  const order: string[] = []
  const buckets = new Map<string, PondBrief[]>()
  for (const video of videos) {
    const day = pondDay(video)
    const bucket = buckets.get(day)
    if (bucket === undefined) {
      order.push(day)
      buckets.set(day, [video])
    } else {
      bucket.push(video)
    }
  }
  return order.map(day => ({ day, items: buckets.get(day) ?? [] }))
}

/** 读取宿主状态；失败时给出可读原因。 */
async function loadPond(signal: AbortSignal): Promise<readonly PondBrief[]> {
  const response = await fetch('/api/keyuyu/state', { signal })
  const payload = await response.json() as { ok?: boolean, videos?: PondBrief[], error?: string }
  if (payload.ok !== true) throw new Error(payload.error ?? '读取鱼塘失败')
  return payload.videos ?? []
}

/** 读取一条视频的完整记录。 */
async function loadVideo(bvid: string, signal: AbortSignal): Promise<PondBrief> {
  const response = await fetch(`/api/keyuyu/video?bvid=${encodeURIComponent(bvid)}`, { signal })
  const payload = await response.json() as { ok?: boolean, video?: PondBrief, error?: string }
  if (payload.ok !== true || payload.video === undefined) throw new Error(payload.error ?? '读取这条视频失败')
  return payload.video
}

/** 一条视频的详情：四类总结 + 音频。 */
export function VideoDetail(props: { readonly bvid: string }): React.ReactElement {
  const [record, setRecord] = useState<PondBrief | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setRecord(null)
    setError('')
    loadVideo(props.bvid, controller.signal)
      .then(value => setRecord(value))
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setError(reason instanceof Error ? reason.message : String(reason))
      })
    return () => controller.abort()
  }, [props.bvid])

  if (error !== '') return <div className={css.error}>{error}</div>
  if (record === null) return <div className={css.hint}>正在读取…</div>
  return (
    <div className={css.detail}>
      <div className={css.detailTitle}>{record.title}</div>
      <div className={css.hint}>
        {`${record.ownername ?? ''} ·
          弹幕 ${record.counts?.danmaku ?? 0} 条 · 评论 ${record.counts?.comments ?? 0} 条`}
      </div>
      {Object.keys(LABELS).map((kind) => {
        const text = record.summaries?.[kind]
        if (text === undefined || text.trim() === '') return null
        const hasAudio = record.audio?.[kind] === true
        return (
          <div key={kind} className={css.section}>
            <div className={css.sectionTitle}>{LABELS[kind]}</div>
            <div className={css.sectionText}>{text}</div>
            {hasAudio
              ? <audio controls preload="none" src={`/api/keyuyu/audio?bvid=${encodeURIComponent(record.bvid)}&kind=${kind}`} className={css.audio} />
              : null}
          </div>
        )
      })}
    </div>
  )
}

/**
 * 左侧鱼塘。
 * @param props - 座位所有者给的分享（这里只用到新会话入口）。
 * @returns 日期文件夹树。
 */
export function KeyuyuPond(props: WorkspaceBrowserProps): React.ReactElement {
  const [videos, setVideos] = useState<readonly PondBrief[]>([])
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Readonly<Record<string, boolean>>>({})
  const [error, setError] = useState('')

  const reload = useCallback((signal: AbortSignal) => {
    loadPond(signal)
      .then(value => setVideos(value))
      .catch((reason: unknown) => {
        if (signal.aborted) return
        setError(reason instanceof Error ? reason.message : String(reason))
      })
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    const timer = setInterval(() => reload(controller.signal), 15000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [reload])

  const needle = query.trim().toLowerCase()
  const groups = pondGroups(videos)
    .map(group => ({
      day: group.day,
      items: needle === ''
        ? group.items
        : group.items.filter(video => video.title.toLowerCase().includes(needle)),
    }))
    .filter(group => group.items.length > 0)
  const today = pondDay({ createdAt: new Date().toISOString() })

  return (
    <div className={css.root}>
      <div className={css.head}>
        <span className={css.title}>鱼塘 v2</span>
        <button
          type="button"
          className={css.action}
          onClick={() => { props.startSession() }}
        >
          ＋ 新会话
        </button>
      </div>
      <input
        className={css.search}
        placeholder="搜索标题"
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      {error === '' ? null : <div className={css.error}>{error}</div>}
      {groups.length === 0
        ? <div className={css.hint}>{videos.length === 0 ? '鱼塘还是空的。' : '没有匹配的视频。'}</div>
        : null}
      {groups.map((group) => {
        const isOpen = collapsed[group.day] === undefined ? group.day === today : collapsed[group.day] === false
        return (
          <div key={group.day} className={css.fold}>
            <button
              type="button"
              className={css.foldHead}
              onClick={() => setCollapsed(previous => ({ ...previous, [group.day]: isOpen }))}
            >
              <span className={css.caret}>{isOpen ? '▾' : '▸'}</span>
              <span className={css.foldName}>{group.day}</span>
              <span className={css.count}>{group.items.length}</span>
            </button>
            {isOpen
              ? group.items.map(video => (
                <div key={video.bvid} className={css.itemWrap}>
                  <button
                    type="button"
                    className={css.item}
                    title={video.title}
                    onClick={() => {
                      // 只选中 + 广播：内容显示在中间的「阅读」视图里（不弹窗、不占右栏）。
                      void fetch('/api/keyuyu/select', {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({ bvid: video.bvid }),
                      }).catch(() => { /* 选中失败不影响阅读视图 */ })
                      try {
                        window.dispatchEvent(new CustomEvent('keyuyu:open', { detail: { bvid: video.bvid } }))
                      } catch { /* 广播失败不影响列表 */ }
                    }}
                  >
                    <span className={css.itemTitle}>{video.title}</span>
                    <span className={css.count}>{video.status === 'done' ? '已看' : '进行中'}</span>
                  </button>
                </div>
              ))
              : null}
          </div>
        )
      })}
    </div>
  )
}
