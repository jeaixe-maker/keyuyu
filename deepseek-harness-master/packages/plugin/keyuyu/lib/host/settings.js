/**
 * 刻鱼鱼设置：默认值、读写、对外脱敏与校验。
 *
 * 设置保存在 Harness 主目录（默认 ~/.dsh/keyuyu/settings.json），因此
 * 修改 Cookie 或 API 地址既不需要改 profile 补丁，也不会进入会话日志。
 * @module @keyuyu/dsh-keyuyu/host/settings
 */

import { join } from 'node:path'
import { defaultDataDir, readJson, writeJsonAtomic } from './util.js'

// 分区表在 zones.js：父分区与子分区的关系是实测出来的，这里只做转出。
import { ZONE_PRESETS } from './zones.js'
export { ZONE_PRESETS }

/** 本地 whisper 可选模型档位（与 asr-local.js 的 WHISPER_MODELS 保持一致）。 */
const WHISPER_KEYS = new Set(['tiny', 'base', 'small-q5_1', 'small'])

/** 默认设置。 */
export function defaultSettings() {
  return {
    /** OpenAI 兼容接口根地址，例如 https://api.deepseek.com/v1 。 */
    apiBase: '',
    apiKey: '',
    chatModel: 'deepseek-chat',
    /**
     * 总结走哪条路：`harness` = 用宿主已登录的模型（不用填密钥）、
     * `http` = 用上面的接口地址 + 密钥、`auto` = 有登录模型就用它。
     */
    summarySource: 'auto',
    /** 指定模型路由；留空表示从 Harness 已注册的 provider 里自动挑。 */
    llmProvider: '',
    llmModel: '',
    /** 语音识别（ASR）接口：留空则复用 apiBase。 */
    asrBase: '',
    asrModel: 'whisper-1',
    asrLanguage: 'zh',
    /** 语音识别方式：caps（CapsWriter 本地服务，默认）、local（whisper.cpp）或 api（OpenAI 兼容接口）。 */
    asrProvider: 'caps',
    /** CapsWriter-Offline 的 WebSocket 地址。 */
    capsAddr: '127.0.0.1:6016',
    /** CapsWriter-Offline 的安装目录（换机器时把整个目录拷过去，填这里）。 */
    capsDir: '',
    /**
     * 连不上时要不要自动把 start_server.exe 拉起来。
     * 默认关：Windows 上 PyInstaller 的控制台程序从 Node 启动一定会带出黑框，
     * 藏不掉（试过 wscript/VBS、隐藏窗口，都会被 PyInstaller 建出控制台）。
     * 想要"看不见"就用桌面上的「启动刻鱼鱼识别」隐形启动器。
     */
    capsAutoStart: false,
    /** 本地 whisper 的模型档位。 */
    whisperModel: 'small-q5_1',
    /** 语音合成（TTS）接口：留空则复用 apiBase。 */
    ttsBase: '',
    /** 语音合成走哪种接口：`openai`（JSON + 音频字节）、`indextts`（multipart + SSE）或 `gptsovits`（本地 HTTP + wav）。 */
    ttsProvider: 'openai',
    /** IndexTTS / GPT-SoVITS 的音色参考音频（3~10 秒 wav）。 */
    ttsRefAudio: '',
    /** GPT-SoVITS 必填：参考音频里说的原话（用来对齐音色）。 */
    ttsPromptText: '',
    /** GPT-SoVITS 的语种：zh / en / ja / auto。 */
    ttsLang: 'zh',
    /** GPT-SoVITS 接口版本：`v1`（老 api.py）或 `v2`（api_v2.py，支持批量推理）。 */
    ttsApiVersion: 'v1',
    /** v2 接口的批量大小：一次并行推理多少句。 */
    ttsBatchSize: 8,
    /** v5dev 的采样步数（官方默认 32）。 */
    ttsSteps: 32,
    /** v5dev 的 CFG（官方默认 1.30）。 */
    ttsCfg: 1.3,
    /** 语速：1.0 是模型原生，<1 更慢（0.9 ≈ 慢 10%）。 */
    ttsSpeedFactor: 0.9,
    /** 句间停顿秒数（官方默认 0.3）。 */
    ttsPause: 0.4,
    /** IndexTTS 情绪：`0` 跟随参考音频、`2` 用向量。 */
    ttsEmoMode: '0',
    /** IndexTTS 情绪向量（8 个 0~1）：喜、怒、哀、惧、厌恶、低落、惊喜、平静。 */
    ttsEmoVector: '0,0,0,0,0,0,0,0.8',
    /** 合成哪几类：`review` 只合点评（省时间）、`all` 五类都合。 */
    ttsKinds: 'review',
    /** 合成端点路径；本地自建服务可能不叫 /audio/speech。 */
    ttsPath: '/audio/speech',
    ttsModel: 'tts-1',
    /**
     * 音色名。约定：**填当前角色名**（现在是 keqing），换角色就改成新角色名，
     * 不要写成 alloy 这类供应商默认值。
     */
    ttsVoice: 'keqing',
    ttsSpeed: 1,
    /** B 站凭据。 */
    bili: { SESSDATA: '', bili_jct: '', buvid3: '' },
    /** 订阅的分区 rid 列表。 */
    zones: [],
    /** 订阅的 UP 主：{ mid, name }。 */
    ups: [],
    limits: {
      /** 每个分区每轮总结多少个最新视频。 */
      perZone: 2,
      /** 每个 UP 主每轮总结多少个新视频。 */
      perUp: 1,
      /** 只处理时长不少于该分钟数的视频（UP 主长视频）。 */
      minDurationMin: 10,
      /** 单个视频最长转写分钟数，超出部分丢弃。 */
      maxMinutes: 90,
      /** 每轮最多处理多少个视频。 */
      maxVideosPerRun: 6,
    },
    /** 是否自动合成语音。 */
    autoTts: true,
    /** 是否注入刻晴角色提示词。 */
    personaEnabled: true,
    /** 自定义 ffmpeg 路径，留空则自动查找/下载。 */
    ffmpegPath: '',
    /** 数据目录，留空则使用 <DSH_HOME>/keyuyu。 */
    dataDir: '',
    /** 请求 B 站时的最小间隔（毫秒），避免风控。 */
    requestIntervalMs: 1200,
    /** 桌宠：是否随刻鱼鱼一起启动。 */
    petEnabled: true,
    /** 桌宠工程目录（含 .venv 与 server/app.py）。 */
    petDir: '/home/radxa/刻鱼鱼/live2d-pet',
    /** 桌宠模型（Mao / Haru / Hiyori / Wanko）。 */
    petModel: 'keyuyu',
    /** 副屏序号（1 = 主屏）。 */
    petScreen: 2,
    /** 桌宠页面端口。 */
    petHttpPort: 8123,
    /** 桌宠 WebSocket 端口。 */
    petWsPort: 8124,
    /** 插件 ↔ Python 的 LLM 桥端口。 */
    petBridgePort: 8125,
    /** 心智来源：harness（免 key）/ rules（纯规则）。 */
    petMind: 'harness',
  }
}

/**
 * 设置文件的完整路径。
 *
 * 固定放在 `<DSH_HOME>/keyuyu/settings.json`，不跟随 `dataDir`：否则一旦改了
 * 数据目录，设置文件会跟着搬走，下次启动按默认位置就读不到了。
 */
export function settingsFile() {
  return join(defaultDataDir(), 'settings.json')
}

/** 数据目录：设置里的 dataDir 优先。 */
export function resolveDataDir(settings) {
  const configured = typeof settings?.dataDir === 'string' ? settings.dataDir.trim() : ''
  return configured.length > 0 ? configured : defaultDataDir()
}

/** 数字字段的范围夹取。 */
function number(value, fallback, min, max) {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(parsed)))
}

/** 布尔字段。 */
function bool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

/** 文本字段。 */
function text(value, fallback = '') {
  return typeof value === 'string' ? value : fallback
}

/**
 * 把磁盘上的任意值合并成完整设置；未知字段被丢弃，越界数字被夹取。
 * @param {unknown} raw
 * @returns {ReturnType<typeof defaultSettings>}
 */
export function normalizeSettings(raw) {
  const base = defaultSettings()
  const input = raw !== null && typeof raw === 'object' ? /** @type {Record<string, any>} */ (raw) : {}
  const limits = input.limits !== null && typeof input.limits === 'object' ? input.limits : {}
  const bili = input.bili !== null && typeof input.bili === 'object' ? input.bili : {}
  const zones = Array.isArray(input.zones)
    ? [...new Set(input.zones.map(zone => Number(zone)).filter(zone => Number.isInteger(zone) && zone >= 0))]
    : base.zones
  const ups = Array.isArray(input.ups)
    ? input.ups
      .map(entry => {
        const mid = String(entry?.mid ?? '').trim()
        return /^\d+$/.test(mid) ? { mid, name: text(entry?.name, '').trim() || mid } : undefined
      })
      .filter(entry => entry !== undefined)
    : base.ups
  return {
    apiBase: text(input.apiBase, base.apiBase).trim(),
    apiKey: text(input.apiKey, base.apiKey).trim(),
    chatModel: text(input.chatModel, base.chatModel).trim() || base.chatModel,
    summarySource: ['harness', 'http', 'auto'].includes(input.summarySource) ? input.summarySource : base.summarySource,
    llmProvider: text(input.llmProvider, base.llmProvider).trim(),
    llmModel: text(input.llmModel, base.llmModel).trim(),
    asrBase: text(input.asrBase, base.asrBase).trim(),
    asrModel: text(input.asrModel, base.asrModel).trim() || base.asrModel,
    asrLanguage: text(input.asrLanguage, base.asrLanguage).trim() || base.asrLanguage,
    asrProvider: ['api', 'caps', 'local'].includes(input.asrProvider) ? input.asrProvider : base.asrProvider,
    capsAddr: text(input.capsAddr, base.capsAddr).trim() || base.capsAddr,
    capsDir: text(input.capsDir, base.capsDir).trim(),
    capsAutoStart: bool(input.capsAutoStart, base.capsAutoStart),
    whisperModel: WHISPER_KEYS.has(input.whisperModel) ? input.whisperModel : base.whisperModel,
    ttsBase: text(input.ttsBase, base.ttsBase).trim(),
    ttsProvider: ['indextts', 'gptsovits'].includes(input.ttsProvider) ? input.ttsProvider : 'openai',
    ttsRefAudio: text(input.ttsRefAudio, base.ttsRefAudio).trim(),
    ttsPromptText: text(input.ttsPromptText, base.ttsPromptText).trim(),
    ttsLang: ['zh', 'en', 'ja', 'auto'].includes(input.ttsLang) ? input.ttsLang : base.ttsLang,
    ttsApiVersion: input.ttsApiVersion === 'v2' ? 'v2' : 'v1',
    ttsBatchSize: number(input.ttsBatchSize, base.ttsBatchSize, 1, 32),
    ttsSteps: number(input.ttsSteps, base.ttsSteps, 1, 64),
    ttsCfg: Math.min(3, Math.max(0, Number.isFinite(Number(input.ttsCfg)) ? Number(input.ttsCfg) : base.ttsCfg)),
    ttsSpeedFactor: Math.min(2, Math.max(0.5, Number.isFinite(Number(input.ttsSpeedFactor)) ? Number(input.ttsSpeedFactor) : base.ttsSpeedFactor)),
    ttsPause: Math.min(2, Math.max(0, Number.isFinite(Number(input.ttsPause)) ? Number(input.ttsPause) : base.ttsPause)),
    ttsEmoMode: input.ttsEmoMode === '2' ? '2' : '0',
    ttsEmoVector: text(input.ttsEmoVector, base.ttsEmoVector).trim() || base.ttsEmoVector,
    ttsKinds: input.ttsKinds === 'all' ? 'all' : 'review',
    ttsPath: text(input.ttsPath, base.ttsPath).trim() || base.ttsPath,
    ttsModel: text(input.ttsModel, base.ttsModel).trim() || base.ttsModel,
    ttsVoice: text(input.ttsVoice, base.ttsVoice).trim() || base.ttsVoice,
    ttsSpeed: Math.min(4, Math.max(0.25, Number.isFinite(Number(input.ttsSpeed)) ? Number(input.ttsSpeed) : base.ttsSpeed)),
    bili: {
      SESSDATA: text(bili.SESSDATA, '').trim(),
      bili_jct: text(bili.bili_jct, '').trim(),
      buvid3: text(bili.buvid3, '').trim(),
    },
    zones,
    ups,
    limits: {
      perZone: number(limits.perZone, base.limits.perZone, 0, 20),
      perUp: number(limits.perUp, base.limits.perUp, 0, 20),
      minDurationMin: number(limits.minDurationMin, base.limits.minDurationMin, 0, 600),
      maxMinutes: number(limits.maxMinutes, base.limits.maxMinutes, 1, 600),
      maxVideosPerRun: number(limits.maxVideosPerRun, base.limits.maxVideosPerRun, 1, 30),
    },
    autoTts: bool(input.autoTts, base.autoTts),
    personaEnabled: bool(input.personaEnabled, base.personaEnabled),
    ffmpegPath: text(input.ffmpegPath, '').trim(),
    dataDir: text(input.dataDir, '').trim(),
    requestIntervalMs: number(input.requestIntervalMs, base.requestIntervalMs, 0, 10_000),
    petEnabled: bool(input.petEnabled, base.petEnabled),
    petDir: text(input.petDir, base.petDir).trim() || base.petDir,
    petModel: ['keyuyu', 'Hiyori', 'Mao'].includes(input.petModel) ? input.petModel : base.petModel,
    petScreen: number(input.petScreen, base.petScreen, 1, 8),
    petHttpPort: number(input.petHttpPort, base.petHttpPort, 1024, 65535),
    petWsPort: number(input.petWsPort, base.petWsPort, 1024, 65535),
    petBridgePort: number(input.petBridgePort, base.petBridgePort, 1024, 65535),
    petMind: input.petMind === 'rules' ? 'rules' : 'harness',
  }
}

/**
 * 读取设置；文件不存在时返回默认值。
 * @param {ReturnType<typeof defaultSettings>} probe 需要先知道 dataDir 才能定位文件。
 * @returns {Promise<ReturnType<typeof defaultSettings>>}
 */
export async function loadSettings(probe) {
  const file = settingsFile()
  const raw = await readJson(file, undefined)
  return raw === undefined ? probe : normalizeSettings(raw)
}

/**
 * 保存设置。cookie 字段保留旧值：设置页的密码框留空表示「不修改」。
 * @param {ReturnType<typeof defaultSettings>} previous
 * @param {unknown} patch
 * @returns {Promise<ReturnType<typeof defaultSettings>>}
 */
export async function saveSettings(previous, patch) {
  const input = patch !== null && typeof patch === 'object' ? /** @type {Record<string, any>} */ (patch) : {}
  const bili = input.bili !== null && typeof input.bili === 'object' ? input.bili : {}
  const merged = normalizeSettings({
    ...previous,
    ...input,
    // 密钥与 Cookie 的密码框留空表示「不修改」，不能把已存的值抹掉。
    apiKey: text(input.apiKey, '') === '' ? previous.apiKey : input.apiKey,
    bili: {
      SESSDATA: text(bili.SESSDATA, '') === '' ? previous.bili.SESSDATA : bili.SESSDATA,
      bili_jct: text(bili.bili_jct, '') === '' ? previous.bili.bili_jct : bili.bili_jct,
      buvid3: text(bili.buvid3, '') === '' ? previous.bili.buvid3 : bili.buvid3,
    },
    limits: { ...previous.limits, ...(input.limits ?? {}) },
  })
  await writeJsonAtomic(settingsFile(), merged)
  return merged
}

/**
 * 对外视图：密钥与 Cookie 只报告是否已填，绝不回传明文。
 * @param {ReturnType<typeof defaultSettings>} settings
 */
export function publicSettings(settings) {
  return {
    ...settings,
    apiKey: '',
    apiKeyConfigured: settings.apiKey.length > 0,
    bili: {
      SESSDATA: '',
      bili_jct: '',
      buvid3: '',
      SESSDATAConfigured: settings.bili.SESSDATA.length > 0,
      bili_jctConfigured: settings.bili.bili_jct.length > 0,
      buvid3Configured: settings.bili.buvid3.length > 0,
    },
    dataDir: resolveDataDir(settings),
    zonePresets: ZONE_PRESETS,
  }
}

/**
 * 校验设置是否能真正跑起来，返回缺失项的人话说明。
 * @param {ReturnType<typeof defaultSettings>} settings
 * @param {{ for?: 'round' | 'watch', harness?: boolean }} [options] 用途；
 *   `harness` 表示宿主已登录的模型可用，此时不再要求接口地址与密钥
 */
export function missingRequirements(settings, options = {}) {
  const missing = []
  // 有登录模型就不需要接口密钥：只有明确选了 http 模式才查这两项。
  const usesHarness = options.harness === true && settings.summarySource !== 'http'
  if (!usesHarness) {
    if (settings.apiBase.trim() === '') missing.push('接口地址（apiBase）')
    if (settings.apiKey.trim() === '') missing.push('接口密钥（apiKey）')
  }
  if (settings.bili.SESSDATA.trim() === '') missing.push('B 站 SESSDATA')
  // 只看指定 BV 时不需要订阅：没有分区也能看单个视频。
  if (options.for !== 'watch' && settings.zones.length === 0 && settings.ups.length === 0) {
    missing.push('至少一个分区或一个 UP 主')
  }
  return missing
}
