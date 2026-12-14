/**
 * 刻鱼鱼与「一个 OpenAI 兼容接口」的全部对话：总结、语音识别、语音合成。
 *
 * 用户只需在设置页填一个地址与密钥；ASR / TTS 可以另填地址，留空即复用
 * 同一个网关（不少中转服务同时提供 /chat/completions、/audio/transcriptions
 * 与 /audio/speech）。
 * @module @keyuyu/dsh-keyuyu/host/ai
 */

import { readFile } from 'node:fs/promises'
import { synthesizeGptsovits } from './tts-gptsovits.js'
import { synthesizeIndextts } from './tts-indextts.js'

/** 接口调用失败的统一错误，带可读的中文说明。 */
export class AiError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, body?: string }} [details]
   */
  constructor(message, details = {}) {
    super(message)
    this.name = 'AiError'
    this.status = details.status
    this.body = details.body
  }
}

/** 去掉末尾斜杠，拼出完整端点。 */
function endpoint(base, path) {
  return `${String(base).replace(/\/+$/, '')}${path}`
}

/** 从响应里取出可读错误正文。 */
async function errorBody(response) {
  try {
    return (await response.text()).slice(0, 800)
  } catch {
    return ''
  }
}

/** 默认请求超时。 */
const DEFAULT_TIMEOUT_MS = 180_000

/**
 * 带超时的 fetch；调用方可以通过 signal 追加取消。
 * @param {string} url
 * @param {RequestInit} init
 * @param {number} timeoutMs
 */
async function request(url, init, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('请求超时')), timeoutMs)
  const signal = init.signal === undefined || init.signal === null
    ? controller.signal
    : AbortSignal.any([controller.signal, init.signal])
  try {
    return await fetch(url, { ...init, signal })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new AiError(`无法连接接口：${reason}（检查设置页的接口地址与网络）`)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 一次总结请求的目标与凭据。
 *
 * 这里不做「必填」校验：语音合成和语音识别各有自己的地址，走登录模型时连
 * 接口地址都没有。缺什么由各自的使用方（`complete` / `transcribe` / `speak`）报。
 * @param {ReturnType<import('./settings.js').defaultSettings>} settings
 * @returns {{
 *   base: string, key: string, model: string, asrBase: string, asrModel: string,
 *   asrLanguage: string, ttsBase: string, ttsProvider: string, ttsRefAudio: string,
 *   ttsEmoMode: string, ttsEmoVector: string, ttsPath: string, ttsModel: string,
 *   ttsVoice: string, ttsSpeed: number,
 * }}
 */
export function aiConfig(settings) {
  return {
    base: settings.apiBase.trim(),
    key: settings.apiKey.trim(),
    model: settings.chatModel.trim(),
    asrBase: (settings.asrBase.trim() || settings.apiBase.trim()),
    asrModel: settings.asrModel.trim(),
    asrLanguage: settings.asrLanguage.trim(),
    ttsBase: (settings.ttsBase.trim() || settings.apiBase.trim()),
    ttsProvider: settings.ttsProvider,
    ttsRefAudio: settings.ttsRefAudio,
    ttsPromptText: settings.ttsPromptText,
    ttsLang: settings.ttsLang,
    ttsApiVersion: settings.ttsApiVersion,
    ttsBatchSize: settings.ttsBatchSize,
    ttsSteps: settings.ttsSteps,
    ttsCfg: settings.ttsCfg,
    ttsSpeedFactor: settings.ttsSpeedFactor,
    ttsPause: settings.ttsPause,
    ttsEmoMode: settings.ttsEmoMode,
    ttsEmoVector: settings.ttsEmoVector,
    ttsPath: (settings.ttsPath ?? '/audio/speech').trim() || '/audio/speech',
    ttsModel: settings.ttsModel.trim(),
    ttsVoice: settings.ttsVoice.trim(),
    ttsSpeed: settings.ttsSpeed,
  }
}

/**
 * 一次纯文本补全。
 * @param {ReturnType<typeof aiConfig>} config
 * @param {{ system: string, user: string, maxTokens?: number, temperature?: number, signal?: AbortSignal }} input
 * @returns {Promise<string>}
 */
export async function complete(config, input) {
  if (config.base === '') throw new AiError('还没有填写接口地址：打开 设置 → 刻鱼鱼 填写后重试。')
  if (config.key === '') throw new AiError('还没有填写接口密钥：打开 设置 → 刻鱼鱼 填写后重试。')
  const response = await request(endpoint(config.base, '/chat/completions'), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.key}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: input.temperature ?? 0.4,
      max_tokens: input.maxTokens ?? 1600,
      stream: false,
      messages: [
        { role: 'system', content: input.system },
        { role: 'user', content: input.user },
      ],
    }),
    signal: input.signal,
  }, 240_000)
  if (!response.ok) {
    throw new AiError(`总结接口返回 ${response.status}`, { status: response.status, body: await errorBody(response) })
  }
  const payload = await response.json()
  const content = payload?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || content.trim() === '') {
    throw new AiError('总结接口没有返回内容', { body: JSON.stringify(payload).slice(0, 400) })
  }
  return content.trim()
}

/**
 * 语音识别：上传音频文件，返回纯文本。
 * @param {ReturnType<typeof aiConfig>} config
 * @param {{ filePath: string, fileName: string, signal?: AbortSignal }} input
 * @returns {Promise<string>}
 */
export async function transcribe(config, input) {
  if (config.asrBase === '') throw new AiError('语音识别接口地址是空的：设置里填「语音识别地址」或「接口地址」。')
  if (config.key === '') throw new AiError('语音识别接口没有密钥：设置里填「接口密钥」。')
  const bytes = await readFile(input.filePath)
  const form = new FormData()
  form.append('file', new Blob([bytes]), input.fileName)
  form.append('model', config.asrModel)
  form.append('response_format', 'json')
  if (config.asrLanguage !== '' && config.asrLanguage !== 'auto') form.append('language', config.asrLanguage)
  const url = endpoint(config.asrBase, '/audio/transcriptions')
  let response
  let lastBody = ''
  // 5xx 偶发（GPU 瞬时 OOM、服务刚重启）会毁掉整条流水线：重试一次，并把正文带进报错。
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    response = await request(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.key}` },
      body: form,
      signal: input.signal,
    }, 3_600_000)
    if (response.ok) break
    lastBody = await errorBody(response)
    if (response.status < 500 || attempt === 2) {
      throw new AiError(`语音识别接口返回 ${response.status}${lastBody ? `：${String(lastBody).slice(0, 200)}` : ''}`,
        { status: response.status, body: lastBody })
    }
    console.warn('[keyuyu] 语音识别返回', response.status, '，重试一次：', String(lastBody).slice(0, 200))
  }
  const payload = await response.json()
  const text = payload?.text ?? payload?.result ?? ''
  if (typeof text !== 'string' || text.trim() === '') throw new AiError('语音识别接口没有返回文字')
  return text.trim()
}

/**
 * 语音合成：把一段中文文本变成音频字节（openai 模式是 mp3，IndexTTS 模式是 wav）。
 * @param {ReturnType<typeof aiConfig>} config
 * @param {{ text: string, signal?: AbortSignal, log?: (message: string) => void }} input
 * @returns {Promise<Uint8Array>}
 */
export async function speak(config, input) {
  if (config.ttsProvider === 'gptsovits') {
    if (config.ttsRefAudio.trim() === '') throw new AiError('GPT-SoVITS 需要先填「音色参考音频」路径')
    if (config.ttsPromptText.trim() === '') throw new AiError('GPT-SoVITS 需要「参考音频文本」：那段参考音频里说的原话')
    return await synthesizeGptsovits({
      base: config.ttsBase,
      text: input.text,
      refAudioPath: config.ttsRefAudio,
      promptText: config.ttsPromptText,
      language: config.ttsLang,
      apiVersion: config.ttsApiVersion,
      batchSize: config.ttsBatchSize,
      sampleSteps: config.ttsSteps,
      cfgRate: config.ttsCfg,
      speedFactor: config.ttsSpeedFactor,
      pauseSeconds: config.ttsPause,
      signal: input.signal,
      log: input.log,
      chunkChars: input.chunkChars,
    })
  }
  if (config.ttsProvider === 'indextts') {
    if (config.ttsRefAudio.trim() === '') throw new AiError('IndexTTS 需要先填「音色参考音频」路径')
    const bytes = await synthesizeIndextts({
      base: config.ttsBase,
      text: input.text,
      refAudioPath: config.ttsRefAudio,
      emoMode: config.ttsEmoMode,
      emoVector: String(config.ttsEmoVector)
        .split(',')
        .map(part => Number(part.trim()))
        .filter(value => Number.isFinite(value)),
      signal: input.signal,
      log: input.log,
    })
    return { bytes, segments: [] }
  }
  const response = await request(endpoint(config.ttsBase, config.ttsPath), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.key}`,
    },
    body: JSON.stringify({
      model: config.ttsModel,
      voice: config.ttsVoice,
      input: input.text,
      speed: config.ttsSpeed,
      response_format: 'mp3',
    }),
    signal: input.signal,
  }, 300_000)
  if (!response.ok) {
    throw new AiError(`语音合成接口返回 ${response.status}`, { status: response.status, body: await errorBody(response) })
  }
  const buffer = new Uint8Array(await response.arrayBuffer())
  if (buffer.byteLength < 128) throw new AiError('语音合成接口返回了空音频')
  return { bytes: buffer, segments: [] }
}

/**
 * 探测接口是否可用：一次极短的对话请求。
 * @param {ReturnType<typeof aiConfig>} config
 * @returns {Promise<{ ok: boolean, message: string }>}
 */
export async function probe(config) {
  const content = await complete(config, {
    system: '只回答一个词。',
    user: '回答「在」。',
    maxTokens: 8,
    temperature: 0,
  })
  return { ok: true, message: `接口可用，模型 ${config.model} 回复：${content.slice(0, 40)}` }
}
