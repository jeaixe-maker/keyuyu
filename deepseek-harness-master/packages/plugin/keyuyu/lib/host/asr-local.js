/**
 * 刻鱼鱼的本地方案：whisper.cpp 离线识别。
 *
 * 第一次使用时自动准备三样东西（都放在数据目录，不装到系统里）：
 * 1. ffmpeg —— 把音轨转成 16k 单声道 wav；
 * 2. whisper.cpp 的 Windows 二进制（9 MB，解压即用）；
 * 3. ggml 模型（默认 small-q5_1，181 MB）。
 *
 * 之后每期视频只需要一次 ffmpeg 转码 + 一次 whisper 推理，不联网、不花钱。
 * @module @keyuyu/dsh-keyuyu/host/asr-local
 */

import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import { basename, dirname, join } from 'node:path'
import { downloadTo, run, toWav16k } from './media.js'
import { resolveDataDir } from './settings.js'

/** whisper.cpp 的 Windows 发布包（钉在一个实测可用的 tag 上）。 */
const WHISPER_RELEASE = 'https://github.com/ggerganov/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip'

/** 官方模型文件；地址优先走 hf-mirror，国内直连 huggingface 常常超时。 */
const MODEL_ORIGINS = ['https://hf-mirror.com', 'https://huggingface.co']

/** 可选模型。体积是实际字节数折算，用于进度提示与最小校验。 */
export const WHISPER_MODELS = [
  { key: 'tiny', file: 'ggml-tiny.bin', mb: 75, note: '最快，中文准确度一般' },
  { key: 'base', file: 'ggml-base.bin', mb: 141, note: '快，中文勉强能用' },
  { key: 'small-q5_1', file: 'ggml-small-q5_1.bin', mb: 181, note: '推荐：体积与中文准确度的平衡' },
  { key: 'small', file: 'ggml-small.bin', mb: 465, note: '更准，慢一些，占 465 MB' },
]

/** 按 key 找模型定义。 */
export function modelOf(key) {
  return WHISPER_MODELS.find(model => model.key === key) ?? WHISPER_MODELS.find(model => model.key === 'small-q5_1')
}

/** 可接受的 whisper 可执行文件名，按优先级排列（main.exe 已废弃，只会警告并退出 1）。 */
const EXECUTABLE_PRIORITY = ['whisper-cli.exe', 'whisper-cli', 'main.exe', 'main']

/** 递归找可执行文件（zip 里带 Release/ 子目录），按优先级挑最好的那个。 */
async function findExecutable(root) {
  /** @type {Map<string, string>} */
  const found = new Map()
  /** @type {string[]} */
  const pending = [root]
  while (pending.length > 0) {
    const dir = pending.shift()
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) pending.push(full)
      else if (EXECUTABLE_PRIORITY.includes(entry.name) && !found.has(entry.name)) found.set(entry.name, full)
    }
  }
  for (const name of EXECUTABLE_PRIORITY) {
    const path = found.get(name)
    if (path !== undefined) return path
  }
  return undefined
}

/**
 * 准备 whisper 可执行文件，返回它的绝对路径。
 * @param {ReturnType<import('./settings.js').defaultSettings>} settings
 * @param {(message: string) => void} [log]
 */
export async function ensureWhisper(settings, log = () => {}) {
  const dataDir = resolveDataDir(settings)
  const root = join(dataDir, 'bin', 'whisper')
  const existing = await findExecutable(root)
  if (existing !== undefined) return existing
  if (process.platform !== 'win32') {
    throw new Error('本地识别目前只准备了 Windows 版 whisper.cpp；这个平台请改用接口识别。')
  }
  await mkdir(root, { recursive: true })
  const zip = join(dataDir, 'tmp', 'whisper-bin-x64.zip')
  await mkdir(dirname(zip), { recursive: true })
  log('正在下载 whisper.cpp（约 9 MB）')
  await downloadTo(WHISPER_RELEASE, zip, log, { minBytes: 1_000_000 })
  log('正在解压 whisper.cpp')
  await run('tar', ['-xf', zip, '-C', root], 180_000)
  await rm(zip, { force: true })
  const exe = await findExecutable(root)
  if (exe === undefined) throw new Error('whisper 解压后没找到可执行文件：发布包结构可能变了。')
  log(`whisper 已就绪：${exe}`)
  return exe
}

/**
 * 准备模型文件，返回它的绝对路径。
 * @param {ReturnType<import('./settings.js').defaultSettings>} settings
 * @param {(message: string) => void} [log]
 */
export async function ensureWhisperModel(settings, log = () => {}) {
  const dataDir = resolveDataDir(settings)
  const model = modelOf(settings.whisperModel)
  const modelsDir = join(dataDir, 'models')
  await mkdir(modelsDir, { recursive: true })
  const target = join(modelsDir, model.file)
  try {
    const size = (await stat(target)).size
    if (size > model.mb * 1024 * 1024 * 0.5) return target
  } catch { /* 还没下过 */ }
  let lastError
  for (const origin of MODEL_ORIGINS) {
    const url = `${origin}/ggerganov/whisper.cpp/resolve/main/${model.file}`
    log(`正在下载语音模型 ${model.file}（约 ${model.mb} MB，来自 ${new URL(origin).host}）`)
    try {
      await downloadTo(url, target, log, { minBytes: model.mb * 1024 * 1024 * 0.5 })
      log(`模型已就绪：${target}`)
      return target
    } catch (error) {
      lastError = error
      log(`该来源不可用：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  throw new Error(`无法准备语音模型：${lastError instanceof Error ? lastError.message : String(lastError)}`)
}

/**
 * 拼 whisper-cli 的参数（单独抽出来，便于测试）。
 * @param {{ model: string, wav: string, language: string, outBase: string, threads?: number }} input
 */
export function whisperArgs(input) {
  const args = [
    '-m', input.model,
    '-f', input.wav,
    '-l', input.language,
  ]
  if (input.threads !== undefined) args.push('-t', String(input.threads))
  // 只保留两种构建都认的参数：结果写 .txt、不要时间戳。
  // `-np`（不打印识别过程）在新版 whisper-cli 上有、旧版 main.exe 上没有，
  // 传了会让旧版直接报 unknown argument 退出，所以这里不用它——多出来的
  // stdout 由 run() 收走丢弃，不影响结果。
  args.push('-otxt', '-of', input.outBase, '-nt')
  return args
}

/** 推理线程数：留 4 核给系统，最多 16 线程（32 线程的机器上 whisper 再往上加收益很小）。 */
function defaultThreads() {
  const cores = os.cpus().length
  return Math.max(2, Math.min(16, cores - 4))
}

/**
 * 路径是否全是 ASCII 字符。
 *
 * Windows 版 whisper.cpp 用 ANSI 窄字符路径打开文件，路径里带中文（例如数据目录
 * 在 `D:\刻鱼鱼\`）就打不开模型、音频和输出文件，进程会直接以 0xC0000409 崩掉。
 */
function isAsciiPath(file) {
  for (let index = 0; index < file.length; index += 1) {
    if (file.charCodeAt(index) > 0x7f) return false
  }
  return true
}

/** whisper 专用的 ASCII 暂存目录；系统临时目录本身带中文时返回 undefined。 */
async function asciiStagingDir() {
  const root = join(os.tmpdir(), 'keyuyu-asr')
  if (!isAsciiPath(root)) return undefined
  await mkdir(root, { recursive: true })
  return root
}

/**
 * 把文件放进 ASCII 暂存目录，返回这次要交给 whisper 的路径。
 *
 * 已经是 ASCII 的路径原样返回；模型文件按体积判断是否要重新复制，避免每次都搬
 * 一百多 MB。复制先写 .partial 再改名，免得 whisper 读到半个文件。
 * @param {string} file
 */
export async function stageAsciiFile(file) {
  if (isAsciiPath(file)) return file
  const dir = await asciiStagingDir()
  if (dir === undefined) return file
  const target = join(dir, basename(file))
  const [source, existing] = await Promise.all([
    stat(file).catch(() => undefined),
    stat(target).catch(() => undefined),
  ])
  if (source === undefined) return file
  if (existing === undefined || existing.size !== source.size) {
    const partial = `${target}.${process.pid}.partial`
    await copyFile(file, partial)
    await rename(partial, target)
  }
  return target
}

/** 输出文件的基础路径：非 ASCII 时换到暂存目录，省掉一次无用的复制。 */
async function asciiOutBase(base) {
  if (isAsciiPath(base)) return base
  const dir = await asciiStagingDir()
  return dir === undefined ? base : join(dir, basename(base))
}

/** 流式判断文件是否可读（提前暴露权限/占用问题）。 */
async function assertReadable(file) {
  await new Promise((resolve, reject) => {
    const stream = createReadStream(file)
    stream.once('error', reject)
    stream.once('readable', () => { stream.destroy(); resolve() })
  })
}

/**
 * 本地识别一段音频文件，返回纯文本。
 *
 * 交给 whisper.cpp 的模型、音频、输出三样都换成 ASCII 路径：数据目录在中文路径下
 * 时它会崩溃（见 isAsciiPath）。
 * @param {{
 *   settings: ReturnType<import('./settings.js').defaultSettings>,
 *   ffmpeg: string,
 *   audioPath: string,
 *   log?: (message: string) => void,
 * }} input
 */
export async function transcribeLocal(input) {
  const log = input.log ?? (() => {})
  const dataDir = resolveDataDir(input.settings)
  const tmp = join(dataDir, 'tmp')
  await mkdir(tmp, { recursive: true })
  const base = join(tmp, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const wav = `${base}.wav`
  /** @type {string | undefined} */
  let stagedWav
  try {
    log('正在把音轨转成 16k wav')
    await toWav16k(input.ffmpeg, input.audioPath, wav, {
      maxSeconds: input.settings.limits.maxMinutes * 60,
    })
    await assertReadable(wav)
    const whisper = await ensureWhisper(input.settings, log)
    const model = await ensureWhisperModel(input.settings, log)
    const stagedModel = await stageAsciiFile(model)
    stagedWav = await stageAsciiFile(wav)
    const outBase = await asciiOutBase(base)
    log(`正在本地识别（${modelOf(input.settings.whisperModel).key}）`)
    const args = whisperArgs({
      model: stagedModel,
      wav: stagedWav,
      language: input.settings.asrLanguage === 'auto' || input.settings.asrLanguage === '' ? 'auto' : input.settings.asrLanguage,
      outBase,
      threads: defaultThreads(),
    })
    await run(whisper, args, 3_600_000)
    const text = await readFile(`${outBase}.txt`, 'utf8')
    await rm(`${outBase}.txt`, { force: true })
    const trimmed = text.replace(/\[[\d:.]+\s*-->\s*[\d:.]+\]\s*/g, '').trim()
    if (trimmed === '') throw new Error('本地识别没有输出文字：音频可能是纯音乐，或者模型文件不完整。')
    return trimmed
  } finally {
    await rm(wav, { force: true })
    // 暂存的 wav 是本次独有的副本，用完就删；模型副本留在暂存目录里复用。
    if (stagedWav !== undefined && stagedWav !== wav) await rm(stagedWav, { force: true })
  }
}
