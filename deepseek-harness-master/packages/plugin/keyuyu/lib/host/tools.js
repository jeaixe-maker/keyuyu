/**
 * 刻鱼鱼给模型的工具：查状态、开渔、看单个视频、读总结。
 *
 * 工具的返回值就是模型能看到的东西，所以文本按中文排版直接给结论，
 * 不做成 JSON 让模型再解释一遍。
 * @module @keyuyu/dsh-keyuyu/host/tools
 */

import { SUMMARY_LABELS, SUMMARY_KINDS } from './store.js'
import { clip, formatDuration } from './util.js'

/** 文本结果块。 */
function text(value) {
  return [{ type: 'text', text: value }]
}

/**
 * 工具返回值必须是可无损序列化的 JSON：undefined 与函数都不能出现。
 * 走一遍 JSON 往返把可选字段剔掉。
 */
function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value))
}

/** 一条视频总结的文本块。 */
function renderVideo(video) {
  const lines = [`《${video.title}》 — ${video.owner?.name ?? '未知 UP'} · ${formatDuration(video.duration ?? 0)}`]
  for (const kind of SUMMARY_KINDS) {
    const summary = video.summaries?.[kind]
    if (typeof summary === 'string' && summary.trim() !== '') lines.push(`\n【${SUMMARY_LABELS[kind]}】\n${summary.trim()}`)
  }
  if (Array.isArray(video.warnings) && video.warnings.length > 0) lines.push(`\n（提醒：${video.warnings.join('；')}）`)
  return lines.join('\n')
}

/** 带音频标记的一行。 */
function audioLine(video) {
  const parts = SUMMARY_KINDS
    .filter(kind => video.audio?.[kind])
    .map(kind => `${SUMMARY_LABELS[kind]}语音`)
  return parts.length === 0 ? '' : `\n已合成语音：${parts.join('、')}（在 设置 → 刻鱼鱼 的鱼塘里播放）`
}

/**
 * 注册全部工具。
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {import('./host.js').KeyuyuHost} host
 */
export function registerTools(ctx, host) {
  const disposers = []

  /** 注册一个工具并保留 disposer。 */
  const tool = definition => {
    disposers.push(ctx.tools.register(definition))
  }

  tool({
    name: 'keyuyu_state',
    description: '查看刻鱼鱼的当前状态：订阅了哪些分区与 UP 主、鱼塘里最近看过哪些视频、此刻是否正在开渔。开始任何养鱼操作前先看它。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => text(value.report),
    },
    timeoutMs: 30_000,
    execute: async () => {
      await host.whenReady()
      const state = host.state()
      const lines = []
      lines.push(`订阅分区：${host.settings.zones.length === 0 ? '无' : host.settings.zones.join('、')}`)
      lines.push(`订阅 UP 主：${host.settings.ups.length === 0 ? '无' : host.settings.ups.map(up => `${up.name}(${up.mid})`).join('、')}`)
      lines.push(`自动合成语音：${host.settings.autoTts ? '开' : '关'}`)
      if (state.missing.length > 0) lines.push(`还差的设置：${state.missing.join('、')}（在 设置 → 刻鱼鱼 里填）`)
      lines.push(`状态：${state.running ? '正在开渔' : '空闲'}`)
      if (state.videos.length === 0) {
        lines.push('鱼塘：还是空的')
      } else {
        lines.push('鱼塘（最近 8 个）：')
        for (const video of state.videos.slice(0, 8)) {
          lines.push(`- ${video.bvid}《${video.title}》 ${video.owner?.name ?? ''} · ${formatDuration(video.duration ?? 0)} · ${video.status}`)
        }
      }
      if (state.lastError !== undefined) lines.push(`最近一次错误：${state.lastError}`)
      return jsonSafe({ report: lines.join('\n'), state })
    },
  })

  tool({
    name: 'keyuyu_fish',
    description: '开渔一轮：按设置里订阅的分区与 UP 主，挑出还没看过的最新视频（UP 主只挑长视频），逐个下载音轨、转成文字，分别总结视频内容、弹幕、评论与重点，再用刻晴的立场写一段「刻鱼鱼点评」，并合成语音。会花几分钟到十几分钟，默认一次只处理 1 个视频，避免占太久。',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 3, description: '本轮最多处理几个视频，默认 1。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => text(value.report),
    },
    timeoutMs: 2_400_000,
    execute: async args => {
      await host.whenReady()
      if (host.fisher?.running === true) return jsonSafe({ report: '已经有一轮开渔在跑了，先等它结束。' })
      const limit = Number.isFinite(Number(args?.limit)) ? Math.max(1, Math.min(3, Number(args.limit))) : 1
      const round = await host.fisher.runRound({ limit })
      if (round.count === 0) return jsonSafe({ report: '这一轮没有新视频：订阅的分区与 UP 主都没有更新，或者都已经看过了。' })
      const lines = [`本轮看了 ${round.count} 个视频。`]
      for (const item of round.items) {
        const record = host.video(item.bvid)
        if (record !== undefined) lines.push(`\n${renderVideo(record)}${audioLine(record)}`)
        else lines.push(`\n《${item.title}》处理失败：${item.error ?? '未知原因'}`)
      }
      if (typeof round.summary === 'string' && round.summary.trim() !== '') lines.push(`\n【本轮综述】\n${round.summary.trim()}`)
      return jsonSafe({ report: lines.join('\n'), round })
    },
  })

  tool({
    name: 'keyuyu_watch',
    description: '只看指定的一个 B 站视频：下载音轨转文字，分别总结视频内容、弹幕、评论与重点，再用刻晴的立场写一段「刻鱼鱼点评」，并合成语音。用户给出 BV 号或视频链接时用它。',
    parameters: {
      type: 'object',
      properties: {
        bvid: { type: 'string', description: 'BV 号或包含 BV 号的视频链接。' },
      },
      required: ['bvid'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => text(value.report),
    },
    timeoutMs: 2_400_000,
    execute: async args => {
      await host.whenReady()
      const bvid = extractBvid(String(args?.bvid ?? ''))
      if (bvid === undefined) return jsonSafe({ report: '没有从参数里认出 BV 号，请给形如 BV1xx411c7mD 的号码或视频链接。' })
      const record = await host.fisher.watchVideo(bvid)
      return jsonSafe({ report: `${renderVideo(record)}${audioLine(record)}`, video: record })
    },
  })

  tool({
    name: 'keyuyu_summaries',
    description: '读鱼塘里已经总结过的内容。给 bvid 读那一个视频；不给就读最近的一个。返回刻鱼鱼点评、视频内容、弹幕、评论、重点五类总结的原文。',
    parameters: {
      type: 'object',
      properties: {
        bvid: { type: 'string', description: '可选的 BV 号。' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => text(value.report),
    },
    timeoutMs: 30_000,
    execute: async args => {
      await host.whenReady()
      const bvid = typeof args?.bvid === 'string' ? extractBvid(args.bvid) : undefined
      const video = bvid === undefined ? host.library?.list()[0] : host.video(bvid)
      if (video === undefined) {
        return jsonSafe({ report: bvid === undefined ? '鱼塘还是空的，先 keyuyu_fish 一轮。' : `鱼塘里没有 ${bvid}。` })
      }
      return jsonSafe({ report: `${renderVideo(video)}${audioLine(video)}`, video })
    },
  })

  return disposers
}

/** 从文本或链接里取出 BV 号。 */
export function extractBvid(input) {
  const match = /BV[0-9A-Za-z]{10}/.exec(input)
  if (match !== null) return match[0]
  const bare = input.trim()
  return /^BV[0-9A-Za-z]{8,12}$/.test(bare) ? bare : undefined
}

export { clip }
