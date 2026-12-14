/**
 * 排障用：确认 newlist 接受哪些 tid，以及返回条目里有没有 tname（子分区名）。
 *
 * 用法：node scripts/zone-tids.mjs
 */

import { BiliClient } from '../lib/host/bili.js'
import { defaultSettings, loadSettings } from '../lib/host/settings.js'

const settings = await loadSettings(defaultSettings())
const client = new BiliClient(settings, () => {})

/** 试一个 tid。 */
async function probe(rid) {
  const query = new URLSearchParams({ rid: String(rid), type: '0', pn: '1', ps: '20' })
  await client.throttle()
  const response = await fetch(`https://api.bilibili.com/x/web-interface/newlist?${query}`, { headers: client.headers() })
  const payload = await response.json()
  const list = payload?.data?.archives ?? []
  const names = [...new Set(list.map(item => item.tname).filter(Boolean))]
  console.log(`rid=${String(rid).padEnd(4)} code=${String(payload.code).padStart(4)} n=${String(list.length).padEnd(3)} ${names.length > 0 ? 'tname: ' + names.slice(0, 4).join('/') : ''}`)
  return list
}

for (const rid of [1, 3, 4, 5, 11, 13, 17, 36, 65, 95, 171, 172, 230]) await probe(rid)

console.log('')
console.log('=== 父分区 4 的条目标签分布 ===')
const list = await probe(4)
const counts = new Map()
for (const item of list) counts.set(item.tname, (counts.get(item.tname) ?? 0) + 1)
for (const [name, count] of counts) console.log(`  ${name}: ${count}`)

console.log('')
console.log('=== 搜索接口按 tid 过滤（关键词非空）===')
for (const keyword of ['游戏', '单机']) {
  const query = new URLSearchParams({ search_type: 'video', keyword, order: 'pubdate', page: '1', page_size: '20', tid: '17' })
  await client.sign(query)
  await client.throttle()
  const response = await fetch(`https://api.bilibili.com/x/web-interface/wbi/search/type?${query}`, { headers: client.headers() })
  const payload = await response.json()
  const result = payload?.data?.result ?? []
  const onlyTname = [...new Set(result.map(item => item.type_name).filter(Boolean))]
  console.log(`keyword=${keyword} code=${payload.code} n=${result.length} type_name: ${onlyTname.slice(0, 3).join('/')}`)
}
