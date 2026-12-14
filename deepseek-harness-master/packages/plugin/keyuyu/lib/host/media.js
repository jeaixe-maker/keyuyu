/**
 * 刻鱼鱼的声音处理：把 B 站音轨统一成语音识别能吃的格式。
 *
 * B 站 dash 音轨是分片 mp4（.m4s），多数语音识别接口认不出；装了 ffmpeg
 * 就转成 16k 单声道 mp3。找不到 ffmpeg 时插件会在数据目录里放一份静态
 * 版本，仍然失败就退回「直接上传原始音轨」。
 * @module @keyuyu/dsh-keyuyu/host/media
 */

import { spawn } from 'node:child_process'
import { chmod, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveDataDir } from './settings.js'

/** ffmpeg-static 的发布地址，按平台尝试。 */
const FFMPEG_RELEASES = [
  'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.0/ffmpeg-{platform}-{arch}',
  'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1/ffmpeg-{platform}-{arch}',
]

/** 本机二进制名。 */
const FFMPEG_BINARY = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'

/** 缓存解析结果，避免每次转码都重新查找。 */
let resolvedFfmpeg

/** 执行一个子进程并收集输出。 */
export function run(command, args, timeoutMs = 120_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true })
    const stdout = []
    const stderr = []
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill()
      reject(new Error(`${command} 超时`))
    }, timeoutMs)
    child.stdout?.on('data', chunk => stdout.push(chunk))
    child.stderr?.on('data', chunk => stderr.push(chunk))
    child.on('error', error => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', code => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const out = Buffer.concat(stdout).toString('utf8')
      const err = Buffer.concat(stderr).toString('utf8')
      if (code === 0) resolve({ stdout: out, stderr: err })
      else reject(new Error(`${command} 退出码 ${code}：${(err.trim() || out.trim()).slice(-400)}`))
    })
  })
}

/** PATH 上的可执行文件是否存在。 */
async function onPath(name) {
  try {
    await run(name, ['-version'], 15_000)
    return name
  } catch {
    return undefined
  }
}

/**
 * 找到可用的 ffmpeg。
 * @param {ReturnType<import('./settings.js').defaultSettings>} settings
 * @returns {Promise<string | undefined>}
 */
export async function locateFfmpeg(settings) {
  const configured = settings.ffmpegPath.trim()
  if (configured !== '') {
    try {
      await stat(configured)
      return configured
    } catch {
      return undefined
    }
  }
  if (resolvedFfmpeg !== undefined) return resolvedFfmpeg
  const bundled = join(resolveDataDir(settings), 'bin', FFMPEG_BINARY)
  try {
    await stat(bundled)
    resolvedFfmpeg = bundled
    return bundled
  } catch { /* 未下载过，继续查找 */ }
  const found = await onPath('ffmpeg')
  resolvedFfmpeg = found
  return found
}

/** 平台与架构映射到 ffmpeg-static 的资源名。 */
function releasePlatform() {
  const platform = process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux'
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  return { platform, arch }
}

/**
 * 通用下载：优先用 curl（能读代理环境变量），失败再退回 fetch。
 * @param {string} url
 * @param {string} target 最终文件路径
 * @param {(message: string) => void} [log]
 * @param {{ minBytes?: number }} [options]
 */
export async function downloadTo(url, target, log = () => {}, options = {}) {
  const minBytes = options.minBytes ?? 1024
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy ?? process.env.HTTP_PROXY ?? process.env.http_proxy
  const partial = `${target}.partial`
  await rm(partial, { force: true })
  let lastError
  try {
    const args = ['-L', '--fail', '--retry', '2', '--connect-timeout', '20', '-o', partial, url]
    if (proxy !== undefined && proxy !== '') args.splice(0, 0, '--proxy', proxy)
    await run('curl', args, 1_800_000)
    const size = (await stat(partial)).size
    if (size < minBytes) throw new Error(`下载内容过小（${size} 字节）`)
    await rm(target, { force: true })
    const { rename } = await import('node:fs/promises')
    await rename(partial, target)
    return target
  } catch (error) {
    lastError = error
    log(`curl 下载失败，改用 Node 直连：${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    const response = await fetch(url, { redirect: 'follow' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength < minBytes) throw new Error(`下载内容过小（${bytes.byteLength} 字节）`)
    await writeFile(target, bytes)
    return target
  } catch (error) {
    throw new Error(`下载失败：${error instanceof Error ? error.message : String(error)}（上一次：${lastError instanceof Error ? lastError.message : String(lastError)}）`)
  }
}

/**
 * 下载静态 ffmpeg 到数据目录；支持通过 HTTPS_PROXY/HTTP_PROXY 走代理。
 * @param {ReturnType<import('./settings.js').defaultSettings>} settings
 * @param {(message: string) => void} [log]
 * @returns {Promise<string>}
 */
export async function installFfmpeg(settings, log = () => {}) {
  const binDir = join(resolveDataDir(settings), 'bin')
  await mkdir(binDir, { recursive: true })
  const target = join(binDir, FFMPEG_BINARY)
  const { platform, arch } = releasePlatform()
  let lastError
  for (const template of FFMPEG_RELEASES) {
    const url = template.replace('{platform}', platform).replace('{arch}', arch)
    log(`正在下载 ffmpeg：${url}`)
    try {
      await downloadTo(url, target, log, { minBytes: 1_000_000 })
      if (process.platform !== 'win32') await chmod(target, 0o755)
      resolvedFfmpeg = target
      log(`ffmpeg 已就绪：${target}`)
      return target
    } catch (error) {
      lastError = error
      log(`该地址不可用：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  throw new Error(`无法准备 ffmpeg：${lastError instanceof Error ? lastError.message : String(lastError)}`)
}

/**
 * 把音轨转成 whisper 需要的 16k 单声道 PCM wav。
 * @param {string} ffmpeg
 * @param {string} input
 * @param {string} output
 * @param {{ maxSeconds?: number }} [options]
 */
export async function toWav16k(ffmpeg, input, output, options = {}) {
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', input]
  if (options.maxSeconds !== undefined) args.push('-t', String(Math.max(1, Math.round(options.maxSeconds))))
  args.push('-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', output)
  await run(ffmpeg, args, 1_800_000)
  return output
}

/** 把任意音轨转成 16k 单声道 mp3（给云端识别接口用）。 */
export async function toSpeechAudio(ffmpeg, input, output, options = {}) {
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', input]
  if (options.maxSeconds !== undefined) args.push('-t', String(Math.max(1, Math.round(options.maxSeconds))))
  args.push('-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', output)
  await run(ffmpeg, args, 1_800_000)
  return output
}

/**
 * 用 ffprobe/ffmpeg 读时长（秒）；失败返回 undefined。
 * @param {string} ffmpeg
 * @param {string} input
 */
export async function probeDuration(ffmpeg, input) {
  try {
    const { stderr } = await run(ffmpeg, ['-hide_banner', '-i', input], 30_000).catch(error => {
      // ffmpeg 对「没有输出文件」返回非零，但时长就打在 stderr 里。
      const message = error instanceof Error ? error.message : String(error)
      const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(message)
      if (match === null) throw error
      return { stderr: message }
    })
    const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
    if (match === null) return undefined
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
  } catch {
    return undefined
  }
}
