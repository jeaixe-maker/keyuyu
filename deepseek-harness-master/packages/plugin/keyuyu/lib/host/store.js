/**
 * 刻鱼鱼鱼塘：已总结视频的库与音频文件。
 *
 * 一个视频一条记录，四类总结（视频内容 / 弹幕 / 评论 / 重点）各自带文本与
 * 可播放音频；库是纯 JSON，音频是同目录下的 mp3，界面与模型工具都从这里读。
 * @module @keyuyu/dsh-keyuyu/host/store
 */

import { existsSync } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { readJson, writeBytesAtomic, writeJsonAtomic } from './util.js'

/** 一条总结的种类，按界面展示顺序。 */
export const SUMMARY_KINDS = ['review', 'video', 'highlight', 'danmaku', 'comment']

/**
 * 需要「看素材」写出来的四类总结。
 *
 * 「刻鱼鱼点评」不在其中：它读的是这四类写完之后的结果，所以单独排在最后生成。
 */
export const CORE_SUMMARY_KINDS = ['video', 'highlight', 'danmaku', 'comment']

/** 总结类别的中文名，界面与工具结果共用。 */
export const SUMMARY_LABELS = {
  review: '刻鱼鱼点评',
  video: '视频内容',
  danmaku: '弹幕',
  comment: '评论',
  highlight: '重点片段',
}

/** 空库。 */
function emptyLibrary() {
  return { version: 1, videos: {}, rounds: [], updatedAt: null }
}

/** 鱼塘存储。 */
export class Library {
  /**
   * @param {string} dataDir 数据目录。
   */
  constructor(dataDir) {
    this.dataDir = dataDir
    this.file = join(dataDir, 'library.json')
    this.audioDir = join(dataDir, 'audio')
    /** @type {ReturnType<typeof emptyLibrary>} */
    this.state = emptyLibrary()
    this.loaded = false
    /** 串行化写入，避免并发落盘互相覆盖。 */
    this.writing = Promise.resolve()
  }

  /** 首次读取库文件。 */
  async load() {
    if (this.loaded) return this.state
    const raw = await readJson(this.file, undefined)
    if (raw !== undefined && raw !== null && typeof raw === 'object') {
      this.state = {
        version: 1,
        videos: typeof raw.videos === 'object' && raw.videos !== null ? raw.videos : {},
        rounds: Array.isArray(raw.rounds) ? raw.rounds : [],
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
      }
    }
    await mkdir(this.audioDir, { recursive: true })
    this.loaded = true
    return this.state
  }

  /** 把内存状态写回磁盘。 */
  save() {
    this.state.updatedAt = new Date().toISOString()
    const snapshot = JSON.parse(JSON.stringify(this.state))
    this.writing = this.writing.then(() => writeJsonAtomic(this.file, snapshot))
    return this.writing
  }

  /** 取一条视频记录。 */
  get(bvid) {
    return this.state.videos[bvid]
  }

  /** 列出视频，按抓取时间倒序。 */
  list() {
    return Object.values(this.state.videos).sort((left, right) =>
      String(right?.createdAt ?? '').localeCompare(String(left?.createdAt ?? '')))
  }

  /** 写入/合并一条视频记录。 */
  async upsert(bvid, patch) {
    const previous = this.state.videos[bvid] ?? { bvid, createdAt: new Date().toISOString() }
    this.state.videos[bvid] = { ...previous, ...patch, bvid, updatedAt: new Date().toISOString() }
    await this.save()
    return this.state.videos[bvid]
  }

  /** 记录一轮「开渔」。 */
  async addRound(round) {
    this.state.rounds.unshift(round)
    this.state.rounds = this.state.rounds.slice(0, 50)
    await this.save()
  }

  /**
   * 删掉一条视频：记录与它的全部音频文件一起清掉。
   * @param {string} bvid 视频号
   * @returns {Promise<boolean>} 真的删掉了就是 true
   */
  async remove(bvid) {
    if (this.state.videos[bvid] === undefined) return false
    delete this.state.videos[bvid]
    await this.save()
    for (const kind of SUMMARY_KINDS) {
      const found = this.findAudio(bvid, kind)
      if (found !== undefined) await rm(found.path, { force: true })
    }
    return true
  }

  /**
   * 一条音频的绝对路径。
   * @param {string} bvid 视频号
   * @param {string} kind 类别
   * @param {'wav' | 'mp3'} [ext] 扩展名，默认 mp3
   * @returns {string} 路径
   */
  audioPath(bvid, kind, ext = 'mp3') {
    return join(this.audioDir, `${bvid}.${kind}.${ext}`)
  }

  /**
   * 找已经存在的音频文件。
   * @param {string} bvid 视频号
   * @param {string} kind 类别
   * @returns {{ ext: 'wav' | 'mp3', path: string } | undefined} 找到的那个
   */
  findAudio(bvid, kind) {
    for (const ext of ['wav', 'mp3']) {
      const path = this.audioPath(bvid, kind, ext)
      if (existsSync(path)) return { ext, path }
    }
    return undefined
  }

  /** 逐句时间戳的落盘路径。 */
  segmentsPath(bvid, kind) { return join(this.audioDir, `${bvid}.${kind}.json`) }

  /** 保存逐句时间戳（与音频同名，只是扩展名 .json）。 */
  async saveSegments(bvid, kind, segments) {
    await writeFile(this.segmentsPath(bvid, kind), JSON.stringify(segments), 'utf8')
  }

  /** 读逐句时间戳；没有就返回空数组（界面退回按字数估算）。 */
  async readSegments(bvid, kind) {
    try {
      const raw = await readFile(this.segmentsPath(bvid, kind), 'utf8')
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  /** 音频是否存在。 */
  hasAudio(bvid, kind) {
    return this.findAudio(bvid, kind) !== undefined
  }

  /**
   * 保存合成音频。**按内容决定扩展名**：IndexTTS 出 wav 就存 wav，接口出 mp3 就存 mp3，
   * 不做有损转码（用户明确要 wav 的原声）。另一种格式的旧文件会被删掉，避免读错。
   * @param {string} bvid 视频号
   * @param {string} kind 类别
   * @param {Uint8Array} bytes 音频字节
   * @returns {Promise<string>} 相对 URL
   */
  async saveAudio(bvid, kind, bytes) {
    const isWav = bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    const ext = isWav ? 'wav' : 'mp3'
    const other = isWav ? 'mp3' : 'wav'
    await writeBytesAtomic(this.audioPath(bvid, kind, ext), bytes)
    await rm(this.audioPath(bvid, kind, other), { force: true })
    return `/api/keyuyu/audio?bvid=${encodeURIComponent(bvid)}&kind=${kind}`
  }

  /**
   * 读取一条音频文件，连同它该用的 MIME。
   * @param {string} bvid 视频号
   * @param {string} kind 类别
   * @returns {Promise<{ bytes: Uint8Array, mime: string }>} 音频与类型
   */
  async readAudio(bvid, kind) {
    const found = this.findAudio(bvid, kind)
    if (found === undefined) throw new Error(`没有这段音频：${bvid} ${kind}`)
    return {
      bytes: await readFile(found.path),
      mime: found.ext === 'wav' ? 'audio/wav' : 'audio/mpeg',
    }
  }

  /** 把记录投影成界面与工具共用的摘要。 */
  static brief(video) {
    return {
      bvid: video.bvid,
      title: video.title,
      owner: video.owner,
      duration: video.duration,
      pubdate: video.pubdate,
      cover: video.cover,
      url: video.url,
      zone: video.zone,
      status: video.status,
      error: video.error,
      createdAt: video.createdAt,
      counts: video.counts,
      has: Object.fromEntries(SUMMARY_KINDS.map(kind => [kind, Boolean(video.summaries?.[kind])])),
      audio: Object.fromEntries(SUMMARY_KINDS.map(kind => [kind, Boolean(video.audio?.[kind])])),
    }
  }
}
