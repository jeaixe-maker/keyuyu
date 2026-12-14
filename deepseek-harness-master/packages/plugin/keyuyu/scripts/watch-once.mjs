/**
 * 命令行看一个视频：预检本地识别资源，然后对指定 BV 跑完整流水线。
 *
 * 用途：排障与首次准备。默认不开语音合成（没有 TTS 端点时少一堆报错），
 * 加 --tts 才合成。
 *
 * 用法：node scripts/watch-once.mjs BV1xxxxxxxxx [--tts]
 */

import { ensureWhisper, ensureWhisperModel } from '../lib/host/asr-local.js'
import { installFfmpeg, locateFfmpeg } from '../lib/host/media.js'
import { Fisher } from '../lib/host/pipeline.js'
import { defaultSettings, loadSettings, resolveDataDir } from '../lib/host/settings.js'
import { Library, SUMMARY_KINDS, SUMMARY_LABELS } from '../lib/host/store.js'

const args = process.argv.slice(2)
const bvid = args.find(argument => /^BV[0-9A-Za-z]{8,12}$/.test(argument))
const withTts = args.includes('--tts')
if (bvid === undefined) {
  console.error('用法：node scripts/watch-once.mjs BV1xxxxxxxxx [--tts]')
  process.exit(2)
}

const settings = await loadSettings(defaultSettings())
if (!withTts) settings.autoTts = false
const dataDir = resolveDataDir(settings)
console.log(`数据目录：${dataDir}`)
console.log(`识别方式：${settings.asrProvider} / 模型 ${settings.whisperModel}`)

// 先准备本地资源，失败就别往下走。
if (settings.asrProvider === 'local') {
  const started = Date.now()
  const ffmpeg = await locateFfmpeg(settings) ?? await installFfmpeg(settings, message => console.log(`  ${message}`))
  const whisper = await ensureWhisper(settings, message => console.log(`  ${message}`))
  const model = await ensureWhisperModel(settings, message => console.log(`  ${message}`))
  console.log(`本地资源就绪（${Math.round((Date.now() - started) / 1000)} 秒）`)
  console.log(`  ffmpeg  ${ffmpeg}`)
  console.log(`  whisper ${whisper}`)
  console.log(`  模型    ${model}`)
  console.log('')
}

const library = new Library(dataDir)
await library.load()
const fisher = new Fisher({
  getSettings: async () => settings,
  library,
  log: message => console.log(`  · ${message}`),
  emit: event => {
    if (typeof event.message === 'string' && event.message !== '') console.log(`  [${event.stage}] ${event.message}`)
  },
})

const started = Date.now()
const record = await fisher.watchVideo(bvid)
console.log('')
console.log(`《${record.title}》 ${record.owner?.name ?? ''} · ${Math.round((record.duration ?? 0) / 60)} 分钟`)
console.log(`用时 ${Math.round((Date.now() - started) / 1000)} 秒 · 弹幕 ${record.counts?.danmaku ?? 0} 条 · 评论 ${record.counts?.comments ?? 0} 条 · 转写 ${record.transcriptChars ?? 0} 字`)
if (Array.isArray(record.warnings) && record.warnings.length > 0) console.log(`提醒：${record.warnings.join('；')}`)
console.log('')
for (const kind of SUMMARY_KINDS) {
  const text = record.summaries?.[kind]
  console.log(`【${SUMMARY_LABELS[kind]}】`)
  console.log(typeof text === 'string' ? text.slice(0, 600) : '（没有）')
  console.log('')
}
