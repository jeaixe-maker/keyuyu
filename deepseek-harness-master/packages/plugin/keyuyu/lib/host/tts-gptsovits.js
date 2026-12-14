/**
 * GPT-SoVITS 的本地合成：`POST /`（JSON）→ 直接回 wav 字节。
 *
 * 与 IndexTTS2 的区别：
 * 1. 音色不是每次上传音频，而是**服务启动时加载好的权重**；参考音频只用来定音色，
 *    每次请求带上「参考音频路径 + 它对应的文字」；
 * 2. 回包是整段 wav，不是 SSE，也没有二次下载；
 * 3. 我们这台 T10 上 RTF≈0.9（比实时略快），IndexTTS2 是 2.7。
 *
 * **为什么要自己切块**：v1 的文本前端按行处理，空行、日文假名、`@`、`“` 这类字符
 * 会让 BERT 特征拿到空列表直接 500；而且一整段 1000+ 字也容易触到生成上限。
 * 这里先清洗字符、再按句子切成 ~100 字的小块，逐块合成后拼成一个 wav。
 *
 * 协议对照 `E:\SBGA\GPT-SoVITS-beta0217\api.py`：
 * `POST http://127.0.0.1:9880/`
 * `{refer_wav_path, prompt_text, prompt_language, text, text_language}` → `audio/wav`
 * @module @keyuyu/dsh-keyuyu/host/tts-gptsovits
 */

/** 默认超时：一句话通常几秒，长文本给到 10 分钟。 */
const DEFAULT_TIMEOUT_MS = 600_000

/** 单块最多多少字：再长容易触到 GPT 的生成上限，也会让单次失败代价变大。 */
const CHUNK_CHARS = 100

/**
 * 只保留能安全念出来的字符。
 *
 * 保留：汉字、英文数字、常用中英文标点、空白。
 * 丢掉：日文假名、emoji、`@`、`_`、`*`、`\` 之类的符号——它们在 GPT-SoVITS v1
 * 的中文前端里会产生空 phone，进而让整段合成报 500。
 * @param {string} text
 */
export function sanitizeForTts(text) {
  return String(text)
    .replace(/\r/g, '')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9，。！？、；：,.!?;:（）()《》「」『』…—\-~～%\s]/gu, '')
    .replace(/[ \t]+/gu, ' ')
    .replace(/\s*\n\s*/gu, '\n')
    .replace(/([，。！？、；：,.!?;:])\1+/gu, '$1')
    .trim()
}

/**
 * 按句子切块，再按字数合并成不超过 `limit` 字的小块。
 * @param {string} text 已清洗的文本
 * @param {number} [limit]
 * @returns {string[]}
 */
export function splitForTts(text, limit = CHUNK_CHARS) {
  const flat = String(text).replace(/\n+/gu, '。')
  const sentences = flat.split(/(?<=[。！？；!?;])/u).map(part => part.trim()).filter(Boolean)
  const chunks = []
  let current = ''
  const push = () => {
    if (current.trim() !== '') chunks.push(current.trim())
    current = ''
  }
  for (const sentence of sentences) {
    if (sentence.length > limit) {
      // 单句太长就按逗号断，再按字数硬切。
      push()
      for (const piece of sentence.split(/(?<=[，,])/u)) {
        if (piece.length <= limit) {
          if (current.length + piece.length > limit) push()
          current += piece
        } else {
          push()
          for (let index = 0; index < piece.length; index += limit) chunks.push(piece.slice(index, index + limit))
        }
      }
      push()
      continue
    }
    if (current.length + sentence.length > limit) push()
    current += sentence
  }
  push()
  return chunks
}

/**
 * 从一个 wav 里取出 fmt 块与 data 数据，用于拼接。
 * @param {Uint8Array} bytes
 */
function parseWav(bytes) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('GPT-SoVITS 返回的不是 wav')
  }
  let offset = 12
  let fmt
  let data
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    const start = offset + 8
    if (id === 'fmt ') fmt = buffer.subarray(offset, start + size)
    if (id === 'data') data = buffer.subarray(start, Math.min(start + size, buffer.length))
    offset = start + size + (size % 2)
  }
  if (fmt === undefined || data === undefined) throw new Error('GPT-SoVITS 返回的 wav 缺少 fmt/data 块')
  return { fmt, data }
}

/**
 * 把多段 wav 拼成一个（同采样率、同声道、同位深）。
 *
 * 块与块的接缝处做 5 毫秒淡入淡出：GPT-SoVITS 是按句生成的，句尾/句首不一定落在
 * 零电平上，直接首尾相接会有「咔」的一声。淡入淡出听不出来，但能把这声去掉。
 * @param {Uint8Array[]} parts
 * @returns {Uint8Array}
 */
/** 从一段 WAV 里算时长（秒）：用 fmt 里的采样率/声道/位深推字节率。 */
export function wavDurationSeconds(part) {
  try {
    const { fmt, data } = parseWav(part)
    const channels = fmt.readUInt16LE(10)
    const rate = fmt.readUInt32LE(12)
    const bits = fmt.readUInt16LE(22)
    const bytesPerSec = rate * channels * (bits / 8)
    return bytesPerSec > 0 ? data.length / bytesPerSec : 0
  } catch {
    return 0
  }
}

export function concatWav(parts) {
  if (parts.length === 0) throw new Error('没有可拼接的音频')
  const parsed = parts.map(parseWav)
  if (parts.length === 1) return parts[0]
  const fmt = parsed[0].fmt
  const pcm = Buffer.concat(parsed.map(part => Buffer.from(part.data)))
  const channels = fmt.readUInt16LE(10)
  const rate = fmt.readUInt32LE(12)
  const bits = fmt.readUInt16LE(22)
  if (channels === 1 && bits === 16 && rate > 0) {
    let offset = 0
    for (const [index, part] of parsed.entries()) {
      const samples = part.data.length / 2
      // 太短的块不给整段淡没了，最多淡 1/4。
      const fade = Math.max(1, Math.min(Math.round(rate * 0.005), Math.floor(samples / 4)))
      if (index > 0) fadePcm(pcm, offset, fade, 'in')
      if (index < parsed.length - 1) fadePcm(pcm, offset + part.data.length - fade * 2, fade, 'out')
      offset += part.data.length
    }
  }
  const out = Buffer.alloc(12 + fmt.length + 8 + pcm.length)
  out.write('RIFF', 0, 'ascii')
  out.writeUInt32LE(out.length - 8, 4)
  out.write('WAVE', 8, 'ascii')
  fmt.copy(out, 12)
  let cursor = 12 + fmt.length
  out.write('data', cursor, 'ascii')
  out.writeUInt32LE(pcm.length, cursor + 4)
  cursor += 8
  pcm.copy(out, cursor)
  return new Uint8Array(out.buffer, out.byteOffset, out.length)
}

/** 在 16-bit PCM 上给 [offset, offset+samples*2) 做线性淡入/淡出。 */
function fadePcm(pcm, offset, samples, direction) {
  for (let index = 0; index < samples; index += 1) {
    const position = offset + index * 2
    if (position + 1 >= pcm.length) break
    const factor = direction === 'in' ? (index + 1) / samples : (samples - index) / samples
    pcm.writeInt16LE(Math.round(pcm.readInt16LE(position) * factor), position)
  }
}

/**
 * 把「一个地址」或「逗号分隔的多个地址」拆成去重后的列表。
 *
 * 两个实例并行时，切出来的块会轮流分给它们，每个实例内部仍然一条一条来，
 * 这样既不会让同一张卡上互相抢，也能把长文本的墙钟时间压到一半左右。
 * @param {string | string[]} input
 * @returns {string[]}
 */
export function normalizeBases(input) {
  const list = (Array.isArray(input) ? input : [input])
    .flatMap(item => String(item ?? '').split(/[\s,;]+/u))
    .map(item => item.trim().replace(/\/+$/u, ''))
    .filter(item => item !== '')
  return [...new Set(list)]
}

/**
 * 合成一段文字，返回 wav 字节。
 * @param {{
 *   base?: string,
 *   bases?: string[],
 *   text: string,
 *   refAudioPath: string,
 *   promptText: string,
 *   language?: string,
 *   timeoutMs?: number,
 *   fetchImpl?: typeof fetch,
 *   log?: (message: string) => void,
 *   signal?: AbortSignal,
 *   chunkChars?: number,
 *   apiVersion?: 'v1' | 'v2',
 *   batchSize?: number,
 *   sampleSteps?: number,
 *   cfgRate?: number,
 *   splitMethod?: string,
 * }} options 连接与音色参数；`base` 可以是逗号分隔的多个地址
 * @returns {Promise<Uint8Array>} wav 字节
 */
export async function synthesizeGptsovits(options) {
  const bases = normalizeBases(options.bases ?? options.base)
  if (bases.length === 0) throw new Error('没有填 GPT-SoVITS 地址（例如 http://127.0.0.1:9880）')
  const text = String(options.text ?? '').trim()
  if (text === '') throw new Error('要合成的文本是空的')
  const refAudioPath = String(options.refAudioPath ?? '').trim()
  if (refAudioPath === '') throw new Error('GPT-SoVITS 需要「音色参考音频」路径')
  const promptText = String(options.promptText ?? '').trim()
  if (promptText === '') throw new Error('GPT-SoVITS 需要「参考音频文本」（那段音频里说的原话）')
  const language = ['zh', 'en', 'ja', 'auto'].includes(options.language ?? '') ? options.language : 'zh'
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const log = options.log ?? (() => {})
  const apiVersion = options.apiVersion === 'v2' ? 'v2' : 'v1'

  const cleaned = sanitizeForTts(text)
  // v2 的 api_v2 自己会按标点切句并批量推理，所以每块可以大一些（400 字约 1~2 分钟音频），
  // 但也不能太大：非流式请求要等整段算完才回 HTTP 头，超过 undici 的 300 秒会报 headers timeout。
  // 逐句高亮要求"块 ≈ 句子"，所以调用方可以传更小的 chunkChars。
  const chunkLimit = options.chunkChars ?? (apiVersion === 'v2' ? 400 : CHUNK_CHARS)
  // 小切块时可能切出"只有标点"的碎块（例如单独一个「。」），
  // 服务端会回 400「请输入有效文本」。把这种块并回前一块，既保住显示标点，也不影响朗读。
  const rawChunks = splitForTts(cleaned, chunkLimit)
  const chunks = []
  for (const piece of rawChunks) {
    if (/[\p{L}\p{N}]/u.test(piece)) chunks.push(piece)
    else if (chunks.length > 0) chunks[chunks.length - 1] += piece
  }
  if (chunks.length === 0) throw new Error('清洗之后没有可念的文字了')

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const abort = () => controller.abort()
  options.signal?.addEventListener('abort', abort, { once: true })
  try {
    log(apiVersion === 'v2'
      ? `GPT-SoVITS v2 合成 ${text.length} 字，切 ${chunks.length} 块，批量 ${options.batchSize ?? 8}，${bases.length} 个实例`
      : `GPT-SoVITS 合成 ${text.length} 字，切 ${chunks.length} 块，${bases.length} 个实例并行`)
    /** @type {Uint8Array[]} */
    const parts = new Array(chunks.length)
    /**
     * 每个实例一个「取任务」循环：一次只发一个请求，做完再取下一个。
     * 以前是把所有 Promise 一次性并发出去、用队列串行化——块一多（按句切块能到 50+），
     * 排在队尾的请求要等几百秒才拿到响应头，会撞上 undici 的 300 秒 headersTimeout。
     */
    const synthesizeOne = async (index) => {
      const base = bases[index % bases.length]
      const chunk = chunks[index]
      const url = apiVersion === 'v2' ? `${base}/tts` : `${base}/`
      const body = apiVersion === 'v2'
        ? {
            text: chunk,
            text_lang: language,
            ref_audio_path: refAudioPath,
            prompt_lang: language === 'auto' ? 'zh' : language,
            prompt_text: promptText,
            text_split_method: options.splitMethod ?? 'cut5',
            batch_size: Math.min(32, Math.max(1, Number(options.batchSize ?? 8))),
            media_type: 'wav',
            streaming_mode: false,
            parallel_infer: true,
            use_cuda_graph: true,
            sample_steps: options.sampleSteps ?? 32,
            cfg_rate: options.cfgRate ?? 1.3,
            speed_factor: options.speedFactor ?? 1,
            fragment_interval: options.pauseSeconds ?? 0.3,
          }
        : {
            refer_wav_path: refAudioPath,
            prompt_text: promptText,
            prompt_language: language === 'auto' ? 'zh' : language,
            text: chunk,
            text_language: language,
          }
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      if (!response.ok) {
        const detail = await response.text().catch(() => '')
        throw new Error(`GPT-SoVITS 返回 ${response.status}（第 ${index + 1}/${chunks.length} 块，${base}）：${detail.slice(0, 200)}`)
      }
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'RIFF') {
        throw new Error(`GPT-SoVITS 第 ${index + 1} 块返回的不是 wav（${base}）`)
      }
      if (bytes.byteLength < 128) throw new Error(`GPT-SoVITS 第 ${index + 1} 块返回了空音频（${base}）`)
      parts[index] = bytes
    }

    // N 个实例 = N 条串行流水线，各自循环取下一个还没做的块。
    let next = 0
    const workers = bases.map(async () => {
      while (true) {
        const index = next
        next += 1
        if (index >= chunks.length) return
        await synthesizeOne(index)
      }
    })
    await Promise.all(workers)

    // 按原顺序拼接：并发的是请求，不是语序。
    // 同时算出每块的起止时间，供界面做"念到哪句染哪句"。
    const durations = parts.map(wavDurationSeconds)
    const segments = []
    let cursor = 0
    for (const [index, chunk] of chunks.entries()) {
      const duration = durations[index] ?? 0
      segments.push({
        text: chunk,
        start: Math.round(cursor * 1000) / 1000,
        end: Math.round((cursor + duration) * 1000) / 1000,
      })
      cursor += duration
    }
    return { bytes: concatWav(parts), segments }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`GPT-SoVITS 超过 ${Math.round(timeoutMs / 1000)} 秒没生成完（${bases.join('、')}）`)
    }
    throw error
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
  }
}
