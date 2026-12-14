/**
 * 分区列表连通性检查：用本机 Cookie 依次尝试若干分区，报告每条接口的结果。
 *
 * 用法：node scripts/zone-check.mjs [rid ...]
 * 默认检查 17（单机游戏）、4（游戏）、95（数码）、230（科学科普）。
 */

import { BiliClient } from '../lib/host/bili.js'
import { defaultSettings, loadSettings } from '../lib/host/settings.js'

const DEFAULT_RIDS = [17, 4, 95, 230]
const rids = process.argv.slice(2).map(Number).filter(Number.isInteger)
const targets = rids.length > 0 ? rids : DEFAULT_RIDS

const settings = await loadSettings(defaultSettings())
const client = new BiliClient(settings, message => console.log(`    [B 站] ${message}`))

console.log(`用 ${settings.bili.SESSDATA === '' ? '空' : settings.bili.SESSDATA.length + ' 字符'} Cookie 检查分区：${targets.join('、')}`)
console.log('')

for (const rid of targets) {
  try {
    const videos = await client.zoneVideos(rid, 5)
    console.log(`分区 ${rid}：✓ ${videos.length} 条`)
    for (const video of videos.slice(0, 3)) {
      console.log(`    · ${video.bvid}  ${Math.round(video.duration / 60)} 分钟  ${video.title}`)
    }
  } catch (error) {
    console.log(`分区 ${rid}：✗ ${error instanceof Error ? error.message : String(error)}`)
  }
}
