/**
 * 刻鱼鱼的宿主运行时：设置、鱼塘、执行器与进度状态集中在这里。
 *
 * 浏览器半、模型工具和 HTTP 路由都只通过这个对象读写状态，因此三者看到
 * 的是同一份设置与同一个鱼塘，不会出现「界面里改了、工具里没变」。
 * @module @keyuyu/dsh-keyuyu/host/host
 */

import { ensureWhisper, ensureWhisperModel } from './asr-local.js'
import { installFfmpeg, locateFfmpeg } from './media.js'
import { harnessComplete, pickRoute } from './llm.js'
import { Fisher } from './pipeline.js'
import { loadSettings, missingRequirements, normalizeSettings, publicSettings, resolveDataDir, saveSettings } from './settings.js'
import { Library } from './store.js'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

/** 刻鱼鱼运行时。 */
export class KeyuyuHost {
  /**
   * @param {{ log?: (message: string) => void, llm?: () => object | undefined }} [options]
   */
  constructor(options = {}) {
    this.log = options.log ?? (() => {})
    /** 取宿主 llm 服务；它晚于插件激活，所以每次现取。 */
    this.llm = options.llm ?? (() => undefined)
    /** 解析好的模型路由；设置变了就作废。 */
    this.routeCache = undefined
    /** @type {ReturnType<typeof import('./settings.js').defaultSettings>} */
    this.settings = normalizeSettings({})
    /** @type {Library | undefined} */
    this.library = undefined
    /** @type {Fisher | undefined} */
    this.fisher = undefined
    /** 进度事件环形缓冲，供界面轮询。 */
    this.events = []
    /** 最近一次错误。 */
    this.lastError = undefined
    /** 是否正在准备本地识别所需的文件。 */
    this.preparing = false
    /** 左侧鱼塘点中的那一条；主区域据此展示全文。 */
    this.selectedBvid = null
    /** 初始化完成的 promise。 */
    this.ready = this.#init()
  }

  /** 读取设置、就绪鱼塘与执行器。 */
  async #init() {
    const probe = await loadSettings(normalizeSettings({}))
    this.settings = probe
    const dataDir = resolveDataDir(probe)
    await mkdir(join(dataDir, 'audio'), { recursive: true })
    this.library = new Library(dataDir)
    await this.library.load()
    this.fisher = new Fisher({
      getSettings: async () => this.settings,
      library: this.library,
      log: message => this.log(message),
      emit: event => this.#emit(event),
      summarize: request => this.summarize(request),
    })
    // 先探一次登录模型，界面与缺失项才有东西可显示。
    void this.resolveRoute()
  }

  /**
   * 解析一次模型路由并缓存；没有登录模型时返回 undefined。
   * @returns {Promise<{ provider: string, model: string } | undefined>}
   */
  async resolveRoute() {
    if (this.routeCache !== undefined) return this.routeCache
    const llm = this.llm()
    if (llm === undefined) return undefined
    const route = await pickRoute(llm, { provider: this.settings.llmProvider, model: this.settings.llmModel })
    this.routeCache = route
    return route
  }

  /**
   * 一次总结：走宿主已登录的模型。
   * @param {{ system: string, user: string, maxTokens?: number }} request
   * @returns {Promise<string>}
   */
  async summarize(request) {
    const llm = this.llm()
    const route = await this.resolveRoute()
    if (route === undefined) throw new Error('没有可用的 Harness 模型：请在设置里选择总结模型，或改用接口模式')
    return await harnessComplete(llm, route, request)
  }

  /** 总结走哪条路：`harness` 用登录模型，`http` 用接口地址 + 密钥。 */
  get summarySource() {
    if (this.settings.summarySource === 'http') return 'http'
    if (this.settings.summarySource === 'harness') return 'harness'
    return this.routeCache === undefined ? 'http' : 'harness'
  }

  /** 把一条事件放进缓冲并转发。 */
  #emit(event) {
    this.events.push(event)
    if (this.events.length > 200) this.events.splice(0, this.events.length - 200)
    this.log(`[刻鱼鱼] ${event.bvid ?? ''} ${event.stage ?? ''} ${event.message ?? ''}`)
  }

  /** 等待初始化。 */
  async whenReady() {
    await this.ready
    return this
  }

  /** 当前设置的对外视图。 */
  state() {
    const settings = this.settings
    const videos = this.library?.list() ?? []
    const harness = this.routeCache !== undefined
    return {
      settings: publicSettings(settings),
      missing: missingRequirements(settings, { harness }),
      model: {
        source: this.summarySource,
        provider: harness ? this.routeCache.provider : '',
        model: harness ? this.routeCache.model : '',
        chatModel: settings.chatModel,
      },
      running: this.fisher?.running ?? false,
      preparing: this.preparing,
      selected: this.selectedBvid,
      videos: videos.map(video => Library.brief(video)),
      rounds: (this.library?.state.rounds ?? []).slice(0, 5),
      events: this.events.slice(-40),
      lastError: this.lastError,
    }
  }

  /** 保存设置补丁。 */
  async updateSettings(patch) {
    this.settings = await saveSettings(this.settings, patch)
    // 改了模型设置就可能换路由，缓存作废。
    this.routeCache = undefined
    void this.resolveRoute()
    this.#emit({ type: 'settings', stage: 'saved', message: '设置已保存' })
    return publicSettings(this.settings)
  }

  /** 取一条视频的完整记录。 */
  video(bvid) {
    return this.library?.get(bvid)
  }

  /** 背景跑一轮开渔。 */
  async startRound(options = {}) {
    await this.whenReady()
    const fisher = this.fisher
    if (fisher === undefined) throw new Error('刻鱼鱼还没初始化完')
    if (fisher.running) return { started: false, message: '已经有一轮在跑' }
    const missing = missingRequirements(this.settings, { harness: this.routeCache !== undefined })
    if (missing.length > 0) throw new Error(`还差这些设置：${missing.join('、')}`)
    fisher.runRound(options).then(round => {
      this.lastError = undefined
      this.#emit({ type: 'round', stage: 'finished', message: `本轮完成 ${round.count} 个视频` })
    }).catch(error => {
      this.lastError = error instanceof Error ? error.message : String(error)
      this.#emit({ type: 'round', stage: 'failed', message: `本轮失败：${this.lastError}` })
    })
    return { started: true, message: '开渔了' }
  }

  /**
   * 记下左侧鱼塘点中的那一条，主区域据此展示全文。传 null 关闭。
   * @param {string | null} bvid
   * @returns {string | null} 记录后的值
   */
  select(bvid) {
    const value = typeof bvid === 'string' && bvid.trim() !== '' ? bvid.trim() : null
    this.selectedBvid = value
    return value
  }

  /** 背景看一个视频。 */
  async startWatch(bvid) {
    await this.whenReady()
    const missing = missingRequirements(this.settings, { for: 'watch', harness: this.routeCache !== undefined })
    if (missing.length > 0) throw new Error(`还差这些设置：${missing.join('、')}`)
    const fisher = this.fisher
    fisher.watchVideo(bvid).catch(error => {
      this.lastError = error instanceof Error ? error.message : String(error)
      this.#emit({ type: 'progress', bvid, stage: 'failed', message: this.lastError })
    })
    return { started: true, message: `开始看 ${bvid}` }
  }

  /**
   * 准备本地识别：ffmpeg + whisper 二进制 + 模型。
   *
   * 首次约 200 MB，之后就是现成的；后台跑，进度通过 events 轮询。
   * @returns {Promise<{ started: boolean, message: string }>}
   */
  async startPrepare() {
    await this.whenReady()
    if (this.preparing) return { started: false, message: '已经在准备了，等它跑完' }
    this.preparing = true
    const log = message => this.#emit({ type: 'prepare', stage: 'progress', message })
    const settings = this.settings
    ;(async () => {
      try {
        log('检查 ffmpeg')
        const ffmpeg = await locateFfmpeg(settings) ?? await installFfmpeg(settings, log)
        log(`ffmpeg 就绪：${ffmpeg}`)
        const whisper = await ensureWhisper(settings, log)
        const model = await ensureWhisperModel(settings, log)
        this.lastError = undefined
        this.#emit({ type: 'prepare', stage: 'done', message: `本地识别已就绪（模型 ${model}，whisper ${whisper}）` })
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error)
        this.#emit({ type: 'prepare', stage: 'failed', message: `准备失败：${this.lastError}` })
      } finally {
        this.preparing = false
      }
    })()
    return { started: true, message: '开始准备本地识别（首次约 200 MB，进度见下方日志）' }
  }
}
