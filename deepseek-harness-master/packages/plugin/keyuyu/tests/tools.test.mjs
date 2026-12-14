/**
 * 刻鱼鱼工具定义的自测：形状、参数 schema、以及返回值必须能无损序列化。
 *
 * 宿主工具执行器会拒绝带 undefined 的返回值（"value is not lossless JSON"），
 * 这里用同一条标准检查每个工具的静态返回。
 * @module @keyuyu/dsh-keyuyu/tests/tools.test
 */

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { registerTools } from '../lib/host/tools.js'
import { Library } from '../lib/host/store.js'
import { normalizeSettings } from '../lib/host/settings.js'

/** 收集注册的工具，模拟 ctx.tools.register。 */
function collect() {
  const tools = new Map()
  const ctx = {
    tools: {
      register(definition) {
        tools.set(definition.name, definition)
        return () => { tools.delete(definition.name) }
      },
    },
  }
  return { ctx, tools }
}

/** 无损 JSON 检查：往返后必须完全相等，且不含 undefined/函数。 */
function assertLossless(value) {
  const text = JSON.stringify(value)
  assert.equal(typeof text, 'string')
  assert.deepEqual(JSON.parse(text), value)
}

/** 一个假宿主。 */
function fakeHost(dataDir) {
  const settings = normalizeSettings({ dataDir, bili: { SESSDATA: 'x', bili_jct: 'y', buvid3: 'z' }, apiBase: 'https://ai.example/v1', apiKey: 'k' })
  const library = new Library(dataDir)
  return {
    settings,
    library,
    fisher: { running: false },
    whenReady: async () => undefined,
    state: () => ({
      settings,
      missing: [],
      running: false,
      videos: [{ bvid: 'BV1xx411c7mD', title: '标题', owner: { name: 'UP' }, duration: 60, status: 'done' }],
      rounds: [],
      events: [],
      lastError: undefined,
    }),
    video: () => undefined,
  }
}

test('四个工具都注册了，且参数是合法的 JSON Schema', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-tools-'))
  try {
    const { ctx, tools } = collect()
    registerTools(ctx, fakeHost(dataDir))
    assert.deepEqual([...tools.keys()].sort(), ['keyuyu_fish', 'keyuyu_state', 'keyuyu_summaries', 'keyuyu_watch'])
    for (const definition of tools.values()) {
      assert.equal(typeof definition.description, 'string')
      assert.ok(definition.description.length > 10)
      assert.equal(definition.parameters.type, 'object')
      assert.equal(typeof definition.output.render, 'function')
      assert.equal(typeof definition.execute, 'function')
    }
    assert.deepEqual(tools.get('keyuyu_watch').parameters.required, ['bvid'])
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('keyuyu_state 与 keyuyu_summaries 的返回值可无损序列化', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-tools-'))
  try {
    const { ctx, tools } = collect()
    const host = fakeHost(dataDir)
    await host.library.load()
    registerTools(ctx, host)

    const state = await tools.get('keyuyu_state').execute({}, {})
    assert.match(state.report, /订阅分区/)
    assertLossless(state)

    const empty = await tools.get('keyuyu_summaries').execute({}, {})
    assert.match(empty.report, /鱼塘还是空的/)
    assertLossless(empty)

    await host.library.upsert('BV1xx411c7mD', {
      title: '标题', owner: { name: 'UP' }, duration: 60, status: 'done',
      summaries: { video: '视频总结', danmaku: '弹幕总结' },
      audio: { video: '/api/keyuyu/audio?bvid=BV1xx411c7mD&kind=video' },
      warnings: ['一次提醒'],
    })
    const read = await tools.get('keyuyu_summaries').execute({}, {})
    assert.match(read.report, /视频总结/)
    assert.match(read.report, /弹幕总结/)
    assert.match(read.report, /已合成语音/)
    assertLossless(read)
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('keyuyu_watch 认不出 BV 号时给中文提示，不抛异常', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-tools-'))
  try {
    const { ctx, tools } = collect()
    registerTools(ctx, fakeHost(dataDir))
    const result = await tools.get('keyuyu_watch').execute({ bvid: '这不是 BV 号' }, {})
    assert.match(result.report, /BV 号/)
    assertLossless(result)
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})
