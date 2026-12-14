/**
 * 刻鱼鱼的分区表：哪些 tid 是父分区，子分区挂在谁下面。
 *
 * B 站的「分区最新」只对**父分区**有效：`newlist` 对子分区返回空列表。
 * 所以订阅子分区时，实际做法是取它父分区的列表，再按条目里的 `tname`
 * 过滤。下面的父分区与「子分区 → 父分区」关系都是 2026-10 用真实 Cookie
 * 逐个实测出来的，不是抄文档。
 * @module @keyuyu/dsh-keyuyu/host/zones
 */

/** 实测确认能直接取列表的父分区。 */
export const PARENT_ZONES = [
  { rid: 4, name: '游戏' },
  { rid: 36, name: '知识' },
  { rid: 188, name: '科技' },
  { rid: 160, name: '生活' },
  { rid: 5, name: '娱乐' },
  { rid: 181, name: '影视' },
  { rid: 202, name: '资讯' },
  { rid: 119, name: '鬼畜' },
  { rid: 129, name: '舞蹈' },
  { rid: 155, name: '时尚' },
  { rid: 1, name: '动画' },
  { rid: 3, name: '音乐' },
  { rid: 13, name: '番剧' },
  { rid: 11, name: '电视剧' },
  { rid: 167, name: '国创' },
]

/**
 * 实测确认的子分区：名称与所属父分区。
 *
 * 过滤靠 `tname` 精确匹配；父分区一页 50 条里可能没有这个小分区的投稿，
 * 此时会继续翻页再判断，最后才退回父分区列表。
 */
export const CHILD_ZONES = [
  { rid: 17, name: '单机游戏', parent: 4 },
  { rid: 171, name: '电子竞技', parent: 4 },
  { rid: 172, name: '手机游戏', parent: 4 },
  { rid: 65, name: '网络游戏', parent: 4 },
  { rid: 230, name: '科学科普', parent: 36 },
  { rid: 207, name: '财经商业', parent: 36 },
  { rid: 95, name: '数码', parent: 188 },
  { rid: 21, name: '日常', parent: 160 },
  { rid: 201, name: '热点', parent: 202 },
]

/** 设置页的分区芯片：子分区在前（更精确），父分区在后。 */
export const ZONE_PRESETS = [
  ...CHILD_ZONES.map(zone => ({ rid: zone.rid, name: zone.name, parent: zone.parent })),
  ...PARENT_ZONES.map(zone => ({ rid: zone.rid, name: zone.name })),
]

/** rid 是否是可以直接取列表的父分区。 */
export function isParentZone(rid) {
  return PARENT_ZONES.some(zone => zone.rid === rid)
}

/** 子分区信息，父分区返回 undefined。 */
export function childZone(rid) {
  return CHILD_ZONES.find(zone => zone.rid === rid)
}

/** 订阅项的中文名；不认识的 rid 原样显示。 */
export function zoneName(rid) {
  const known = PARENT_ZONES.find(zone => zone.rid === rid) ?? CHILD_ZONES.find(zone => zone.rid === rid)
  return known === undefined ? `分区 ${rid}` : known.name
}

/**
 * 把一个订阅的 rid 解析成「取哪个父分区的列表」和「按什么 tname 过滤」。
 * @param {number} rid
 * @returns {{ fetchRid: number, childName?: string, label: string }}
 * @throws {Error} 当 rid 既不是实测父分区也不是已知子分区。
 */
export function resolveZone(rid) {
  const parent = PARENT_ZONES.find(zone => zone.rid === rid)
  if (parent !== undefined) return { fetchRid: parent.rid, label: parent.name }
  const child = childZone(rid)
  if (child !== undefined) return { fetchRid: child.parent, childName: child.name, label: child.name }
  throw new Error(`分区 ${rid} 不在内置分区表里：B 站只给父分区提供「最新」列表。请从设置页的分区芯片里选，或改成父分区号（游戏 4、知识 36、科技 188、生活 160、娱乐 5、影视 181、资讯 202、鬼畜 119、舞蹈 129、时尚 155、动画 1、音乐 3、番剧 13、电视剧 11、国创 167）。`)
}
