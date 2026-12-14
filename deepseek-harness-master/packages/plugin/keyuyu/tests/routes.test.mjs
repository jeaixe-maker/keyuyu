/**
 * 刻鱼鱼宿主半的装配自测：用假的 Cordis 上下文跑 apply()，再直接调
 * /api/keyuyu/* 的处理函数。覆盖设置页真正依赖的那几条接口，并校验
 * 浏览器半里出现的每条接口路径都真的被注册过。
 * @module @keyuyu/dsh-keyuyu/tests/routes.test
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../lib/index.js'

const home = await mkdtemp(join(tmpdir(), 'keyuyu-routes-'))
process.env.DSH_HOME = home

/** 期望注册的接口。 */
const EXPECTED = [
  '/api/keyuyu/state',
  '/api/keyuyu/settings',
  '/api/keyuyu/test',
  '/api/keyuyu/prepare',
  '/api/keyuyu/select',
  '/api/keyuyu/show',
  '/api/keyuyu/fish',
  '/api/keyuyu/watch',
  '/api/keyuyu/video',
  '/api/keyuyu/zone',
  '/api/keyuyu/audio',
  '/api/keyuyu/logo',
  '/api/keyuyu/tts/preview',
  '/api/keyuyu/delete',
]

/** 记录注册结果并提供一个可用的假 ctx。 */
function createHost(services = {}) {
  // 宿主在构造时读 DSH_HOME；同一个进程里跑多个测试文件时它会被别人改掉，
  // 所以每次建宿主都重新指回本文件的临时目录。
  process.env.DSH_HOME = home
  const routes = new Map()
  const sections = []
  const contexts = []
  const tools = new Map()
  const ctx = {
    logger: () => ({ info: () => undefined }),
    get: name => services[name],
    effect: fn => {
      const disposer = fn()
      return typeof disposer === 'function' ? disposer : () => undefined
    },
    systemPrompt: {
      section: section => {
        sections.push(section)
        return () => undefined
      },
      context: context => {
        contexts.push(context)
        return () => undefined
      },
    },
    tools: {
      register: definition => {
        tools.set(definition.name, definition)
        return () => undefined
      },
    },
    connection: {
      fetch: {
        register: route => {
          routes.set(route.path, route)
          return async () => undefined
        },
      },
    },
  }
  apply(ctx, {})
  return { ctx, routes, sections, contexts, tools }
}

/** 调一次接口。 */
async function call(routes, path, init) {
  const pathname = path.split('?')[0]
  const route = routes.get(pathname)
  assert.ok(route, `接口 ${pathname} 没有注册`)
  const response = await route.fetch(new Request(`http://localhost${path}`, init))
  return { response, body: await response.json() }
}

test('apply 注册了全部接口、提示词段落与工具', async () => {
  const { routes, sections, contexts, tools } = createHost()
  assert.deepEqual([...routes.keys()].sort(), [...EXPECTED].sort())
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'keyuyu:persona')
  assert.match(sections[0].text(), /刻晴/)
  assert.equal(contexts.length, 1)
  assert.equal(tools.size, 4)
  for (const route of routes.values()) {
    assert.ok(route.methods.length > 0)
    assert.ok(['buffered', 'streaming'].includes(route.requestBody))
  }
})

test('GET state 不泄露明文密钥，并报告缺失项', async () => {
  const { routes } = createHost()
  const { response, body } = await call(routes, '/api/keyuyu/state')
  assert.equal(response.status, 200)
  assert.equal(body.ok, true)
  assert.equal(body.settings.apiKey, '')
  assert.equal(body.settings.apiKeyConfigured, false)
  assert.equal(body.settings.bili.SESSDATA, '')
  assert.ok(Array.isArray(body.settings.zonePresets))
  assert.ok(body.missing.length > 0)
  assert.deepEqual(body.videos, [])
  assert.equal(body.running, false)
})

test('POST settings 保存后只回显「已配置」', async () => {
  const { routes } = createHost()
  const save = await call(routes, '/api/keyuyu/settings', {
    method: 'POST',
    body: JSON.stringify({
      apiBase: 'https://ai.example/v1',
      apiKey: 'sk-secret',
      chatModel: 'deepseek-chat',
      bili: { SESSDATA: 'sess-value', bili_jct: 'jct-value', buvid3: 'buvid-value' },
      zones: [17, 95],
      ups: [{ mid: '546195', name: '某 UP' }],
      autoTts: false,
    }),
  })
  assert.equal(save.body.ok, true)
  assert.equal(save.body.settings.apiKey, '')
  assert.equal(save.body.settings.apiKeyConfigured, true)
  assert.equal(save.body.settings.bili.SESSDATAConfigured, true)
  assert.deepEqual(save.body.settings.zones, [17, 95])
  assert.deepEqual(save.body.missing, [])

  const state = await call(routes, '/api/keyuyu/state')
  assert.equal(state.body.settings.apiKeyConfigured, true)
  assert.equal(state.body.settings.bili.bili_jctConfigured, true)
  assert.ok(!JSON.stringify(state.body).includes('sk-secret'))
  assert.ok(!JSON.stringify(state.body).includes('sess-value'))

  // 再保存一次、密钥留空：不能把已存的抹掉。
  const again = await call(routes, '/api/keyuyu/settings', {
    method: 'POST',
    body: JSON.stringify({ apiKey: '', bili: { SESSDATA: '' }, zones: [17] }),
  })
  assert.equal(again.body.settings.apiKeyConfigured, true)
  assert.equal(again.body.settings.bili.SESSDATAConfigured, true)
})

test('错误路径都是可读的中文，而不是崩栈', async () => {
  const { routes } = createHost()
  const badVideo = await call(routes, '/api/keyuyu/watch', { method: 'POST', body: JSON.stringify({ bvid: '不是BV' }) })
  assert.equal(badVideo.body.ok, false)
  assert.match(badVideo.body.error, /bvid/)

  const missingAudio = await call(routes, '/api/keyuyu/audio?bvid=BV1xx411c7mD&kind=video')
  assert.equal(missingAudio.response.status, 404)

  const badKind = await call(routes, '/api/keyuyu/audio?bvid=BV1xx411c7mD&kind=nope')
  assert.equal(badKind.response.status, 404)

  const badZone = await call(routes, '/api/keyuyu/zone?rid=0')
  assert.equal(badZone.body.ok, false)

  const emptyLibrary = await call(routes, '/api/keyuyu/video?bvid=BV1xx411c7mD')
  assert.equal(emptyLibrary.body.ok, false)
  assert.match(emptyLibrary.body.error, /鱼塘/)
})

test('POST show 把卡片写成已声明的事件类型 keyuyu/video', async () => {
  const dataDir = join(home, 'keyuyu')
  await mkdir(dataDir, { recursive: true })
  await writeFile(join(dataDir, 'library.json'), JSON.stringify({
    version: 1,
    videos: {
      BV1xx411c7mD: {
        bvid: 'BV1xx411c7mD',
        title: '测试标题',
        owner: { mid: '1', name: '某 UP' },
        counts: { danmaku: 3, comments: 2 },
        summaries: { video: '内容', highlight: '重点' },
        audio: { video: false },
      },
    },
    rounds: [],
    updatedAt: null,
  }), 'utf8')

  const appended = []
  const session = { append: (type, data) => { appended.push({ type, data }) } }
  const { routes } = createHost({ sessions: { get: id => (id === 's1' ? session : undefined) } })

  const shown = await call(routes, '/api/keyuyu/show', {
    method: 'POST',
    body: JSON.stringify({ bvid: 'BV1xx411c7mD', sessionId: 's1' }),
  })
  assert.equal(shown.body.ok, true)
  assert.equal(appended.length, 1)
  // 类型必须是声明过的那一个：读取端不认识的事件类型会让整份会话打不开。
  assert.equal(appended[0].type, 'keyuyu/video')
  assert.equal(appended[0].data.title, '测试标题')
  assert.equal(appended[0].data.owner, '某 UP')
  assert.equal(appended[0].data.danmaku, 3)
  assert.equal(appended[0].data.comments, 2)
  assert.deepEqual(appended[0].data.summaries, { video: '内容', highlight: '重点' })

  const gone = await call(routes, '/api/keyuyu/show', {
    method: 'POST',
    body: JSON.stringify({ bvid: 'BV1xx411c7mD', sessionId: 'nope' }),
  })
  assert.equal(gone.body.ok, false)
  assert.match(gone.body.error, /会话/)
})

test('浏览器半请求的每条接口都真的注册过', async () => {
  const { routes } = createHost()
  const client = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  const paths = new Set()
  for (const match of client.matchAll(/['"`](\/api\/keyuyu\/[a-z/]+)/g)) paths.add(match[1])
  assert.ok(paths.size >= 5, `浏览器半只找到 ${paths.size} 条接口`)
  for (const path of paths) assert.ok(routes.has(path), `浏览器半请求了未注册的 ${path}`)
})

test('清理测试用的临时主目录', async () => {
  await rm(home, { recursive: true, force: true })
  assert.ok(!home.includes('.dsh'))
})
