/**
 * 刻鱼鱼给浏览器半的接口，注册在 Harness 的 /api 精确路由上。
 *
 * 走 ctx.connection.fetch 的好处：同一条路由在 Web 与桌面版都能用，并且
 * 只有宿主自己认可的页面（owner Peer）能读到，不用我另做鉴权。
 * 接口一律返回 JSON，音频例外，直接回 mp3 字节。
 * @module @keyuyu/dsh-keyuyu/host/routes
 */

import { readFile } from 'node:fs/promises'
import { aiConfig, probe, speak } from './ai.js'
import { ensureCapsServer } from './asr-caps.js'
import { BiliClient, probeBili } from './bili.js'

/** 插件自带的图片：只读一次，之后走内存。 */
const assets = new Map()

/**
 * 读一张插件自带的图片。
 * @param {string} name 文件名（在 lib/assets 下）
 * @returns {Promise<Buffer>} 图片字节
 */
async function readAsset(name) {
  const cached = assets.get(name)
  if (cached !== undefined) return cached
  const bytes = await readFile(new URL(`../assets/${name}`, import.meta.url))
  assets.set(name, bytes)
  return bytes
}

/** 读出 JSON 请求体。 */
async function readBody(request) {
  try {
    const text = await request.text()
    return text === '' ? {} : JSON.parse(text)
  } catch {
    return {}
  }
}

/** 统一的 JSON 响应。 */
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** 统一错误响应。 */
function failure(error) {
  const message = error instanceof Error ? error.message : String(error)
  return json({ ok: false, error: message }, 200)
}

/**
 * 把一条视频卡片写进会话日志。
 *
 * `keyuyu/video` 是在 `src/event-types.ts` 里声明的 `SessionEventMap` 成员，
 * 生成目录会把它列进读取端白名单，所以这里直接 `append` 就能被读回来。
 * 不走 `appendPluginRecord`：那条路只留给 `packages/experimental/`，
 * 正式包必须声明自己的事件（`verify-plugin-record-callers` 会拦下来）。
 * @param {object} session - 目标会话
 * @param {object} data - 卡片数据
 */
function appendKeyuyuVideo(session, data) {
  session.append('keyuyu/video', data)
}

/**
 * 注册全部路由。
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {import('./host.js').KeyuyuHost} host
 * @returns {Array<() => Promise<void>>} disposers
 */
export function registerRoutes(ctx, host) {
  const disposers = []

  /** 一条路由的简写。 */
  const route = (path, methods, handler, requestBody = 'buffered') => {
    disposers.push(ctx.connection.fetch.register({
      path,
      methods,
      requestBody,
      fetch: async request => {
        try {
          return await handler(request)
        } catch (error) {
          return failure(error)
        }
      },
    }))
  }

  // 状态：设置（脱敏）、鱼塘、进度。
  route('/api/keyuyu/state', ['GET'], async () => {
    await host.whenReady()
    return json({ ok: true, ...host.state() })
  })

  // 桌宠状态 / 手动开关。
  route('/api/pet/status', ['GET'], async () => json({ ok: true, ...(host.pet?.status?.() ?? { running: false, error: '未初始化' }) }))
  route('/api/pet/start', ['POST'], async () => json({ ok: true, ...(await host.pet?.start?.() ?? {}) }))
  route('/api/pet/stop', ['POST'], async () => json({ ok: true, ...(await host.pet?.stop?.() ?? {}) }))

  // 保存设置。
  route('/api/keyuyu/settings', ['POST'], async request => {
    await host.whenReady()
    const patch = await readBody(request)
    const settings = await host.updateSettings(patch)
    return json({ ok: true, settings, missing: host.state().missing })
  })

  // 自检：AI 接口、Harness 登录模型与 B 站接口。
  route('/api/keyuyu/test', ['POST'], async request => {
    await host.whenReady()
    const body = await readBody(request)
    const target = body.target === 'bili' ? 'bili' : body.target === 'model' ? 'model' : body.target === 'caps' ? 'caps' : 'ai'
    if (target === 'bili') {
      const client = new BiliClient(host.settings, host.log)
      return json({ ok: true, ...(await probeBili(client)) })
    }
    if (target === 'caps') {
      // 换机器后点一下就知道 CapsWriter 能不能用；没跑的话会顺手拉起来。
      try {
        const ready = await ensureCapsServer({
          address: host.settings.capsAddr,
          dir: host.settings.capsDir,
          autoStart: host.settings.capsAutoStart,
          log: host.log,
        })
        return json({ ok: true, message: ready ? `CapsWriter 已就绪（${host.settings.capsAddr}）` : 'CapsWriter 没在跑，且自动启动是关的' })
      } catch (error) {
        return json({ ok: true, message: `CapsWriter 不可用：${error instanceof Error ? error.message : String(error)}` })
      }
    }
    if (target === 'model') {
      // 走宿主登录的模型：回一句话就能确认链路通不通。
      try {
        const text = await host.summarize({ system: '你只回答一句话，不要解释。', user: '用一句话说：你现在能读到这段文字吗？' })
        return json({ ok: true, message: `Harness 模型可用：${text.slice(0, 80)}` })
      } catch (error) {
        return json({ ok: true, message: `Harness 模型不可用：${error instanceof Error ? error.message : String(error)}` })
      }
    }
    return json({ ok: true, ...(await probe(aiConfig(host.settings))) })
  })

  // 准备本地识别（ffmpeg + whisper + 模型，后台下载）。
  route('/api/keyuyu/prepare', ['POST'], async () => {
    await host.whenReady()
    return json({ ok: true, ...(await host.startPrepare()) })
  })

  // 设置页试听：用页面上的语速/停顿（草稿值）合成一小段，直接回 wav。
  route('/api/keyuyu/tts/preview', ['POST'], async request => {
    await host.whenReady()
    const body = await readBody(request)
    const config = aiConfig(host.settings)
    const speed = Number(body.speedFactor)
    const pause = Number(body.pauseSeconds)
    if (Number.isFinite(speed)) config.ttsSpeedFactor = Math.min(2, Math.max(0.5, speed))
    if (Number.isFinite(pause)) config.ttsPause = Math.min(2, Math.max(0, pause))
    const text = typeof body.text === 'string' && body.text.trim() !== ''
      ? body.text.trim().slice(0, 120)
      : '先给结论：这版语速和句间停顿都按你拉的位置走。满意就保存，不满意继续拉。'
    const spoken = await speak(config, { text, log: host.log, chunkChars: 80 })
    const bytes = spoken.bytes
    return new Response(bytes, {
      status: 200,
      headers: { 'content-type': 'audio/wav', 'cache-control': 'no-store' },
    })
  })

  // 把一条视频的总结写进指定会话的对话流（卡片由浏览器半渲染）。
  route('/api/keyuyu/show', ['POST'], async request => {
    await host.whenReady()
    const body = await readBody(request)
    const bvid = typeof body.bvid === 'string' ? body.bvid.trim() : ''
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
    if (bvid === '' || sessionId === '') return json({ ok: false, error: '需要 bvid 与 sessionId' })
    const record = host.video(bvid)
    if (record === undefined) return json({ ok: false, error: '鱼塘里没有这条视频' })
    const sessions = ctx.get('sessions')
    const session = sessions === undefined ? undefined : sessions.get(sessionId)
    if (session === undefined) return json({ ok: false, error: '这个会话已经不在了' })
    appendKeyuyuVideo(session, {
      bvid,
      title: record.title,
      owner: record.owner === undefined || record.owner === null ? '' : String(record.owner.name ?? ''),
      duration: Number(record.duration ?? 0),
      danmaku: Number(record.counts?.danmaku ?? 0),
      comments: Number(record.counts?.comments ?? 0),
      summaries: record.summaries ?? {},
      audio: record.audio ?? {},
    })
    return json({ ok: true })
  })

  // 左侧鱼塘点中的那一条：主区域据此展示（传 null 关闭）。
  route('/api/keyuyu/select', ['POST'], async request => {
    await host.whenReady()
    const body = await readBody(request)
    const selected = host.select(typeof body.bvid === 'string' ? body.bvid : null)
    return json({ ok: true, selected })
  })

  // 开渔一轮（后台）。
  route('/api/keyuyu/fish', ['POST'], async request => {
    await host.whenReady()
    const body = await readBody(request)
    const limit = Number.isFinite(Number(body.limit)) ? Math.max(1, Math.min(20, Number(body.limit))) : undefined
    const result = await host.startRound(limit === undefined ? {} : { limit })
    return json({ ok: true, ...result })
  })

  // 看一个视频（后台）。
  route('/api/keyuyu/watch', ['POST'], async request => {
    await host.whenReady()
    const body = await readBody(request)
    const bvid = String(body.bvid ?? '').trim()
    if (!/^BV[0-9A-Za-z]{8,12}$/.test(bvid)) return json({ ok: false, error: 'bvid 看起来不对' })
    return json({ ok: true, ...(await host.startWatch(bvid)) })
  })

  // 单个视频的完整记录。
  route('/api/keyuyu/video', ['GET'], async request => {
    await host.whenReady()
    const bvid = new URL(request.url).searchParams.get('bvid') ?? ''
    const record = host.video(bvid)
    return record === undefined ? json({ ok: false, error: '鱼塘里没有这个视频' }) : json({ ok: true, video: record })
  })

  // 删除鱼塘里的条目（一个或多个）：记录与音频一起清掉。
  route('/api/keyuyu/delete', ['POST'], async request => {
    await host.whenReady()
    const body = await readBody(request)
    const raw = Array.isArray(body.bvids) ? body.bvids : (typeof body.bvid === 'string' ? [body.bvid] : [])
    const bvids = [...new Set(raw.filter(item => typeof item === 'string' && item.trim() !== '').map(item => item.trim()))]
    if (bvids.length === 0) return json({ ok: false, error: '需要 bvid' })
    const removed = []
    for (const bvid of bvids) {
      if (await host.library.remove(bvid)) removed.push(bvid)
    }
    // 删掉的正好是当前选中的，就把选中清掉，免得别的客户端还停在那条上。
    if (host.selectedBvid && removed.includes(host.selectedBvid)) host.selectedBvid = null
    return json({ ok: true, removed })
  })

  // 一个分区的预览列表。
  route('/api/keyuyu/zone', ['GET'], async request => {
    await host.whenReady()
    const rid = Number(new URL(request.url).searchParams.get('rid') ?? 0)
    if (!Number.isInteger(rid) || rid <= 0) return json({ ok: false, error: '分区号不对' })
    const client = new BiliClient(host.settings, host.log)
    const videos = await client.zoneVideos(rid, 8)
    return json({ ok: true, videos })
  })

  // 音频：按 bvid/kind 回音频（wav 或 mp3，类型由文件本身决定）。
  route('/api/keyuyu/audio', ['GET', 'HEAD'], async request => {
    await host.whenReady()
    const url = new URL(request.url)
    const bvid = url.searchParams.get('bvid') ?? ''
    const kind = url.searchParams.get('kind') ?? ''
    if (!['review', 'video', 'danmaku', 'comment', 'highlight'].includes(kind)) return json({ ok: false, error: '未知的音频类型' }, 404)
    const library = host.library
    if (library === undefined || !library.hasAudio(bvid, kind)) return json({ ok: false, error: '还没有这段音频' }, 404)
    const { bytes, mime } = await library.readAudio(bvid, kind)
    // 支持 Range：浏览器（尤其移动端）对大 WAV 会分片请求，
    // 不支持的话经常"播到一半就停"，而且无法拖动进度条。
    const range = request.headers.get('range') ?? ''
    const total = bytes.byteLength
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    if (match !== null) {
      let start = match[1] === '' ? undefined : Number(match[1])
      let end = match[2] === '' ? undefined : Number(match[2])
      if (start === undefined && end === undefined) {
        // 无意义的 Range，忽略
      } else {
        if (start === undefined) { start = Math.max(0, total - (end ?? 0)); end = total - 1 }
        if (end === undefined || end >= total) end = total - 1
        if (start > end || start >= total) {
          return new Response(null, { status: 416, headers: { 'content-range': `bytes */${total}` } })
        }
        const slice = bytes.subarray(start, end + 1)
        return new Response(slice, {
          status: 206,
          headers: {
            'content-type': mime,
            'content-length': String(slice.byteLength),
            'content-range': `bytes ${start}-${end}/${total}`,
            'accept-ranges': 'bytes',
            'cache-control': 'no-store',
          },
        })
      }
    }
    return new Response(bytes, {
      headers: {
        'content-type': mime,
        'content-length': String(total),
        'accept-ranges': 'bytes',
        'cache-control': 'no-store',
      },
    })
  })

  // 逐句时间戳：界面用来做"念到哪句染哪句"，没有就返回空数组（前端退回估算）。
  route('/api/keyuyu/audio-segments', ['GET'], async request => {
    await host.whenReady()
    const url = new URL(request.url)
    const bvid = url.searchParams.get('bvid') ?? ''
    const kind = url.searchParams.get('kind') ?? ''
    if (!['review', 'video', 'danmaku', 'comment', 'highlight'].includes(kind)) {
      return json({ ok: false, error: '未知的音频类型' }, 404)
    }
    const segments = await host.library.readSegments(bvid, kind)
    return json({ ok: true, segments })
  })

  // 招牌头像：浏览器半的侧边栏与设置页都用它。
  route('/api/keyuyu/logo', ['GET', 'HEAD'], async () => {
    const bytes = await readAsset('logo.png')
    return new Response(bytes, {
      headers: {
        'content-type': 'image/png',
        'content-length': String(bytes.byteLength),
        'cache-control': 'public, max-age=3600',
      },
    })
  })

  return disposers
}
