/**
 * IndexTTS2 的本地合成：`POST /api/v1/tts`（multipart）→ SSE 进度 → 取回 wav。
 *
 * 与 OpenAI 风格接口的区别（这也是为什么单独一个模块）：
 * 1. 音色不是「音色名」，而是**参考音频文件**（3~10 秒 wav），每次请求用 multipart 上传；
 * 2. 响应是 SSE 事件流，最后一条 `{"type":"done","wav":"/api/v1/audio/xxx.wav"}`；
 * 3. 音频要再发一次 GET 才拿得到。
 *
 * 情绪用 8 维向量：`[喜, 怒, 哀, 惧, 厌恶, 低落, 惊喜, 平静]`，0~1。
 * @module @keyuyu/dsh-keyuyu/host/tts-indextts
 */

import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'

/** IndexTTS 的接口前缀。 */
const API_PREFIX = '/api/v1'

/** 默认情绪向量：平静 0.8（刻晴说话就是这个调子）。 */
export const CALM_VECTOR = [0, 0, 0, 0, 0, 0, 0, 0.8]

/**
 * 发一次合成请求并等它跑完。
 * @param {{
 *   base: string,
 *   text: string,
 *   refAudioPath: string,
 *   emoMode?: '0' | '2',
 *   emoVector?: number[],
 *   timeoutMs?: number,
 *   signal?: AbortSignal,
 *   fetchImpl?: typeof fetch,
 *   log?: (message: string) => void,
 * }} options 连接参数与文本
 * @returns {Promise<Uint8Array>} wav 字节
 * @throws 当服务连不上、生成失败、超时或没有音频时
 */
export async function synthesizeIndextts(options) {
  const base = String(options.base ?? '').trim().replace(/\/+$/u, '')
  if (base === '') throw new Error('没有填 IndexTTS 地址（例如 http://127.0.0.1:7860）')
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const log = options.log ?? (() => {})
  const text = String(options.text ?? '').trim()
  if (text === '') throw new Error('要合成的文本是空的')

  const audio = await readFile(options.refAudioPath)
  if (audio.length === 0) throw new Error(`参考音频是空的：${options.refAudioPath}`)

  const form = new FormData()
  form.append('text', text)
  form.append('spk_audio', new Blob([audio]), basename(options.refAudioPath))
  const emoMode = options.emoMode === '2' ? '2' : '0'
  form.append('emo_mode', emoMode)
  if (emoMode === '2') {
    const vector = Array.isArray(options.emoVector) && options.emoVector.length === 8
      ? options.emoVector
      : CALM_VECTOR
    vector.forEach((value, index) => form.append(`vec${index + 1}`, String(value)))
  }

  const timeoutMs = options.timeoutMs ?? 900_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const abort = () => controller.abort()
  options.signal?.addEventListener('abort', abort, { once: true })
  try {
    const response = await fetchImpl(`${base}${API_PREFIX}/tts`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`IndexTTS 返回 ${response.status}：${detail.slice(0, 200)}`)
    }
    const wavUrl = await readEventStream(response, log)
    const wavResponse = await fetchImpl(`${base}${wavUrl.startsWith('/') ? '' : '/'}${wavUrl}`, {
      signal: controller.signal,
    })
    if (!wavResponse.ok) throw new Error(`取音频失败：HTTP ${wavResponse.status}`)
    const bytes = new Uint8Array(await wavResponse.arrayBuffer())
    if (bytes.byteLength < 128) throw new Error('IndexTTS 返回了空音频')
    return bytes
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`IndexTTS 超过 ${Math.round(timeoutMs / 1000)} 秒没生成完（地址 ${base}）`)
    }
    throw error
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
  }
}

/**
 * 读 SSE 事件流，等到 `done` 事件并取出音频地址。
 * @param {Response} response 已经确认 ok 的响应
 * @param {(message: string) => void} log 进度日志
 * @returns {Promise<string>} 音频相对地址
 */
async function readEventStream(response, log) {
  if (response.body === null || typeof response.body.getReader !== 'function') {
    throw new Error('IndexTTS 没有返回事件流（版本太旧？）')
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let wavUrl
  while (wavUrl === undefined) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const raw of lines) {
      const line = raw.trim()
      if (!line.startsWith('data:')) continue
      let payload
      try {
        payload = JSON.parse(line.slice(5).trim())
      } catch {
        continue
      }
      if (payload === null || typeof payload !== 'object') continue
      if (payload.type === 'done' && typeof payload.wav === 'string') wavUrl = payload.wav
      else if (payload.type === 'error') {
        throw new Error(`IndexTTS 生成失败：${String(payload.detail ?? '未知原因')}`)
      } else if (payload.type === 'progress' && typeof payload.desc === 'string' && payload.desc !== '') {
        log(payload.desc)
      }
    }
  }
  try { await reader.cancel() } catch { /* 已经结束 */ }
  if (wavUrl === undefined) throw new Error('IndexTTS 的流结束了，但没有 done 事件')
  return wavUrl
}
