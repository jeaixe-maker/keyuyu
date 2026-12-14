/**
 * 刻鱼鱼看 B 站：分区最新、UP 主投稿、视频详情、弹幕、评论、音轨地址。
 *
 * 全部走公开的 web 接口，带浏览器 UA 与 Referer，并按需做 wbi 签名。
 * 每个接口都留了回退路径，风控拒绝时抛出带接口名的错误，界面能直接看懂。
 * @module @keyuyu/dsh-keyuyu/host/bili
 */

import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync } from 'node:zlib'
import { resolveZone } from './zones.js'

/** 接口基址。 */
const API = 'https://api.bilibili.com'

/** 浏览器 UA：B 站对裸 Node 客户端响应 412。 */
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** wbi 混淆表。 */
const MIXIN_KEY_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61,
  26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36,
  20, 34, 44, 52,
]

/** B 站接口错误。 */
export class BiliError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: number, endpoint?: string }} [details]
   */
  constructor(message, details = {}) {
    super(message)
    this.name = 'BiliError'
    this.code = details.code
    this.endpoint = details.endpoint
  }
}

/** 每个客户端实例共享的请求节流。 */
export class BiliClient {
  /**
   * @param {ReturnType<import('./settings.js').defaultSettings>} settings
   * @param {(message: string) => void} [log]
   */
  constructor(settings, log = () => {}) {
    this.settings = settings
    this.log = log
    /** @type {{ SESSDATA: string, bili_jct: string, buvid3: string }} */
    this.cookies = settings.bili
    this.wbi = undefined
    this.lastRequestAt = 0
    /** 节流队列：并发请求（弹幕 + 评论 + 音轨）也按间隔排队，不能一起冲出去。 */
    this.requestChain = Promise.resolve()
  }

  /**
   * Cookie 头。
   *
   * 只带读操作需要的两个：`SESSDATA`（登录态）与 `buvid3`（风控指纹）。
   * `bili_jct` 是写操作的 csrf token——刻鱼鱼只读，永远不发它，也不拿它
   * 做任何 csrf 参数；设置页保留该字段只为和用户习惯的表单对齐。
   */
  cookieHeader() {
    const parts = []
    if (this.cookies.SESSDATA !== '') parts.push(`SESSDATA=${this.cookies.SESSDATA}`)
    if (this.cookies.buvid3 !== '') parts.push(`buvid3=${this.cookies.buvid3}`)
    return parts.join('; ')
  }

  /** 通用请求头。 */
  headers(extra = {}) {
    const cookie = this.cookieHeader()
    return {
      'user-agent': USER_AGENT,
      referer: 'https://www.bilibili.com/',
      origin: 'https://www.bilibili.com',
      'accept-language': 'zh-CN,zh;q=0.9',
      ...(cookie === '' ? {} : { cookie }),
      ...extra,
    }
  }

  /**
   * 按设置的最小间隔节流。
   *
   * 弹幕、评论、音轨现在并发发起，所以等待也要串行：排在队尾的那个等前一个
   * 放行之后再算自己的间隔，否则三个请求会同时打到 B 站。
   */
  throttle() {
    const run = async () => {
      const interval = this.settings.requestIntervalMs
      const wait = this.lastRequestAt + interval - Date.now()
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
      this.lastRequestAt = Date.now()
    }
    const next = this.requestChain.then(run, run)
    this.requestChain = next.catch(() => {})
    return next
  }

  /**
   * 取 JSON 并校验 B 站的 code 字段。
   * @param {string} path
   * @param {Record<string, string | number | boolean | undefined>} [params]
   * @param {{ sign?: boolean }} [options]
   */
  async json(path, params = {}, options = {}) {
    await this.throttle()
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') query.set(key, String(value))
    }
    if (options.sign === true && this.cookies.SESSDATA !== '') await this.sign(query)
    const url = `${API}${path}?${query.toString()}`
    const response = await fetch(url, { headers: this.headers(), redirect: 'follow', signal: AbortSignal.timeout(20_000) })
    if (response.status === 412 || response.status === 429) {
      throw new BiliError('B 站触发了风控（HTTP ' + response.status + '）：把「请求间隔」调大一些，并确认 Cookie 是最新的；等十几分钟再试。', {
        code: response.status,
        endpoint: path,
      })
    }
    if (!response.ok) {
      throw new BiliError(`B 站接口 ${path} 返回 HTTP ${response.status}（Cookie 可能已过期，或触发风控）`, {
        code: response.status,
        endpoint: path,
      })
    }
    /** @type {any} */
    const payload = await response.json()
    if (typeof payload?.code !== 'number') throw new BiliError(`B 站接口 ${path} 返回了非预期数据`, { endpoint: path })
    if (payload.code !== 0) {
      throw new BiliError(`B 站接口 ${path} 返回错误 ${payload.code}：${payload.message ?? '未知原因'}`, {
        code: payload.code,
        endpoint: path,
      })
    }
    return payload.data
  }

  /** 取 wbi 密钥（缓存 10 分钟）。 */
  async wbiKeys() {
    if (this.wbi !== undefined && Date.now() - this.wbi.at < 600_000) return this.wbi.key
    const data = await this.json('/x/web-interface/nav')
    const img = typeof data?.wbi_img?.img_url === 'string' ? data.wbi_img.img_url : ''
    const sub = typeof data?.wbi_img?.sub_url === 'string' ? data.wbi_img.sub_url : ''
    const raw = `${img.split('/').pop()?.split('.')[0] ?? ''}${sub.split('/').pop()?.split('.')[0] ?? ''}`
    if (raw.length < 64) throw new BiliError('无法取得 wbi 签名密钥：Cookie 可能已过期')
    const key = MIXIN_KEY_TAB.map(index => raw[index]).join('').slice(0, 32)
    this.wbi = { key, at: Date.now() }
    return key
  }

  /** 给查询参数补 wbi 签名。 */
  async sign(query) {
    const key = await this.wbiKeys()
    query.set('wts', String(Math.round(Date.now() / 1000)))
    const sorted = [...query.entries()].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    const cleaned = sorted
      .map(([name, value]) => {
        const safe = String(value).replace(/[!'()*]/g, '')
        return `${encodeURIComponent(name)}=${encodeURIComponent(safe)}`
      })
      .join('&')
    query.set('w_rid', createHash('md5').update(`${cleaned}${key}`).digest('hex'))
  }

  /**
   * 一页分区最新列表（只有父分区有效）。
   * @param {number} rid 父分区 tid
   * @param {number} pageSize
   * @param {number} [pn]
   */
  async newlist(rid, pageSize, pn = 1) {
    const data = await this.json('/x/web-interface/newlist', { rid, type: 0, ps: pageSize, pn })
    return Array.isArray(data?.archives) ? data.archives : []
  }

  /**
   * 分区最新视频。
   *
   * 实测结论：`newlist` 只对父分区返回条目，子分区一律空列表；
   * 所以子分区订阅会取父分区的列表，再按条目里的 `tname` 过滤，
   * 一页不够就继续翻两页，仍为空才退回父分区列表并记一条日志。
   * @param {number} rid 订阅的分区号（父或子）
   * @param {number} limit
   */
  async zoneVideos(rid, limit) {
    const resolved = resolveZone(rid)
    const pageSize = Math.min(50, Math.max(limit * 5, 20))
    const first = await this.newlist(resolved.fetchRid, pageSize, 1)
    if (resolved.childName === undefined) {
      if (first.length === 0) {
        throw new BiliError(`分区 ${resolved.label}（${resolved.fetchRid}）返回空列表：Cookie 可能已失效，或者这个分区暂时没有内容。`, { endpoint: '/x/web-interface/newlist' })
      }
      return first.map(toVideoBrief).filter(Boolean).slice(0, limit)
    }

    let matched = first.filter(item => item.tname === resolved.childName)
    for (let pn = 2; matched.length < limit && pn <= 3; pn++) {
      const more = await this.newlist(resolved.fetchRid, pageSize, pn)
      if (more.length === 0) break
      matched = matched.concat(more.filter(item => item.tname === resolved.childName))
    }
    // 翻页可能带回同一条投稿，按 bvid 去重。
    const unique = [...new Map(matched.map(item => [item.bvid, item])).values()]
    if (unique.length === 0) {
      this.log(`分区「${resolved.label}」在父分区 ${resolved.fetchRid} 的前 3 页里没有投稿，先按父分区给列表`)
      return first.map(toVideoBrief).filter(Boolean).slice(0, limit)
    }
    return unique.map(toVideoBrief).filter(Boolean).slice(0, limit)
  }

  /**
   * UP 主最新投稿。
   * @param {string} mid
   * @param {number} limit
   */
  async upVideos(mid, limit) {
    const pageSize = Math.min(50, Math.max(limit, 5))
    try {
      const data = await this.json('/x/space/wbi/arc/search', {
        mid,
        ps: pageSize,
        pn: 1,
        order: 'pubdate',
        platform: 'web',
        web_location: 1550101,
        dm_img_list: '[]',
        dm_img_str: 'V2ViR0wgMS4wIChPcGVuR0wgRVMgMi4wIENocm9taXVtKQ',
        dm_cover_img_str: 'QU5HTEUgKEludGVsLCBJbnRlbChSKSBVSEQgR3JhcGhpY3MgNjMwICgweDAwMDAzRTlCKSBEaXJlY3QzRDExIHZzXzVfMCBwc181XzAsIEQzRDExKUdvb2dsZSBJbmMuIChJbnRlbCk',
      }, { sign: true })
      const list = data?.list?.vlist
      if (Array.isArray(list)) return list.map(toVideoBrief).filter(Boolean)
    } catch (error) {
      this.log(`UP ${mid} 的 wbi 接口失败，改用旧接口：${error instanceof Error ? error.message : String(error)}`)
    }
    const data = await this.json('/x/space/arc/search', { mid, ps: pageSize, pn: 1, order: 'pubdate' })
    return (Array.isArray(data?.list?.vlist) ? data.list.vlist : []).map(toVideoBrief).filter(Boolean)
  }

  /**
   * 视频详情。
   * @param {string} bvid
   */
  async view(bvid) {
    const data = await this.json('/x/web-interface/view', { bvid })
    const pages = Array.isArray(data?.pages) ? data.pages : []
    const first = pages[0]
    return {
      bvid: String(data?.bvid ?? bvid),
      aid: Number(data?.aid ?? 0),
      cid: Number(first?.cid ?? data?.cid ?? 0),
      title: String(data?.title ?? bvid),
      desc: String(data?.desc ?? ''),
      duration: Number(first?.duration ?? data?.duration ?? 0),
      pubdate: Number(data?.pubdate ?? 0),
      cover: String(data?.pic ?? ''),
      url: `https://www.bilibili.com/video/${data?.bvid ?? bvid}`,
      owner: { mid: String(data?.owner?.mid ?? ''), name: String(data?.owner?.name ?? '') },
      stat: {
        view: Number(data?.stat?.view ?? 0),
        danmaku: Number(data?.stat?.danmaku ?? 0),
        reply: Number(data?.stat?.reply ?? 0),
        like: Number(data?.stat?.like ?? 0),
      },
    }
  }

  /**
   * 弹幕文本列表。XML 接口给的是采样集（不是全量），这里只当"观众反应"用。
   * @param {number} cid
   * @returns {Promise<string[]>}
   */
  async danmaku(cid) {
    await this.throttle()
    // comment.bilibili.com 只认 UA，不需要登录态，比 /x/v1/dm/list.so 稳。
    const response = await fetch(`https://comment.bilibili.com/${cid}.xml`, {
      signal: AbortSignal.timeout(20_000),
      headers: { 'user-agent': USER_AGENT, referer: 'https://www.bilibili.com/' },
    })
    if (!response.ok) throw new BiliError(`弹幕接口返回 HTTP ${response.status}`, { code: response.status })
    const buffer = Buffer.from(await response.arrayBuffer())
    const xml = decodeMaybeCompressed(buffer)
    const texts = []
    for (const match of xml.matchAll(/<d\b[^>]*>([\s\S]*?)<\/d>/g)) {
      const text = decodeEntities(match[1]).trim()
      if (text !== '') texts.push(text)
    }
    return texts
  }

  /**
   * 热门评论。oid 是 aid，sort=2 才是热度序。
   * @param {number} aid
   * @param {{ pages?: number, pageSize?: number }} [options]
   */
  async comments(aid, options = {}) {
    const pages = options.pages ?? 3
    const pageSize = options.pageSize ?? 20
    const collected = []
    for (let pn = 1; pn <= pages; pn++) {
      let replies
      try {
        const data = await this.json('/x/v2/reply', { type: 1, oid: aid, sort: 2, pn, ps: pageSize })
        replies = data?.replies
      } catch (error) {
        this.log(`评论接口第 ${pn} 页失败：${error instanceof Error ? error.message : String(error)}`)
        break
      }
      if (!Array.isArray(replies) || replies.length === 0) break
      for (const reply of replies) {
        const message = String(reply?.content?.message ?? '').trim()
        if (message === '') continue
        collected.push({
          user: String(reply?.member?.uname ?? '匿名'),
          text: message,
          like: Number(reply?.like ?? 0),
          replies: Number(reply?.rcount ?? 0),
        })
      }
      if (collected.length >= pageSize * pages) break
    }
    return collected
  }

  /**
   * 音轨地址：优先 dash 音频流，回退 durl。
   * @param {{ bvid: string, cid: number }} video
   * @returns {Promise<{ url: string, mime: string, backup: string[] }>}
   */
  async audioUrl(video) {
    const params = {
      bvid: video.bvid,
      cid: video.cid,
      fnval: 16,
      fnver: 0,
      fourk: 1,
      // platform=pc 才给 dash 音轨；html5 只给低清 mp4。音轨直链需要 Referer 防盗链。
      platform: 'pc',
      high_quality: 1,
    }
    let data
    try {
      data = await this.json('/x/player/wbi/playurl', params, { sign: true })
    } catch (error) {
      this.log(`playurl 签名接口失败，改用旧接口：${error instanceof Error ? error.message : String(error)}`)
      data = await this.json('/x/player/playurl', params)
    }
    const audio = Array.isArray(data?.dash?.audio) ? [...data.dash.audio] : []
    if (audio.length > 0) {
      // 30280(192K) > 30232(132K) > 30216(64K)；同档再比码率。
      audio.sort((left, right) =>
        Number(right.id ?? 0) - Number(left.id ?? 0) || Number(right.bandwidth ?? 0) - Number(left.bandwidth ?? 0))
      const best = audio[0]
      const url = String(best.baseUrl ?? best.base_url ?? '')
      if (url === '') throw new BiliError('音轨地址为空：这个视频可能限制播放')
      const backup = [best.backupUrl, best.backup_url].flat().filter(value => typeof value === 'string' && value !== '')
      return { url, mime: String(best.mimeType ?? best.mime_type ?? 'audio/mp4'), backup }
    }
    const durl = Array.isArray(data?.durl) ? data.durl : []
    if (durl.length > 0) return { url: String(durl[0].url ?? ''), mime: 'video/x-flv', backup: [] }
    throw new BiliError('这个视频没有可下载的音轨（可能是付费/大会员内容或已下架）')
  }

  /**
   * 下载音轨到本地。
   * @param {{ url: string, backup: string[], mime: string }} source
   * @param {string} target
   */
  async downloadAudio(source, target) {
    const candidates = [source.url, ...source.backup]
    let lastError
    for (const url of candidates) {
      try {
        await this.throttle()
        const response = await fetch(url, { headers: this.headers({ accept: '*/*', range: 'bytes=0-' }), signal: AbortSignal.timeout(600_000) })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (bytes.byteLength < 1024) throw new Error('下载内容过小')
        await writeFile(target, bytes)
        return bytes.byteLength
      } catch (error) {
        lastError = error
      }
    }
    throw new BiliError(`音轨下载失败：${lastError instanceof Error ? lastError.message : String(lastError)}`)
  }
}

/** 分区/投稿列表的条目统一成内部结构。 */
function toVideoBrief(raw) {
  if (raw === null || typeof raw !== 'object') return undefined
  const bvid = String(raw.bvid ?? '')
  if (!bvid.startsWith('BV')) return undefined
  return {
    bvid,
    title: String(raw.title ?? bvid),
    zone: String(raw.tname ?? ''),
    owner: { mid: String(raw.owner?.mid ?? raw.mid ?? ''), name: String(raw.owner?.name ?? raw.author ?? '') },
    duration: Number(raw.duration ?? parseLength(raw.length) ?? 0),
    pubdate: Number(raw.pubdate ?? raw.created ?? 0),
    cover: String(raw.pic ?? ''),
    url: `https://www.bilibili.com/video/${bvid}`,
    stat: {
      view: Number(raw.stat?.view ?? raw.play ?? 0),
      danmaku: Number(raw.stat?.danmaku ?? raw.video_review ?? 0),
      reply: Number(raw.stat?.reply ?? 0),
    },
  }
}

/** "12:34" / "1:02:03" → 秒。 */
function parseLength(value) {
  if (typeof value !== 'string' || value === '') return undefined
  const parts = value.split(':').map(Number)
  if (parts.some(part => Number.isNaN(part))) return undefined
  return parts.reduce((total, part) => total * 60 + part, 0)
}

/** 弹幕 XML 可能是 deflate 压缩的，且经常不带 content-encoding；按内容逐种尝试。 */
function decodeMaybeCompressed(buffer) {
  if (buffer[0] === 0x3c) return buffer.toString('utf8')
  for (const inflate of [inflateSync, inflateRawSync, gunzipSync, brotliDecompressSync]) {
    try {
      const text = inflate(buffer).toString('utf8')
      if (text.includes('<d ') || text.includes('<i>')) return text
    } catch { /* 换下一种解压方式 */ }
  }
  return buffer.toString('utf8')
}

/** 弹幕正文里的 XML 实体。 */
function decodeEntities(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

/**
 * 快速自检：能否读到分区列表与视频详情。
 * @param {BiliClient} client
 */
export async function probeBili(client) {
  const videos = await client.zoneVideos(17, 3)
  if (videos.length === 0) throw new BiliError('分区接口返回空列表，Cookie 可能无效')
  const detail = await client.view(videos[0].bvid)
  return { ok: true, message: `B 站接口可用，示例视频：${detail.title}` }
}
