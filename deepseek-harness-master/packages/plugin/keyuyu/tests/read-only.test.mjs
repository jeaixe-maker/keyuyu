/**
 * 刻鱼鱼只读性的自动化验证。
 *
 * 用户明确不需要「发评论 / 发弹幕 / 上传」能力，所以这里用测试把这条约束
 * 钉死：B 站侧只允许 GET、只允许一组读接口、请求里不许出现 csrf；
 * 插件自身也不注册任何写工具。任何一次越界都会让这些用例变红。
 * @module @keyuyu/dsh-keyuyu/tests/read-only.test
 */

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { BiliClient } from '../lib/host/bili.js'
import { normalizeSettings } from '../lib/host/settings.js'
import { registerTools } from '../lib/host/tools.js'

/** 允许出现的 B 站读接口（路径前缀即归属）。 */
const READ_PATHS = [
  '/x/web-interface/nav',
  '/x/web-interface/view',
  '/x/web-interface/newlist',
  '/x/web-interface/dynamic/region',
  '/x/web-interface/ranking/v2',
  '/x/space/wbi/arc/search',
  '/x/space/arc/search',
  '/x/v2/reply',
  '/x/player/wbi/playurl',
  '/x/player/playurl',
  '/x/v1/dm/list.so',
]

/** 记录每一次请求。 */
function recordRequests() {
  const seen = []
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    seen.push({ url, method: (init?.method ?? 'GET').toUpperCase(), headers: init?.headers ?? {}, body: init?.body })
    const parsed = new URL(url)
    if (parsed.hostname === 'comment.bilibili.com') {
      return new Response('<i><d p="1">弹</d></i>', { status: 200 })
    }
    if (parsed.pathname === '/x/web-interface/nav') {
      return Response.json({ code: 0, data: { isLogin: true, wbi_img: { img_url: 'https://x/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png', sub_url: 'https://x/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png' } } })
    }
    if (parsed.pathname === '/x/web-interface/view') {
      return Response.json({ code: 0, data: { bvid: 'BV1xx411c7mD', aid: 1, cid: 2, title: 't', desc: 'd', duration: 60, owner: { mid: '1', name: 'u' }, stat: {} , pages: [{ cid: 2, duration: 60 }] } })
    }
    if (parsed.pathname === '/x/web-interface/newlist') {
      return Response.json({ code: 0, data: { archives: [{ bvid: 'BV1xx411c7mD', title: 't', tname: '单机游戏', owner: { mid: '1', name: 'u' }, stat: {} }] } })
    }
    if (parsed.pathname === '/x/v2/reply') {
      return Response.json({ code: 0, data: { replies: [{ member: { uname: 'u' }, content: { message: 'c' }, like: 1, rcount: 0 }] } })
    }
    if (parsed.pathname.includes('playurl')) {
      return Response.json({ code: 0, data: { dash: { audio: [{ id: 30280, baseUrl: 'https://audio.example/a.m4s', bandwidth: 1, mimeType: 'audio/mp4' }] } } })
    }
    if (url === 'https://audio.example/a.m4s') return new Response(new Uint8Array(4096), { status: 200 })
    return Response.json({ code: 0, data: {} })
  }
  return seen
}

/** 一份带 Cookie 的设置。 */
function settings() {
  return normalizeSettings({
    requestIntervalMs: 0,
    bili: { SESSDATA: 'sess', bili_jct: 'csrf-token-should-never-leave', buvid3: 'buvid' },
  })
}

test('B 站侧只发 GET，且只打读接口', async () => {
  const seen = recordRequests()
  const client = new BiliClient(settings(), () => {})

  await client.zoneVideos(17, 3)
  const detail = await client.view('BV1xx411c7mD')
  await client.danmaku(detail.cid)
  await client.comments(detail.aid, { pages: 1 })
  const source = await client.audioUrl({ bvid: detail.bvid, cid: detail.cid })
  await client.downloadAudio(source, join(tmpdir(), `keyuyu-readonly-${process.pid}.m4s`))

  assert.ok(seen.length > 0, '没有发出任何请求')
  // 音轨直链在 B 站 CDN 上，属于读下载，单独放行它自己的主机。
  const cdnHosts = new Set([new URL(source.url).hostname])
  for (const request of seen) {
    assert.equal(request.method, 'GET', `出现了非 GET 请求：${request.method} ${request.url}`)
    const url = new URL(request.url)
    if (url.hostname === 'comment.bilibili.com') continue
    if (cdnHosts.has(url.hostname)) continue
    assert.equal(url.hostname, 'api.bilibili.com', `请求打到了陌生主机：${request.url}`)
    assert.ok(
      READ_PATHS.some(path => url.pathname === path),
      `出现了不在读接口白名单里的路径：${url.pathname}`,
    )
    assert.equal(url.searchParams.has('csrf'), false, '请求里出现了 csrf 参数')
  }
})

test('bili_jct 不会随任何请求离开本机', async () => {
  const seen = recordRequests()
  const client = new BiliClient(settings(), () => {})
  await client.zoneVideos(17, 3)
  await client.view('BV1xx411c7mD')

  for (const request of seen) {
    const headers = JSON.stringify(request.headers)
    assert.equal(headers.includes('csrf-token-should-never-leave'), false, `bili_jct 出现在请求头里：${request.url}`)
    assert.equal(String(request.body ?? '').includes('csrf'), false, '请求体里出现了 csrf')
    assert.equal(String(request.url).includes('csrf'), false, 'URL 里出现了 csrf')
  }
})

test('插件只注册只读工具，没有任何写操作入口', async () => {
  const tools = new Map()
  const ctx = { tools: { register: definition => { tools.set(definition.name, definition); return () => undefined } } }
  const host = {
    settings: normalizeSettings({}),
    library: { list: () => [] },
    fisher: { running: false },
    whenReady: async () => undefined,
    state: () => ({ missing: [], running: false, videos: [], events: [] }),
    video: () => undefined,
  }
  registerTools(ctx, host)

  assert.deepEqual([...tools.keys()].sort(), ['keyuyu_fish', 'keyuyu_state', 'keyuyu_summaries', 'keyuyu_watch'])
  // 只查「写」的动词：读弹幕、读评论是本职，不能因为出现「评论」就判红。
  const writeWords = ['发表', '发送', '发布', '上传', '点赞', '投币', '转发', 'send', 'upload', 'publish']
  for (const definition of tools.values()) {
    const text = `${definition.name} ${definition.description} ${JSON.stringify(definition.parameters)}`.toLowerCase()
    for (const forbidden of writeWords) {
      assert.equal(text.includes(forbidden), false, `工具 ${definition.name} 出现了写操作词汇：${forbidden}`)
    }
  }
})

test('清理临时下载文件', async () => {
  await rm(join(tmpdir(), `keyuyu-readonly-${process.pid}.m4s`), { force: true })
  const scratch = await mkdtemp(join(tmpdir(), 'keyuyu-readonly-'))
  await rm(scratch, { recursive: true, force: true })
  assert.ok(true)
})
