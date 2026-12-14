/**
 * 生成「分区 rid → 父分区」实测映射。
 *
 * 做法：把候选 tid 逐个用 newlist 探一遍，能返回条目的就是父分区；
 * 收集父分区条目里的 tname（子分区名），再把预设分区名匹配上去。
 * 输出可直接粘进 lib/host/zones.js。
 *
 * 用法：node scripts/zone-map.mjs
 */

import { BiliClient } from '../lib/host/bili.js'
import { defaultSettings, loadSettings } from '../lib/host/settings.js'
import { ZONE_PRESETS } from '../lib/host/settings.js'

const CANDIDATES = [
  1, 3, 4, 5, 11, 13, 36, 119, 129, 155, 160, 167, 181, 188, 201, 202, 207, 234, 251, 252, 253, 254,
  17, 65, 95, 138, 171, 172, 230,
]

const settings = await loadSettings(defaultSettings())
const client = new BiliClient(settings, () => {})

/** 取一个 tid 的最新列表。 */
async function newlist(rid, ps = 50) {
  const query = new URLSearchParams({ rid: String(rid), type: '0', pn: '1', ps: String(ps) })
  await client.throttle()
  const response = await fetch(`https://api.bilibili.com/x/web-interface/newlist?${query}`, { headers: client.headers() })
  const payload = await response.json()
  return payload?.data?.archives ?? []
}

/** 父分区 → 它的子分区名集合。 */
const parents = new Map()
for (const rid of CANDIDATES) {
  const list = await newlist(rid)
  if (list.length === 0) {
    console.log(`- ${rid} 不是父分区（空列表）`)
    continue
  }
  const names = [...new Set(list.map(item => item.tname).filter(Boolean))]
  parents.set(rid, names)
  console.log(`- ${rid} 是父分区，样例标签：${names.join('/')}`)
}

console.log('')
console.log('=== 预设分区归属 ===')
for (const preset of ZONE_PRESETS) {
  const direct = parents.get(preset.rid)
  if (direct !== undefined) {
    console.log(`${preset.rid} ${preset.name} → 本身就是父分区`)
    continue
  }
  const owner = [...parents.entries()].find(([, names]) => names.includes(preset.name))
  console.log(`${preset.rid} ${preset.name} → ${owner === undefined ? '未找到父分区' : `父分区 ${owner[0]}`}`)
}
