/**
 * 刻鱼鱼的开渔流水线：选片 → 下音轨 → 转文字 → 四类总结 → 刻鱼鱼点评 → 合成语音 → 入库。
 *
 * 每一步都可能失败，但失败不该让整轮白跑：抓不到弹幕就只总结视频，
 * 转写失败就退回标题与简介，合成失败就只留文字。每条记录都带 warnings。
 * @module @keyuyu/dsh-keyuyu/host/pipeline
 */

import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { complete, aiConfig, transcribe, speak } from './ai.js'
import { transcribeLocal } from './asr-local.js'
import { transcribeCaps, ensureCapsServer } from './asr-caps.js'
import { BiliClient, BiliError } from './bili.js'
import { installFfmpeg, locateFfmpeg, toSpeechAudio } from './media.js'
import { reviewRequest, roundRequest, summaryRequest } from './prompt.js'
import { SummaryError } from './errors.js'
import { CORE_SUMMARY_KINDS } from './store.js'
import { clip, formatDuration, stripPhoneticMarks } from './util.js'

/** 总结用到的素材上限，避免把接口打爆。 */
const LIMITS = {
  transcriptChars: 12_000,
  danmakuItems: 2_500,
  danmakuChars: 10_000,
  commentItems: 60,
  ttsChars: 4_000,
  /** 逐句高亮的切块上限：小到"一句一块"，又不会把请求数炸开。 */
  ttsSegmentChars: 80,
}

/** 一次开渔的执行器。 */
export class Fisher {
  /**
   * @param {{
   *   getSettings: () => Promise<ReturnType<import('./settings.js').defaultSettings>>,
   *   library: import('./store.js').Library,
   *   log?: (message: string) => void,
   *   emit?: (event: Record<string, unknown>) => void,
   *   summarize?: (request: { system: string, user: string, maxTokens?: number }) => Promise<string>,
   * }} options
   */
  constructor(options) {
    this.getSettings = options.getSettings
    this.library = options.library
    this.log = options.log ?? (() => {})
    this.emit = options.emit ?? (() => {})
    /** 总结的执行者：宿主传进来时走已登录的模型，否则退回接口。 */
    this.summarize = options.summarize
    /** 同一时间只跑一轮，避免重复下载与风控。 */
    this.busy = false
    /** 预取好的下一条音轨：{ bvid, file }。合成期间把下载跑完，省掉开头的空转。 */
    this.prefetch = null
  }

  /** 当前是否在开渔。 */
  get running() {
    return this.busy
  }

  /**
   * 「看」一个视频：完整流水线。
   * @param {string} bvid
   * @param {{ zone?: number, reason?: string }} [options]
   */
  async watchVideo(bvid, options = {}) {
    const settings = await this.getSettings()
    const client = new BiliClient(settings, this.log)
    const warnings = []
    this.progress(bvid, 'start', `开始看 ${bvid}`)

    const detail = await client.view(bvid)
    await this.library.upsert(bvid, {
      title: detail.title,
      owner: detail.owner,
      duration: detail.duration,
      pubdate: detail.pubdate,
      cover: detail.cover,
      url: detail.url,
      zone: options.zone,
      status: 'working',
      error: undefined,
      warnings,
    })
    this.progress(bvid, 'meta', `已取得视频信息：${detail.title}`)

    // 弹幕、评论、音轨转写三件事互不依赖：一起开工。
    // 转写要跑几分钟，不能再排在两次网络请求后面干等。
    const previous = this.library.get(bvid) ?? {}
    const danmakuTask = settle(client.danmaku(detail.cid))
    const commentTask = settle(client.comments(detail.aid))
    const transcriptTask = settle(this.transcribeVideo(client, detail, settings))

    let danmaku = []
    let danmakuSample = []
    const danmakuOutcome = await danmakuTask
    if (danmakuOutcome.ok) {
      danmaku = danmakuOutcome.value
      danmakuSample = limitDanmaku(danmaku)
      this.progress(bvid, 'danmaku', danmakuSample.length === danmaku.length
        ? `抓到 ${danmaku.length} 条弹幕`
        : `抓到 ${danmaku.length} 条弹幕，同内容的只留一条后剩 ${danmakuSample.length} 条`)
    } else {
      warnings.push(`弹幕没抓到：${messageOf(danmakuOutcome.error)}`)
    }

    let comments = []
    const commentOutcome = await commentTask
    if (commentOutcome.ok) {
      comments = commentOutcome.value
      this.progress(bvid, 'comment', `抓到 ${comments.length} 条评论`)
    } else {
      warnings.push(`评论没抓到：${messageOf(commentOutcome.error)}`)
    }

    // 音轨 → 文字。
    let transcript = ''
    const transcriptOutcome = await transcriptTask
    if (transcriptOutcome.ok) {
      transcript = transcriptOutcome.value
      this.progress(bvid, 'transcript', `音轨转写完成，共 ${transcript.length} 字`)
    } else {
      warnings.push(`音轨转写失败：${messageOf(transcriptOutcome.error)}`)
      this.progress(bvid, 'transcript', `音轨转写失败：${messageOf(transcriptOutcome.error)}`)
    }

    // 转写完成 → 接下来是总结与合成（GPU 满载、网络空闲）：
    // 趁这段时间把下一条的音轨下好，下一条就不用再等两分钟下载。
    if (typeof options.next === 'string' && options.next !== '') {
      void this.prefetchAudio(client, options.next)
    }

    const material = {
      title: detail.title,
      owner: detail.owner.name,
      duration: detail.duration,
      desc: detail.desc,
      transcript: clip(transcript, LIMITS.transcriptChars),
      danmaku: danmakuSample,
      comments: comments.slice(0, LIMITS.commentItems),
    }

    // 有登录模型时不需要接口；两样都没有才把记录标失败（别挂在 working 上）。
    const harness = typeof this.summarize === 'function'
    let config
    try {
      config = aiConfig(settings)
    } catch (error) {
      if (!harness) {
        await this.library.upsert(bvid, { status: 'failed', error: messageOf(error), warnings })
        throw error
      }
      config = undefined
    }
    const summarize = request => (harness ? this.summarize(request) : complete(config, request))
    const summaries = {}

    // 合成配置先准备好：视频/弹幕/评论一写完就能开始合，不用等「重点」和「点评」。
    let ttsConfig
    if (settings.autoTts) {
      ttsConfig = config
      if (ttsConfig === undefined) {
        try {
          ttsConfig = aiConfig(settings)
        } catch (error) {
          warnings.push(`没有语音合成接口：${messageOf(error)}`)
        }
      }
    }
    const audio = {}
    /** 这次真正合过音的类别 → 文字指纹。文字没变就不用重合成。 */
    const summaryHash = { ...(previous.summaryHash ?? {}) }
    /** 合成任务串成一条队列：GPU 一次只吃一条，但可以跟写总结同时跑。 */
    let ttsChain = Promise.resolve()
    const wantsTts = kind => settings.autoTts && ttsConfig !== undefined
      && (settings.ttsKinds === 'all' || kind === 'review')

    /**
     * 把某一类文字排进合成队列。文字没变、音频还在就只记一笔复用。
     * @param {string} kind
     */
    const scheduleTts = kind => {
      if (!wantsTts(kind)) return
      const text = summaries[kind]
      if (typeof text !== 'string' || text.trim() === '') return
      const hash = fingerprint(text)
      if (previous.audio?.[kind] !== undefined && previous.summaryHash?.[kind] === hash
        && this.library.hasAudio(bvid, kind)) {
        audio[kind] = previous.audio[kind]
        this.progress(bvid, `tts:${kind}`, `${labelOf(kind)}文字没变，复用已有语音`)
        return
      }
      ttsChain = ttsChain.then(async () => {
        this.progress(bvid, `tts:${kind}`, `正在合成${labelOf(kind)}语音`)
        try {
          // 原样存：IndexTTS 出 wav 就存 wav（用户要的就是这个原声），接口出 mp3 就存 mp3。
          // 超出上限时别静默截断：发出提示，免得又出现「念一半就没了」却没人知道原因。
          if (text.length > LIMITS.ttsChars) {
            this.progress(bvid, `tts:${kind}`, `总结 ${text.length} 字，超过 ${LIMITS.ttsChars} 字上限，已按句末截断`)
          }
          const spoken = await speak(ttsConfig, {
            text: clip(stripPhoneticMarks(text), LIMITS.ttsChars),
            log: this.log,
            // 逐句高亮：切块小到"一句一块"，合成完能拿到每句的起止时间。
            // 超过 1500 字的总结把块放大到 120 字——否则 50+ 个请求要跑七八分钟。
            chunkChars: text.length > 1500 ? 120 : LIMITS.ttsSegmentChars,
          })
          const bytes = spoken.bytes
          const segments = spoken.segments ?? []
          audio[kind] = await this.library.saveAudio(bvid, kind, bytes)
          if (segments.length > 0) await this.library.saveSegments(bvid, kind, segments)
          summaryHash[kind] = hash
        } catch (error) {
          warnings.push(`${labelOf(kind)}语音合成失败：${messageOf(error)}`)
        }
      })
    }

    // 视频 / 弹幕 / 评论互不依赖，三路并发写，写完就各自排队去合成。
    const parallelKinds = CORE_SUMMARY_KINDS.filter(kind => kind !== 'highlight')
    for (const kind of parallelKinds) this.progress(bvid, `summary:${kind}`, `正在写${labelOf(kind)}总结`)
    const batch = await Promise.all(parallelKinds.map(kind => settle(summarize(summaryRequest(kind, material)))))
    batch.forEach((outcome, index) => {
      const kind = parallelKinds[index]
      if (outcome.ok) {
        const cleaned = stripPhoneticMarks(outcome.value)
        summaries[kind] = kind === 'video' ? stripMetaOpener(cleaned) : cleaned
      }
      else warnings.push(`${labelOf(kind)}总结失败：${messageOf(outcome.error)}`)
    })
    for (const kind of parallelKinds) scheduleTts(kind)

    // 「重点」只依赖视频总结，「点评」只引用视频/弹幕/评论三类，两者互不依赖，并行写。
    this.progress(bvid, 'summary:highlight', `正在写${labelOf('highlight')}总结`)
    this.progress(bvid, 'summary:review', `正在写${labelOf('review')}`)
    const highlightRequest = summaryRequest('highlight', typeof summaries.video === 'string'
      ? { ...material, reference: summaries.video }
      : material)
    const [highlightOutcome, reviewOutcome] = await Promise.all([
      settle(summarize(highlightRequest)),
      settle(summarize(reviewRequest(material, summaries))),
    ])
    if (highlightOutcome.ok) {
      summaries.highlight = highlightOutcome.value
      scheduleTts('highlight')
    } else {
      warnings.push(`${labelOf('highlight')}总结失败：${messageOf(highlightOutcome.error)}`)
    }
    if (reviewOutcome.ok) {
      summaries.review = reviewOutcome.value
      scheduleTts('review')
    } else {
      warnings.push(`${labelOf('review')}失败：${messageOf(reviewOutcome.error)}`)
    }

    if (Object.keys(summaries).length === 0) {
      await this.library.upsert(bvid, { status: 'failed', error: warnings.at(-1) ?? '总结全部失败', warnings })
      throw new SummaryError(`视频 ${bvid} 的总结全部失败：${warnings.join('；')}`)
    }

    // 等合成队列跑完（它和上面写总结的时间是重叠的）。
    await ttsChain

    const record = await this.library.upsert(bvid, {
      status: 'done',
      summaries,
      audio,
      summaryHash,
      transcriptChars: transcript.length,
      warnings,
      counts: {
        danmaku: danmaku.length,
        // 同内容只留一条之后真正看过的条数。
        danmakuUnique: danmakuSample.length,
        comments: comments.length,
        transcript: transcript.length,
        views: detail.stat.view,
        replies: detail.stat.reply,
      },
    })
    this.progress(bvid, 'done', `《${detail.title}》完成，用时 ${formatDuration(detail.duration)}`)
    return record
  }

  /**
   * 预取下一条视频的音轨（后台跑，失败只记日志）。
   * @param {BiliClient} client
   * @param {string} bvid
   */
  async prefetchAudio(client, bvid) {
    if (this.prefetch !== null && this.prefetch.bvid === bvid) return
    await this.dropPrefetch()
    try {
      const detail = await client.view(bvid)
      const source = await client.audioUrl(detail)
      const ext = source.mime.includes('flv') ? 'flv' : 'm4s'
      const tmp = join(this.library.dataDir, 'tmp')
      await mkdir(tmp, { recursive: true })
      const file = join(tmp, `${bvid}.prefetch.${ext}`)
      await client.downloadAudio(source, file)
      this.prefetch = { bvid, file }
      this.log(`预取音轨完成：${bvid}`)
    } catch (error) {
      this.log(`预取音轨失败（${bvid}）：${messageOf(error)}`)
    }
  }

  /** 丢掉预取的音轨文件（换目标或收尾时调用）。 */
  async dropPrefetch() {
    if (this.prefetch === null) return
    const { file } = this.prefetch
    this.prefetch = null
    await rm(file, { force: true }).catch(() => {})
  }

  /**
   * 下载音轨并转写。
   *
   * 三种方案：whisper.cpp（默认）、CapsWriter 本地服务（中文更准）、OpenAI 兼容接口。
   * @param {BiliClient} client
   * @param {{ bvid: string, cid: number, duration: number }} detail
   * @param {ReturnType<import('./settings.js').defaultSettings>} settings
   */
  async transcribeVideo(client, detail, settings) {
    const dataDir = this.library.dataDir
    const cacheDir = join(dataDir, 'transcripts')
    const cacheFile = join(cacheDir, `${detail.bvid}.txt`)
    // 同一个视频重看时直接复用转写文本：省掉下载 + 识别的一两分钟。
    const cached = await readFile(cacheFile, 'utf8').catch(() => '')
    if (cached.trim() !== '') {
      this.progress(detail.bvid, 'transcript', `复用已转写的文本，共 ${cached.length} 字`)
      return cached
    }

    const tmp = join(dataDir, 'tmp')
    await mkdir(tmp, { recursive: true })
    let raw
    if (this.prefetch !== null && this.prefetch.bvid === detail.bvid) {
      // 上一条视频合成时已经下好了，直接用。
      raw = this.prefetch.file
      this.prefetch = null
      this.progress(detail.bvid, 'download', '复用预取好的音轨')
    } else {
      const source = await client.audioUrl(detail)
      const ext = source.mime.includes('flv') ? 'flv' : 'm4s'
      raw = join(tmp, `${detail.bvid}.${ext}`)
      this.progress(detail.bvid, 'download', '正在下载音轨')
      await client.downloadAudio(source, raw)
    }

    let transcript = ''
    try {
      if (settings.asrProvider === 'caps') {
        const ffmpeg = await locateFfmpeg(settings) ?? await installFfmpeg(settings, this.log)
        // 服务没起就按设置里的目录拉起来：换机器只拷目录，不用装 Python。
        await ensureCapsServer({
          address: settings.capsAddr,
          dir: settings.capsDir,
          autoStart: settings.capsAutoStart,
          log: this.log,
        })
        this.progress(detail.bvid, 'asr', `正在本地识别（CapsWriter ${settings.capsAddr}）`)
        transcript = await transcribeCaps({
          address: settings.capsAddr,
          ffmpeg,
          audioPath: raw,
          maxSeconds: settings.limits.maxMinutes * 60,
          // 流式识别按视频时长算看门狗：服务端每识别完一段都会回消息，真的卡住才报超时。
          durationSeconds: detail.duration,
          log: this.log,
        })
      } else if (settings.asrProvider === 'local') {
        const ffmpeg = await locateFfmpeg(settings) ?? await installFfmpeg(settings, this.log)
        this.progress(detail.bvid, 'asr', '正在本地识别（whisper）')
        transcript = await transcribeLocal({ settings, ffmpeg, audioPath: raw, log: this.log })
      } else {
        const maxSeconds = settings.limits.maxMinutes * 60
        const ffmpeg = await locateFfmpeg(settings)
        let upload = raw
        let uploadName = `${detail.bvid}.mp4`
        if (ffmpeg !== undefined) {
          const converted = join(tmp, `${detail.bvid}.mp3`)
          await toSpeechAudio(ffmpeg, raw, converted, { maxSeconds })
          upload = converted
          uploadName = `${detail.bvid}.mp3`
        }
        try {
          transcript = await transcribe(aiConfig(settings), { filePath: upload, fileName: uploadName })
        } finally {
          if (upload !== raw) await rm(upload, { force: true })
        }
      }
    } finally {
      await rm(raw, { force: true })
    }

    if (transcript.trim() !== '') {
      await mkdir(cacheDir, { recursive: true })
      await writeFile(cacheFile, transcript, 'utf8')
    }
    return transcript
  }

  /**
   * 一轮开渔：订阅的分区与 UP 主。
   * @param {{ limit?: number }} [options]
   */
  async runRound(options = {}) {
    if (this.busy) throw new SummaryError('已经有一轮开渔在跑了，等它结束。')
    this.busy = true
    const startedAt = new Date().toISOString()
    try {
      const settings = await this.getSettings()
      const client = new BiliClient(settings, this.log)
      const limit = options.limit ?? settings.limits.maxVideosPerRun
      /** @type {Array<{ bvid: string, title: string, zone?: number, reason: string }>} */
      const candidates = []
      const seen = new Set(Object.keys(this.library.state.videos))

      for (const rid of settings.zones) {
        if (settings.limits.perZone === 0) break
        try {
          const videos = await client.zoneVideos(rid, Math.max(settings.limits.perZone * 3, 5))
          let taken = 0
          for (const video of videos) {
            if (taken >= settings.limits.perZone) break
            if (seen.has(video.bvid)) continue
            seen.add(video.bvid)
            candidates.push({ bvid: video.bvid, title: video.title, zone: rid, reason: `分区 ${rid} 最新` })
            taken++
          }
        } catch (error) {
          this.log(`分区 ${rid} 读取失败：${messageOf(error)}`)
        }
      }

      for (const up of settings.ups) {
        if (settings.limits.perUp === 0) break
        try {
          const videos = await client.upVideos(up.mid, Math.max(settings.limits.perUp * 4, 6))
          let taken = 0
          for (const video of videos) {
            if (taken >= settings.limits.perUp) break
            if (seen.has(video.bvid)) continue
            const minutes = video.duration / 60
            if (minutes < settings.limits.minDurationMin) continue
            seen.add(video.bvid)
            candidates.push({ bvid: video.bvid, title: video.title, reason: `UP ${up.name} 新长视频` })
            taken++
          }
        } catch (error) {
          this.log(`UP ${up.mid} 读取失败：${messageOf(error)}`)
        }
      }

      const selected = candidates.slice(0, limit)
      this.emit({ type: 'round', stage: 'start', total: selected.length, at: startedAt })
      if (selected.length === 0) {
        const round = { at: startedAt, count: 0, items: [], summary: '这一轮没有新视频。要么都看过了，要么订阅的分区与 UP 主还没有更新。' }
        await this.library.addRound(round)
        return round
      }

      const items = []
      for (const [index, candidate] of selected.entries()) {
        this.emit({ type: 'round', stage: 'video', index: index + 1, total: selected.length, bvid: candidate.bvid, title: candidate.title })
        try {
          const next = selected[index + 1]?.bvid
          const record = await this.watchVideo(candidate.bvid, { zone: candidate.zone, reason: candidate.reason, next })
          items.push({ bvid: record.bvid, title: record.title, owner: record.owner?.name ?? '', reason: candidate.reason, summary: record.summaries?.video ?? '' })
        } catch (error) {
          this.log(`看 ${candidate.bvid} 失败：${messageOf(error)}`)
          items.push({ bvid: candidate.bvid, title: candidate.title, owner: '', reason: candidate.reason, summary: '', error: messageOf(error) })
        }
      }

      let summary = ''
      try {
        const done = items.filter(item => item.summary !== '')
        if (done.length > 0) {
          const request = roundRequest(done)
          // 综述和五类总结走同一条路：登录了模型就用它，别因为没填接口密钥就静默丢掉综述。
          summary = typeof this.summarize === 'function'
            ? await this.summarize(request)
            : await complete(aiConfig(settings), request)
        }
      } catch (error) {
        this.log(`本轮综述失败：${messageOf(error)}`)
      }

      await this.dropPrefetch()
      const round = { at: startedAt, count: items.length, items, summary }
      await this.library.addRound(round)
      this.emit({ type: 'round', stage: 'done', total: selected.length, summary })
      return round
    } finally {
      this.busy = false
    }
  }

  /** 广播一条进度。 */
  progress(bvid, stage, message) {
    this.emit({ type: 'progress', bvid, stage, message, at: new Date().toISOString() })
  }
}

/** 单条弹幕的展示上限：刷屏的一条能把整段总结撑成几千字。 */
const DANMAKU_ENTRY_CHARS = 60

/**
 * 规范化一条弹幕：合并空白、压缩刷屏、截断超长。
 *
 * B 站弹幕里常有「？？？？…」几百个问号，或者一个字重复几十遍；原样喂给
 * 模型，它就会原样复述，把总结撑爆。这里压成「？？？…」再截断。
 * @param {string} text
 */
export function normalizeDanmaku(text) {
  const flat = String(text).replace(/\s+/g, ' ').trim()
  if (flat === '') return ''
  const collapsed = flat.replace(/(.)\1{4,}/gu, (_match, char) => `${char}${char}${char}…`)
  return collapsed.length > DANMAKU_ENTRY_CHARS ? `${collapsed.slice(0, DANMAKU_ENTRY_CHARS)}…` : collapsed
}

/**
 * 弹幕的去重指纹：去掉空白与标点后比对。
 *
 * 「速度呢」「速度呢？」「速度呢！」在观众眼里是同一句话，模型也会当成
 * 三次重复；指纹一致就只保留第一次，其余完全丢掉。
 * @param {string} text
 */
export function danmakuKey(text) {
  return String(text)
    .replace(/\s+/gu, '')
    .replace(/[，。！？、,.!?~～…\-—_·:：;；"'“”‘’()（）[\]【】<>《》]/gu, '')
    .toLowerCase()
}

/**
 * 弹幕按条数与总字数双重截断，同内容只留一条。
 * @param {string[]} danmaku
 */
function limitDanmaku(danmaku) {
  const kept = []
  const seen = new Set()
  let budget = LIMITS.danmakuChars
  for (const raw of danmaku.slice(0, LIMITS.danmakuItems)) {
    const text = normalizeDanmaku(raw)
    if (text === '') continue
    const key = danmakuKey(text)
    // 同一条内容（含只差标点的写法）只算一次，其余完全不看。
    if (key !== '' && seen.has(key)) continue
    if (budget <= 0) break
    seen.add(key)
    budget -= text.length + 1
    kept.push(text)
  }
  return kept
}

/** 总结类别的中文名。 */
function labelOf(kind) {
  return { review: '刻鱼鱼点评', video: '视频内容', danmaku: '弹幕', comment: '评论', highlight: '重点' }[kind] ?? '内容'
}

/** 统一取错误文本。 */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 把 promise 收成「成功 / 失败」两种结果。
 *
 * 用于并发任务：立刻挂上拒绝处理器，避免先失败的那个在别处等它时变成
 * unhandled rejection 把进程带走。
 * @template T
 * @param {Promise<T>} promise
 * @returns {Promise<{ ok: true, value: T } | { ok: false, error: unknown }>}
 */
function settle(promise) {
  return promise.then(value => ({ ok: true, value }), error => ({ ok: false, error }))
}

/** 文本指纹：合成缓存按它比对，文字没变就不重合成。 */
function fingerprint(text) {
  return createHash('sha1').update(text).digest('hex')
}

/**
 * 去掉「视频内容」开头那句元信息交代。
 *
 * 模型偶尔会写「这期视频是 UP 主「切片快剪手」的直播切片，时长约 42 分钟」。
 * 只有第一句同时像元信息（提到 UP 主 / 时长 / 切片 / 分钟）才删，正常正文不动。
 * @param {string} text
 * @returns {string}
 */
export function stripMetaOpener(text) {
  const value = typeof text === 'string' ? text.trim() : ''
  if (value === '') return value
  const match = /^[^。！？\n]{0,100}[。！？]\s*/u.exec(value)
  if (match === null) return value
  const first = match[0]
  // 必须是「元信息三件套」：既自报是本视频，又交代 UP 主/切片，还报时长。
  // 只提「UP 主对着镜头讲话」这种内容描述不算，不能删。
  const looksLikeMeta = /(这期视频是|本期视频是|这是一期|这个视频是)/u.test(first)
    && /(UP\s*主|up 主|切片)/u.test(first)
    && /(时长|分钟)/u.test(first)
    && first.length <= 80
  return looksLikeMeta ? value.slice(first.length).trim() : value
}

export { BiliError }
