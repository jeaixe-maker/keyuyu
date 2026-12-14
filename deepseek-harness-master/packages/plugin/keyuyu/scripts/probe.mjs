/**
 * 刻鱼鱼连通性自检。
 *
 * 读取本机设置，分别验证：对话接口、语音合成、语音识别端点、B 站登录态、
 * 分区列表、UP 主投稿、视频详情。密钥与 Cookie 只报告长度，绝不回显。
 *
 * 用法：node scripts/probe.mjs
 */

import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { aiConfig, complete, speak, transcribe } from '../lib/host/ai.js'
import { ensureWhisper, ensureWhisperModel } from '../lib/host/asr-local.js'
import { BiliClient } from '../lib/host/bili.js'
import { locateFfmpeg } from '../lib/host/media.js'
import { defaultSettings, loadSettings, resolveDataDir } from '../lib/host/settings.js'

const ok = message => console.log(`  ✓ ${message}`)
const bad = message => console.log(`  ✗ ${message}`)
const info = message => console.log(`    ${message}`)

/** 摘掉 URL 里的凭据与查询串。 */
function safeUrl(value) {
  try {
    const url = new URL(value)
    return `${url.protocol}//${url.host}${url.pathname}`
  } catch {
    return value
  }
}

async function main() {
  const settings = await loadSettings(defaultSettings())
  console.log('刻鱼鱼自检')
  console.log('==========')
  info(`数据目录：${resolveDataDir(settings)}`)
  info(`接口地址：${settings.apiBase === '' ? '(未填)' : safeUrl(settings.apiBase)}`)
  info(`接口密钥：${settings.apiKey === '' ? '(未填)' : `已填 ${settings.apiKey.length} 字符`}`)
  info(`总结模型：${settings.chatModel}`)
  info(`识别模型：${settings.asrModel}（地址：${settings.asrBase === '' ? '复用接口' : safeUrl(settings.asrBase)}）`)
  info(`合成模型：${settings.ttsModel} / 音色 ${settings.ttsVoice}（地址：${settings.ttsBase === '' ? '复用接口' : safeUrl(settings.ttsBase)}）`)
  info(`B 站 Cookie：SESSDATA ${settings.bili.SESSDATA.length} 字符，bili_jct ${settings.bili.bili_jct.length} 字符，buvid3 ${settings.bili.buvid3.length} 字符`)
  info(`订阅分区：${settings.zones.length === 0 ? '(无)' : settings.zones.join('、')}`)
  info(`订阅 UP 主：${settings.ups.length === 0 ? '(无)' : settings.ups.map(up => `${up.name}(${up.mid})`).join('、')}`)
  console.log('')

  const config = aiConfig(settings)

  console.log('对话接口')
  try {
    const reply = await complete(config, { system: '只回答一个词。', user: '回答「在」。', maxTokens: 8, temperature: 0 })
    ok(`可用，回复：${reply.slice(0, 40)}`)
  } catch (error) {
    bad(error instanceof Error ? error.message : String(error))
    if (error?.body) info(`接口原文：${String(error.body).slice(0, 200)}`)
  }

  console.log('语音合成')
  try {
    const bytes = await speak(config, { text: '刻鱼鱼，玉衡星在此。' })
    ok(`可用，返回 ${bytes.byteLength} 字节音频`)
  } catch (error) {
    bad(error instanceof Error ? error.message : String(error))
    if (error?.body) info(`接口原文：${String(error.body).slice(0, 200)}`)
  }

  console.log(settings.asrProvider === 'local' ? '语音识别（本地 whisper）' : '语音识别端点')
  if (settings.asrProvider === 'local') {
    try {
      const ffmpeg = await locateFfmpeg(settings)
      const whisper = await ensureWhisper(settings)
      const model = await ensureWhisperModel(settings)
      ok(`本地方案就绪：模型 ${model.split(/[\\/]/).pop()}（${settings.whisperModel}）`)
      info(`ffmpeg ${ffmpeg ?? '(未就绪，首次使用时会自动下载)'}`)
      info(`whisper ${whisper}`)
    } catch (error) {
      bad(`${error instanceof Error ? error.message : String(error)}（在设置页点「准备本地识别」）`)
    }
  } else {
    const probeFile = join(tmpdir(), `keyuyu-probe-${process.pid}.mp3`)
    try {
      await writeFile(probeFile, Buffer.alloc(256, 0))
      await transcribe(config, { filePath: probeFile, fileName: 'probe.mp3' })
      ok('可用（连空音频都识别出内容了，有点意外）')
    } catch (error) {
      const status = error?.status
      if (status === 404 || status === 405) bad(`端点不存在（HTTP ${status}）：这个网关没有 /audio/transcriptions`)
      else if (status === 400 || status === 422) ok('端点存在（对无效音频返回了 400/422，符合预期）')
      else if (status === 401 || status === 403) bad(`鉴权失败（HTTP ${status}）：密钥或地址不对`)
      else bad(error instanceof Error ? error.message : String(error))
    } finally {
      try { await import('node:fs/promises').then(fs => fs.rm(probeFile, { force: true })) } catch { /* 临时文件删不掉不影响结论 */ }
    }
  }

  console.log('B 站')
  const client = new BiliClient(settings, message => info(`[B 站] ${message}`))
  try {
    const nav = await client.json('/x/web-interface/nav')
    if (nav?.isLogin === true) ok(`已登录：${nav.uname}（mid ${nav.mid}）`)
    else bad('未登录：SESSDATA 可能已失效')
  } catch (error) {
    bad(`nav 接口失败：${error instanceof Error ? error.message : String(error)}`)
  }

  if (settings.zones.length > 0) {
    try {
      const videos = await client.zoneVideos(settings.zones[0], 5)
      ok(`分区 ${settings.zones[0]} 拿到 ${videos.length} 条：`)
      for (const video of videos.slice(0, 3)) info(`· ${video.bvid} ${video.title}（${Math.round(video.duration / 60)} 分钟）`)
    } catch (error) {
      bad(`分区 ${settings.zones[0]} 失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  if (settings.ups.length > 0) {
    try {
      const videos = await client.upVideos(settings.ups[0].mid, 6)
      ok(`UP ${settings.ups[0].name} 拿到 ${videos.length} 条投稿：`)
      for (const video of videos.slice(0, 3)) info(`· ${video.bvid} ${video.title}（${Math.round(video.duration / 60)} 分钟）`)
    } catch (error) {
      bad(`UP ${settings.ups[0].mid} 失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  if (settings.zones.length > 0) {
    try {
      const videos = await client.zoneVideos(settings.zones[0], 3)
      if (videos.length > 0) {
        const detail = await client.view(videos[0].bvid)
        const danmaku = await client.danmaku(detail.cid)
        const comments = await client.comments(detail.aid, { pages: 1 })
        const audio = await client.audioUrl({ bvid: detail.bvid, cid: detail.cid })
        ok(`单视频链路：弹幕 ${danmaku.length} 条、评论 ${comments.length} 条、音轨 ${audio.mime}`)
        info(`音轨地址：${safeUrl(audio.url)}`)
      }
    } catch (error) {
      bad(`单视频链路失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  console.log('')
  console.log('自检结束。')
}

await main()
