/**
 * 试探「分区最新视频」到底走哪条接口：对同一个分区号试多种 URL 形态，
 * 报告每个形态的 code 与条数。仅用于排障，不参与正式流程。
 *
 * 用法：node scripts/zone-variants.mjs [rid]
 */

import { BiliClient } from '../lib/host/bili.js'
import { defaultSettings, loadSettings } from '../lib/host/settings.js'

const rid = Number(process.argv[2] ?? 17)
const settings = await loadSettings(defaultSettings())
const client = new BiliClient(settings, () => {})

/** 发一次请求，只要 code 与条数。 */
async function tryUrl(path, params, sign = false) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries({ ...params, rid })) query.set(key, String(value))
  if (sign) await client.sign(query)
  const url = `https://api.bilibili.com${path}?${query.toString()}`
  await client.throttle()
  try {
    const response = await fetch(url, { headers: client.headers() })
    const payload = await response.json()
    const data = payload?.data
    const count = data?.archives?.length ?? data?.list?.length ?? data?.result?.length ?? 0
    console.log(`${String(payload.code).padStart(5)}  n=${String(count).padEnd(3)}  ${path}  ${sign ? '(wbi)' : ''}  ${count === 0 && payload.code !== 0 ? payload.message : ''}`)
    if (count > 0) console.log(`        示例：${(data.archives ?? data.list ?? data.result)[0]?.title}`)
  } catch (error) {
    console.log(`  ERR  ${path} → ${error instanceof Error ? error.message : String(error)}`)
  }
}

console.log(`分区 rid=${rid}，Cookie ${settings.bili.SESSDATA.length} 字符`)
console.log('')
await tryUrl('/x/web-interface/dynamic/region', { ps: 20, pn: 1 })
await tryUrl('/x/web-interface/dynamic/region', { ps: 20, pn: 1, type: 0 })
await tryUrl('/x/web-interface/dynamic/region', { ps: 20, pn: 1 }, true)
await tryUrl('/x/web-interface/dynamic/region', { ps: 20, pn: 1, web_location: 333.1007 })
await tryUrl('/x/web-interface/newlist', { type: 0, pn: 1, ps: 20 })
await tryUrl('/x/web-interface/newlist', { type: 1, pn: 1, ps: 20 })
await tryUrl('/x/web-interface/newlist', { type: 0, pn: 1, ps: 20, web_location: 333.1007 }, true)
await tryUrl('/x/web-interface/region/feed/rcmd', { ps: 20, pn: 1 })
await tryUrl('/x/web-interface/ranking/v2', { type: 'all' })
await tryUrl('/x/web-interface/ranking/v2', { type: 'all', web_location: 333.1007 }, true)
await tryUrl('/x/web-interface/wbi/search/type', { search_type: 'video', keyword: '', order: 'pubdate', page: 1, page_size: 20 }, true)
