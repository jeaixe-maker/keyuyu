/**
 * 排障用：试 region/feed/rcmd 的多种参数组合，看有没有能按子分区给视频的接口。
 *
 * 用法：node scripts/zone-feed.mjs [rid]
 */

import { BiliClient } from '../lib/host/bili.js'
import { defaultSettings, loadSettings } from '../lib/host/settings.js'

const rid = Number(process.argv[2] ?? 17)
const settings = await loadSettings(defaultSettings())
const client = new BiliClient(settings, () => {})

/** 一次试探。 */
async function attempt(path, params) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries({ ...params, rid })) query.set(key, String(value))
  await client.throttle()
  try {
    const response = await fetch(`https://api.bilibili.com${path}?${query}`, { headers: client.headers() })
    const payload = await response.json()
    const data = payload?.data
    const list = data?.archives ?? data?.items ?? data?.list ?? data?.result ?? []
    console.log(`code=${String(payload.code).padStart(4)} n=${String(list.length).padEnd(3)} ${path} ${query.toString().slice(0, 90)} ${payload.code !== 0 ? payload.message : ''}`)
    if (list.length > 0) {
      console.log(`      示例：${list[0]?.title ?? ''} / tname=${list[0]?.tname ?? '无'}`)
    }
  } catch (error) {
    console.log(`ERR ${path} → ${error instanceof Error ? error.message : String(error)}`)
  }
}

console.log(`rid=${rid}`)
await attempt('/x/web-interface/region/feed/rcmd', { ps: 20, pn: 1, feed_version: 'v8', web_location: 333.1007 })
await attempt('/x/web-interface/region/feed/rcmd', { ps: 20, pn: 1, feed_version: 'v8', web_location: 333.1007, platform: 'web' })
await attempt('/x/web-interface/region/feed/rcmd', { ps: 20, pn: 1, feed_version: 'v8', web_location: 333.1007, display_id: 0, request_cnt: 5 })
await attempt('/x/web-interface/dynamic/region', { ps: 20, pn: 1, web_location: 333.1007, display_id: 0, request_cnt: 5, from_spmid: '333.1007' })
await attempt('/x/web-interface/newlist', { type: 0, pn: 1, ps: 50, web_location: 333.1007, from_spmid: '333.1007' })
