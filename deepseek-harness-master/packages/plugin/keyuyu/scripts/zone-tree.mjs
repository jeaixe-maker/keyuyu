/**
 * 排障用：确认分区树接口是否可用，以及子分区 → 父分区的映射。
 *
 * 用法：node scripts/zone-tree.mjs
 */

import { BiliClient } from '../lib/host/bili.js'
import { defaultSettings, loadSettings } from '../lib/host/settings.js'

const settings = await loadSettings(defaultSettings())
const client = new BiliClient(settings, () => {})

for (const path of ['/x/v2/region/index', '/x/web-interface/region/index']) {
  try {
    await client.throttle()
    const response = await fetch(`https://api.bilibili.com${path}`, { headers: client.headers() })
    const payload = await response.json()
    const regions = payload?.data?.archives ?? payload?.data?.list ?? payload?.data ?? []
    const parents = Array.isArray(regions) ? regions : Object.values(regions ?? {})
    console.log(`${path}: code=${payload.code} 顶层=${parents.length}`)
    if (parents.length > 0) {
      for (const parent of parents.slice(0, 4)) {
        const children = (parent.children ?? []).map(child => `${child.rid}:${child.name}`).join(', ')
        console.log(`  ${parent.rid} ${parent.name} → ${children}`)
      }
    }
  } catch (error) {
    console.log(`${path}: ERR ${error instanceof Error ? error.message : String(error)}`)
  }
}
