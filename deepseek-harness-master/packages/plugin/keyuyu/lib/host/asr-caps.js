/**
 * CapsWriter-Offline 的本地识别：把音频喂给它的 WebSocket 服务，拿回整段文字。
 *
 * 协议（对照 `D:\V1.0\CapsWriter-Offline` 的客户端实现）：
 * 1. 连 `ws://<addr>`，子协议 `binary`；
 * 2. 每 60 秒音频发一条 JSON：`{task_id, seg_duration, seg_overlap, is_final, time_start,
 *    time_frame, source:'file', data: base64(float32 单声道 16k PCM)}`；
 * 3. 服务端按 `seg_duration` 切片识别，逐条回 JSON，最后一条 `is_final: true` 带整段 `text`。
 *
 * **流式**：ffmpeg 每解码出 60 秒 PCM 就发一段，不把整段音频攒在内存里。
 * 90 分钟的视频原来要占 350 MB PCM + 460 MB base64，现在峰值不到 10 MB；
 * 而且服务端在 ffmpeg 还在解码时就开始识别，省掉开头那一段等待。
 *
 * 选它而不是 whisper 的理由：Paraformer 中文模型 + 独立标点模型，中文识别率更高、速度快一个量级。
 * @module @keyuyu/dsh-keyuyu/host/asr-caps
 */

import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'

/** 16k 单声道 float32：每秒 64000 字节。 */
const BYTES_PER_SECOND = 16_000 * 4

/** 单条消息最多带 60 秒音频（与官方客户端一致）。 */
const CHUNK_SECONDS = 60

/** 服务端切片长度（秒）与重叠。 */
const SEG_DURATION = 25
const SEG_OVERLAP = 2

/** 本地 WebSocket 的发送缓冲上限：超过就等它排空，避免把整段音频堆进内存。 */
const MAX_QUEUED_BYTES = 8 * 1024 * 1024

/** 最多领先服务端识别进度多少秒：服务端按 25 秒一段推进，领先太多只是在占内存。 */
const MAX_AHEAD_SECONDS = 600

/** 等缓冲排空时的轮询间隔。 */
const DRAIN_POLL_MS = 20

/**
 * 把 PCM 切成服务端要的 JSON 消息。
 * @param {Buffer} pcm 16k / 单声道 / float32 小端 PCM
 * @param {{ taskId?: string, startedAt?: number }} [options] 任务标识与起始时间
 * @returns {Array<Record<string, unknown>>} 按顺序发送的消息
 */
export function buildMessages(pcm, options = {}) {
  const taskId = options.taskId ?? randomUUID()
  const timeStart = options.startedAt ?? Date.now() / 1000
  const chunkBytes = CHUNK_SECONDS * BYTES_PER_SECOND
  const messages = []
  for (let offset = 0; offset < pcm.length; offset += chunkBytes) {
    const end = Math.min(offset + chunkBytes, pcm.length)
    messages.push(frameMessage({
      taskId,
      startedAt: timeStart,
      bytes: pcm.subarray(offset, end),
      isFinal: end >= pcm.length,
    }))
  }
  // 空音频也得发一条结束消息，服务端才会回结果。
  if (messages.length === 0) {
    messages.push(frameMessage({ taskId, startedAt: timeStart, bytes: Buffer.alloc(0), isFinal: true }))
  }
  return messages
}

/** 拼一条协议消息。 */
function frameMessage({ taskId, startedAt, bytes, isFinal }) {
  return {
    task_id: taskId,
    seg_duration: SEG_DURATION,
    seg_overlap: SEG_OVERLAP,
    is_final: isFinal,
    time_start: startedAt,
    time_frame: Date.now() / 1000,
    source: 'file',
    data: bytes.toString('base64'),
  }
}

/**
 * 打开一条到 CapsWriter 的会话：先连上，再按需发音频，最后等 `is_final`。
 *
 * 连接还没建立时发出去的消息会排队，open 之后按顺序补发。
 * @param {{
 *   address?: string,
 *   timeoutMs?: number,
 *   log?: (message: string) => void,
 *   WebSocketImpl?: typeof WebSocket,
 * }} [options]
 * @returns {{
 *   result: Promise<string>,
 *   send: (bytes: Buffer, isFinal: boolean) => Promise<void>,
 *   cancel: (error: Error) => void,
 *   seconds: () => number,
 * }}
 */
export function createCapsSession(options = {}) {
  const address = String(options.address ?? '127.0.0.1:6016').trim() || '127.0.0.1:6016'
  const url = address.startsWith('ws') ? address : `ws://${address}`
  const Sock = options.WebSocketImpl ?? globalThis.WebSocket
  if (typeof Sock !== 'function') throw new Error('当前 Node 不支持 WebSocket')
  const log = options.log ?? (() => {})
  const taskId = randomUUID()
  const startedAt = Date.now() / 1000
  const idleTimeoutMs = options.timeoutMs ?? 180_000

  /** @type {WebSocket} */
  const socket = new Sock(url, ['binary'])
  let opened = false
  let settled = false
  let sentBytes = 0
  let sentFrames = 0
  /** 服务端最近一次报的「已识别秒数」；没报过就一直不启用领先限流。 */
  let serverSeconds = 0
  let sawProgress = false
  /** @type {string[]} */
  const queued = []

  /** @type {(text: string) => void} */
  let resolveResult = () => {}
  /** @type {(error: Error) => void} */
  let rejectResult = () => {}
  const result = new Promise((resolve, reject) => {
    resolveResult = resolve
    rejectResult = reject
  })
  // 失败时 result 会拒绝；调用方已经在 await 它，但也可能有「先取消再抛错」的路径，
  // 先挂一个空 catch，别让拒绝变成 unhandled。
  result.catch(() => {})

  /** 空转计时器：每收到一条服务端消息就重置，真正卡住才报错。 */
  let timer = setTimeout(onIdle, idleTimeoutMs)
  function armIdle() {
    clearTimeout(timer)
    timer = setTimeout(onIdle, idleTimeoutMs)
  }
  function onIdle() {
    finish(new Error(`CapsWriter 服务 ${Math.round(idleTimeoutMs / 1000)} 秒没有回结果（地址 ${address}）`))
  }

  /** 收尾：只结算一次。 */
  function finish(error, text) {
    if (settled) return
    settled = true
    clearTimeout(timer)
    try { socket.close() } catch { /* 已经关了 */ }
    if (error === undefined) resolveResult(String(text ?? ''))
    else rejectResult(error)
  }

  socket.addEventListener('open', () => {
    opened = true
    log(`已连上 CapsWriter（${address}）`)
    for (const data of queued.splice(0)) {
      try {
        socket.send(data)
      } catch (error) {
        finish(new Error(`发送音频失败：${error instanceof Error ? error.message : String(error)}`))
        return
      }
    }
  })

  socket.addEventListener('message', event => {
    armIdle()
    let payload
    try {
      payload = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data))
    } catch {
      return
    }
    if (payload === null || typeof payload !== 'object') return
    if (payload.is_final !== true) {
      if (typeof payload.duration === 'number') {
        serverSeconds = payload.duration
        sawProgress = true
        log(`识别进度 ${payload.duration.toFixed(1)} 秒`)
      }
      return
    }
    finish(undefined, typeof payload.text === 'string' ? payload.text.trim() : '')
  })

  socket.addEventListener('error', () => {
    finish(new Error(`连不上 CapsWriter（${address}）：双击「${HIDDEN_LAUNCHER}」启动 start_server.exe 后重试`))
  })

  socket.addEventListener('close', () => {
    finish(new Error(`CapsWriter 连接被关闭（${address}），没有拿到结果`))
  })

  /**
   * 发一段 PCM。缓冲排队太多时先等一等（本地 WS 收得比 ffmpeg 解码慢）。
   * @param {Buffer} bytes
   * @param {boolean} isFinal
   */
  async function send(bytes, isFinal) {
    if (settled) throw new Error('CapsWriter 会话已经结束')
    const message = frameMessage({ taskId, startedAt, bytes, isFinal })
    const data = JSON.stringify(message)
    sentBytes += bytes.length
    sentFrames += 1
    if (opened) socket.send(data)
    else queued.push(data)
    while (!settled && typeof socket.bufferedAmount === 'number' && socket.bufferedAmount > MAX_QUEUED_BYTES) {
      await new Promise(resolve => { setTimeout(resolve, DRAIN_POLL_MS) })
    }
    // 再按识别进度限一次：领先服务端 10 分钟以上就等它追上来。
    // 服务端没报过进度时不启用（不认识的实现不能被这条卡死）。
    while (!settled && sawProgress && (sentBytes / BYTES_PER_SECOND) - serverSeconds > MAX_AHEAD_SECONDS) {
      await new Promise(resolve => { setTimeout(resolve, DRAIN_POLL_MS) })
    }
    if (settled) throw new Error('CapsWriter 会话在发送途中结束')
  }

  /** 主动失败：让 result 立刻拒绝，并关掉连接。 */
  function cancel(error) {
    finish(error instanceof Error ? error : new Error(String(error)))
  }

  return { result, send, cancel, seconds: () => sentBytes / BYTES_PER_SECOND, frames: () => sentFrames }
}

/**
 * 用 ffmpeg 把任意音轨转成 16k 单声道 float32 PCM（一次性拿到全部字节）。
 * @param {string} ffmpeg ffmpeg 可执行文件
 * @param {string} audioPath 输入音轨
 * @param {{ maxSeconds?: number, log?: (message: string) => void }} [options]
 * @returns {Promise<Buffer>} PCM 字节
 */
export async function extractPcm(ffmpeg, audioPath, options = {}) {
  const chunks = []
  for await (const chunk of readPcmChunks(ffmpeg, audioPath, options)) chunks.push(chunk)
  return Buffer.concat(chunks)
}

/**
 * 流式解码：边转码边吐出 PCM 块（每块约几十 KB）。
 * @param {string} ffmpeg
 * @param {string} audioPath
 * @param {{ maxSeconds?: number, log?: (message: string) => void }} [options]
 * @returns {AsyncGenerator<Buffer, void, void>}
 */
export async function* readPcmChunks(ffmpeg, audioPath, options = {}) {
  const maxSeconds = Number(options.maxSeconds ?? 0)
  const args = ['-i', audioPath, '-f', 'f32le', '-ac', '1', '-ar', '16000', '-nostdin']
  if (maxSeconds > 0) args.push('-t', String(maxSeconds))
  args.push('-')

  const child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', chunk => {
    // ffmpeg 的进度都走 stderr，出问题时报最后几行就够。
    stderr = `${stderr}${chunk}`.slice(-4000)
  })
  const closed = new Promise((resolve, reject) => {
    child.on('error', error => reject(new Error(`调用 ffmpeg 失败：${error.message}`)))
    child.on('close', code => {
      if (code === 0) resolve(undefined)
      else reject(new Error(`ffmpeg 退出码 ${code}：${stderr.trim().split('\n').slice(-2).join(' ')}`))
    })
  })
  // 提前挂上 catch：调用方中途放弃时不要让这个 rejection 变成 unhandled。
  closed.catch(() => {})
  try {
    for await (const chunk of child.stdout) yield chunk
    await closed
  } finally {
    if (child.exitCode === null && !child.killed) child.kill()
  }
}

/**
 * 把 PCM 交给 CapsWriter 服务，等它回整段文字（整段一次性发送）。
 * @param {{
 *   address: string,
 *   pcm: Buffer,
 *   timeoutMs?: number,
 *   log?: (message: string) => void,
 *   WebSocketImpl?: typeof WebSocket,
 * }} options 连接参数与音频
 * @returns {Promise<string>} 识别出的整段文字
 */
export async function transcribePcm(options) {
  const seconds = options.pcm.length / BYTES_PER_SECOND
  const session = createCapsSession({
    address: options.address,
    log: options.log,
    WebSocketImpl: options.WebSocketImpl,
    timeoutMs: options.timeoutMs ?? Math.max(180_000, Math.round(seconds * 1000 * 1.2)),
  })
  try {
    if (options.pcm.length === 0) {
      // 空音频也得发一条结束消息，服务端才会回结果。
      await session.send(Buffer.alloc(0), true)
    } else {
      const chunkBytes = CHUNK_SECONDS * BYTES_PER_SECOND
      for (let offset = 0; offset < options.pcm.length; offset += chunkBytes) {
        const end = Math.min(offset + chunkBytes, options.pcm.length)
        await session.send(options.pcm.subarray(offset, end), end >= options.pcm.length)
      }
    }
    options.log?.(`音频 ${seconds.toFixed(1)} 秒，共 ${session.frames()} 段，等待识别`)
    return await session.result
  } catch (error) {
    session.cancel(error instanceof Error ? error : new Error(String(error)))
    throw error
  }
}

/**
 * 把一段 PCM 流边收边发给 CapsWriter，返回整段文字。
 *
 * 每装满 60 秒就发一帧；最后不足 60 秒的余量标 `is_final`。
 * @param {{
 *   address: string,
 *   chunks: AsyncIterable<Buffer>,
 *   totalSeconds?: number,
 *   timeoutMs?: number,
 *   log?: (message: string) => void,
 *   WebSocketImpl?: typeof WebSocket,
 * }} options 连接与音频流
 * @returns {Promise<string>} 识别出的整段文字
 */
export async function transcribeStream(options) {
  const total = Number(options.totalSeconds ?? 0)
  const session = createCapsSession({
    address: options.address,
    log: options.log,
    WebSocketImpl: options.WebSocketImpl,
    timeoutMs: options.timeoutMs ?? Math.max(180_000, Math.round((total > 0 ? total : 60) * 1000 * 1.2) + 60_000),
  })
  const chunkBytes = CHUNK_SECONDS * BYTES_PER_SECOND
  const log = options.log ?? (() => {})
  let buffer = Buffer.allocUnsafe(chunkBytes)
  let filled = 0
  let totalBytes = 0
  let loggedAt = 0
  try {
    for await (const chunk of options.chunks) {
      totalBytes += chunk.length
      let offset = 0
      while (offset < chunk.length) {
        const take = Math.min(chunkBytes - filled, chunk.length - offset)
        chunk.copy(buffer, filled, offset, offset + take)
        filled += take
        offset += take
        if (filled === chunkBytes) {
          await session.send(buffer, false)
          buffer = Buffer.allocUnsafe(chunkBytes)
          filled = 0
          const seconds = totalBytes / BYTES_PER_SECOND
          if (seconds - loggedAt >= 600) {
            loggedAt = seconds
            log(`已发送 ${Math.round(seconds)} 秒音频，继续识别`)
          }
        }
      }
    }
    if (totalBytes === 0) throw new Error('音轨转 PCM 出来是空的，可能下载不完整')
    await session.send(buffer.subarray(0, filled), true)
    return await session.result
  } catch (error) {
    session.cancel(error instanceof Error ? error : new Error(String(error)))
    throw error
  }
}

/**
 * 完整一步：ffmpeg 流式转 PCM → 边转边发给 CapsWriter → 返回文字。
 * @param {{
 *   address: string,
 *   ffmpeg: string,
 *   audioPath: string,
 *   maxSeconds?: number,
 *   durationSeconds?: number,
 *   log?: (message: string) => void,
 *   WebSocketImpl?: typeof WebSocket,
 * }} options 输入与连接参数
 * @returns {Promise<string>} 识别出的整段文字
 */
export async function transcribeCaps(options) {
  return await transcribeStream({
    address: options.address,
    chunks: readPcmChunks(options.ffmpeg, options.audioPath, { maxSeconds: options.maxSeconds }),
    totalSeconds: options.durationSeconds ?? options.maxSeconds,
    log: options.log,
    ...(options.WebSocketImpl === undefined ? {} : { WebSocketImpl: options.WebSocketImpl }),
  })
}

/**
 * 探测某个 `host:port` 有没有服务在听。
 * @param {string} address `127.0.0.1:6016`
 * @param {number} [timeoutMs] 连接超时
 * @returns {Promise<boolean>} 能连上就是 true
 */
export function isServing(address, timeoutMs = 800) {
  const [host, portText] = String(address).replace(/^wss?:\/\//, '').split(':')
  const port = Number(portText)
  if (host === undefined || !Number.isInteger(port) || port <= 0) return Promise.resolve(false)
  return new Promise(resolve => {
    const socket = connect({ host, port })
    const done = result => {
      socket.removeAllListeners()
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(timeoutMs, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

/**
 * 确保 CapsWriter 服务在跑；连不上时就按设置里的目录把它拉起来。
 *
 * 换机器时只要把整个 `CapsWriter-Offline` 目录拷过去，把路径填进「CapsWriter 目录」即可，
 * 不需要装 Python、也不需要额外配置。
 * @param {{
 *   address: string,
 *   dir?: string,
 *   autoStart?: boolean,
 *   log?: (message: string) => void,
 *   timeoutMs?: number,
 *   isServing?: (address: string) => Promise<boolean>,
 *   start?: (plan: { command: string, args: string[], cwd: string }) => void,
 *   writeLauncher?: (path: string) => Promise<void>,
 * }} options 地址、目录与注入点（测试用）
 * @returns {Promise<boolean>} true 表示服务可用
 * @throws 目录没配、程序不在、或等太久都没起来
 */
export async function ensureCapsServer(options) {
  const address = String(options.address ?? '127.0.0.1:6016').trim() || '127.0.0.1:6016'
  const probe = options.isServing ?? isServing
  const log = options.log ?? (() => {})
  if (await probe(address)) return true
  if (options.autoStart === false) return false

  const dir = typeof options.dir === 'string' ? options.dir.trim() : ''
  if (dir === '') {
    throw new Error(`CapsWriter 没在跑：双击「${HIDDEN_LAUNCHER}」（在工作区根目录），或在设置里填「CapsWriter 目录」后重试`)
  }
  const exe = join(dir, 'start_server.exe')
  if (!existsSync(exe)) {
    throw new Error(`CapsWriter 目录里没有 start_server.exe：${exe}`)
  }

  // 直接起 exe：Windows 上 PyInstaller 的控制台程序会带出黑框（无解，见文档）。
  // 所以自动启动默认是关的，用户用桌面的「启动刻鱼鱼识别」隐形启动器。
  const plan = { command: exe, args: [], cwd: dir }
  log(`CapsWriter 没在跑，正在启动：${exe}`)
  const start = options.start ?? (spawnPlan => {
    spawn(spawnPlan.command, spawnPlan.args, {
      cwd: spawnPlan.cwd, detached: true, stdio: 'ignore', windowsHide: true,
    }).unref()
  })
  start(plan)

  const deadline = Date.now() + (options.timeoutMs ?? 120_000)
  while (Date.now() < deadline) {
    await new Promise(resolve => { setTimeout(resolve, 1000) })
    if (await probe(address)) {
      log('CapsWriter 已就绪')
      return true
    }
  }
  throw new Error(`启动后 ${Math.round((options.timeoutMs ?? 120_000) / 1000)} 秒仍连不上 CapsWriter（${address}）`)
}

/**
 * 隐形启动器的固定名字。它放在工作区根目录（`D:\刻鱼鱼\启动刻鱼鱼识别.vbs`），
 * 双击即可后台拉起 CapsWriter，不弹黑框——这是官方推荐的启动方式。
 */
export const HIDDEN_LAUNCHER = '启动刻鱼鱼识别.vbs'

/**
 * 工作区根目录下的隐形启动器路径。
 * @param {string} dir CapsWriter 目录（`…\CapsWriter-Offline`）
 * @returns {string} 启动器路径（它的上一级目录里）
 */
export function launcherPathOf(dir) {
  return join(dir, '..', HIDDEN_LAUNCHER)
}

/** VBS 内容：绝对路径 + 窗口样式 0（不显示窗口）。 */
function launcherSource(exe) {
  return `' CapsWriter hidden launcher (window style 0 = no window)\r\n`
    + `Set sh = CreateObject("WScript.Shell")\r\n`
    + `sh.Run """${exe}""", 0, False\r\n`
}

/**
 * 在工作区根目录生成隐形启动器（换机器时用得上；已有的不动）。
 *
 * 必须写成 **UTF-16LE + BOM**：wscript 默认按 ANSI 读 .vbs，中文路径（刻鱼鱼）会被写成 `?`，
 * 运行时直接报「系统找不到指定的文件」。
 * @param {string} dir CapsWriter 目录
 * @returns {Promise<string>} 启动器路径
 */
export async function ensureLauncher(dir) {
  const target = launcherPathOf(dir)
  const source = launcherSource(join(dir, 'start_server.exe'))
  const current = await readFile(target, 'utf16le').catch(() => '')
  if (current.replace(/^\uFEFF/u, '') !== source) {
    await writeFile(target, `\uFEFF${source}`, 'utf16le')
  }
  return target
}
