/**
 * 刻鱼鱼设置页的渲染自测：把 lib/client.js 当作浏览器 bundle 加载，
 * 用真 React 服务端渲染一遍，确认页面结构与关键文案都在。
 *
 * 需要 D:\刻鱼鱼\.dev-deps 里的 react（仅测试用，不进入插件）。
 * @module @keyuyu/dsh-keyuyu/tests/client-render.test
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'

const devRequire = createRequire('D:/刻鱼鱼/.dev-deps/package.json')
const React = devRequire('react')
const { renderToStaticMarkup } = devRequire('react-dom/server')

/**
 * 浏览器一定有的定时器，测试里换成可控版：定时器不会自己跑，
 * 用例想模拟「服务后来才出现」时手动 flush 一次。
 * @returns 定时器桩与还有几个定时器挂着。
 */
function createTimers() {
  const pending = new Map()
  let nextId = 1
  return {
    setInterval(callback) {
      const id = nextId++
      pending.set(id, callback)
      return id
    },
    clearInterval(id) {
      pending.delete(id)
    },
    /** 触发一轮还挂着的定时器。 */
    flush() {
      for (const [id, callback] of [...pending]) if (pending.has(id)) callback()
    },
    get count() {
      return pending.size
    },
  }
}

/** 载入 bundle，取出 { id, factory } 与插件导出。 */
async function loadBundle() {
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  const timers = createTimers()
  let registration
  const sandbox = {
    window: { __ModuleLoader__: { load: value => { registration = value } } },
    console,
    setTimeout,
    clearTimeout,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    fetch: async () => ({ ok: true, json: async () => ({ ok: true }) }),
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.ok(registration, 'bundle 没有调用 window.__ModuleLoader__.load')
  assert.equal(registration.id, '@keyuyu/dsh-keyuyu')
  const requireFn = specifier => {
    if (specifier === 'react') return React
    throw new Error(`测试里没有这个模块：${specifier}`)
  }
  const exported = registration.factory(requireFn)
  return { exported, registration, timers }
}

/** 一份完整的 state 快照（形状与 /api/keyuyu/state 一致）。 */
function presetState() {
  return {
    settings: {
      apiBase: 'https://ai.example/v1',
      apiKey: '',
      apiKeyConfigured: true,
      chatModel: 'deepseek-chat',
      asrBase: '',
      asrModel: 'whisper-1',
      asrLanguage: 'zh',
      asrProvider: 'local',
      whisperModel: 'small-q5_1',
      ttsBase: '',
      ttsModel: 'tts-1',
      ttsVoice: 'alloy',
      ttsSpeed: 1,
      bili: { SESSDATA: '', bili_jct: '', buvid3: '', SESSDATAConfigured: true, bili_jctConfigured: true, buvid3Configured: false },
      zones: [17, 95],
      ups: [{ mid: '546195', name: '某 UP' }],
      limits: { perZone: 2, perUp: 1, minDurationMin: 10, maxMinutes: 90, maxVideosPerRun: 6 },
      autoTts: true,
      personaEnabled: true,
      ffmpegPath: '',
      dataDir: 'C:/Users/x/.dsh/keyuyu',
      requestIntervalMs: 1200,
      zonePresets: [{ rid: 17, name: '单机游戏' }, { rid: 95, name: '数码' }],
    },
    missing: [],
    running: false,
    videos: [
      {
        bvid: 'BV1xx411c7mD',
        title: '测试标题',
        owner: { mid: '1', name: '某 UP' },
        duration: 1800,
        pubdate: 1700000000,
        status: 'done',
        counts: { danmaku: 12, comments: 6 },
        has: { video: true, danmaku: true, comment: true, highlight: true },
        audio: { video: true, danmaku: false, comment: false, highlight: false },
      },
    ],
    rounds: [{ at: '2026-10-27T10:00:00.000Z', count: 1, summary: '综述' }],
    events: [{ at: '2026-10-27T10:00:00.000Z', message: '开始看 BV1xx411c7mD', bvid: 'BV1xx411c7mD' }],
  }
}

test('客户端 bundle：注册进设置分区并带 slots 依赖', async () => {
  const { exported } = await loadBundle()
  assert.equal(typeof exported.apply, 'function')
  // bundle 在 vm 的另一个 realm 里运行，数组原型不同，比较内容即可。
  assert.equal(Array.from(exported.inject).join(','), 'slots')

  let captured
  const ctx = {
    // 没有右侧面板：apply 必须照常把设置页注册上。
    get: () => undefined,
    effect: () => {},
    slots: {
      inject(name, callback) {
        if (name === 'settings.section') callback()
      },
      register(options, Component) {
        captured = { options, Component }
        return () => {}
      },
    },
  }
  exported.apply(ctx)
  assert.ok(captured, '没有注册 settings.section')
  assert.equal(captured.options.id, 'keyuyu')
  assert.equal(captured.options.order, 90)
  assert.equal(captured.options.label, '刻鱼鱼')
})

test('客户端 bundle：设置页只放配置，鱼塘在左侧与对话里', async () => {
  const { exported } = await loadBundle()
  let captured
  exported.apply({
    get: () => undefined,
    effect: () => {},
    slots: {
      inject: (name, callback) => {
        if (name === 'settings.section') callback()
      },
      register: (options, Component) => {
        if (options.name === 'settings.section') captured = { options, Component }
        return () => {}
      },
    },
  })
  const html = renderToStaticMarkup(React.createElement(captured.Component, { preset: presetState() }))
  for (const expected of ['刻鱼鱼', '接口地址', '接口密钥', 'SESSDATA', 'bili_jct', 'buvid3', '订阅分区', '订阅 UP 主', '怎么养']) {
    assert.ok(html.includes(expected), `设置页缺少「${expected}」`)
  }
  assert.ok(html.includes('value="https://ai.example/v1"'), '接口地址没有回填')
  assert.ok(!html.includes('sk-test'), '页面不应出现明文密钥')
  // 鱼塘搬到右侧之后，设置页不再直接列视频。
  assert.ok(!html.includes('开渔一轮'), '设置页不该再有开渔按钮')
  assert.ok(!html.includes('测试标题'), '设置页不该再列视频')
})

test('客户端 bundle：右侧面板服务晚于插件激活，出现后自动接上鱼塘', async () => {
  const { exported, timers } = await loadBundle()
  const tabs = []
  let services
  exported.apply({
    // 激活时服务还没起来，之后才出现——这正是 7.1 那个坑。
    get: name => (services === undefined ? undefined : services[name]),
    // ctx.effect 会立刻执行回调，返回值是清理函数。
    effect: callback => { callback() },
    slots: { inject: () => {}, register: () => () => {} },
  })
  assert.equal(tabs.length, 0, '服务没到时不该注册任何面板')
  assert.ok(timers.count > 0, '服务没到时应当挂着重试定时器')

  services = {
    sidebarRightTabs: { register: options => { tabs.push(options); return () => {} } },
    sidebarRight: { openTab: () => {}, openResource: () => {} },
  }
  timers.flush()
  assert.equal(tabs.length, 1, '服务出现后应当注册鱼塘面板')
  assert.equal(tabs[0].kind, 'keyuyu-pond')
})

test('对话卡片：只认声明过的 keyuyu/video 事件', async () => {
  const { exported } = await loadBundle()
  const { videoNodeDefinition } = exported.__test
  const matched = videoNodeDefinition.match({ type: 'keyuyu/video', seq: 3, data: { bvid: 'BV1xx411c7mD' } })
  assert.equal(matched.id, 'BV1xx411c7mD')
  assert.equal(matched.role, 'start')
  // 没有 bvid 的事件画不出卡片；别的类型一律不接。
  assert.equal(videoNodeDefinition.match({ type: 'keyuyu/video', data: {} }), null)
  assert.equal(videoNodeDefinition.match({ type: 'plugin:keyuyu/video', data: { bvid: 'BV1xx' } }), null)
})

test('对话卡片：事件快照只有标题时照样画，鱼塘记录形状也认', async () => {
  const { exported } = await loadBundle()
  const Node = exported.__test.KeyuyuVideoNode
  // 点条目那一刻写进去的快照：视频还在看，四类总结都还空着。
  const snapshot = { bvid: 'BV1aa', title: '甲的标题', owner: '某 UP', danmaku: 0, comments: 0, summaries: {}, audio: {} }
  const plain = renderToStaticMarkup(React.createElement(Node, { data: snapshot }))
  assert.ok(plain.includes('刻鱼鱼 · 甲的标题'), '卡片没有标题')
  assert.ok(plain.includes('某 UP · 弹幕 0 条 · 评论 0 条'), '卡片没有 UP 主与计数')

  // 鱼塘记录：owner 是对象、计数在 counts 里、带 status。
  const record = {
    bvid: 'BV1aa',
    title: '甲的标题',
    owner: { mid: '1', name: '某 UP' },
    duration: 1687,
    counts: { danmaku: 1060, comments: 60 },
    status: 'done',
    summaries: { review: '我的看法', video: '正文', highlight: '重点' },
    audio: { video: false },
  }
  const full = renderToStaticMarkup(React.createElement(Node, { data: record }))
  assert.ok(full.includes('弹幕 1060 条 · 评论 60 条'), '记录形状没归一')
  assert.ok(full.includes('28 分 07 秒'), '卡片头部缺视频总时长')
  assert.ok(full.includes('刻鱼鱼点评') && full.includes('我的看法'), '缺刻鱼鱼点评')
  assert.ok(full.includes('正文') && full.includes('重点'), '四类总结没渲染')
  assert.ok(!full.includes('还在看'), '看完的视频不该显示「还在看」')
})

test('主区域只展开选中的那条，其余折成一行', async () => {
  const { exported } = await loadBundle()
  const Node = exported.__test.KeyuyuVideoNode
  const { selection } = exported.__test
  const record = {
    bvid: 'BV1aa',
    title: '甲视频',
    owner: { name: '某 UP' },
    duration: 600,
    status: 'done',
    summaries: { video: '正文' },
    audio: {},
  }
  selection.set('BV1bb')
  const folded = renderToStaticMarkup(React.createElement(Node, { data: record }))
  assert.ok(folded.includes('点开看这条'), '没选中的那张应当折起来')
  assert.ok(!folded.includes('正文'), '折起来时不该渲染全文')

  selection.set('BV1aa')
  const opened = renderToStaticMarkup(React.createElement(Node, { data: record }))
  assert.ok(opened.includes('正文'), '选中的那张要展开')
  assert.ok(!opened.includes('点开看这条'))
})

test('品牌：侧边栏用刻鱼鱼自己的头像', async () => {
  const { exported } = await loadBundle()
  const html = renderToStaticMarkup(React.createElement(exported.__test.KeyuyuMark))
  assert.ok(html.includes('<img'), '品牌位应当是图片')
  // 头像是内联的 data URL：旧宿主（没有 /api/keyuyu/logo）也能出图。
  assert.ok(html.includes('data:image/png;base64'), '头像应当内联进 bundle')
})

/** 右侧鱼塘用的两日快照（时间取 UTC 凌晨，落到本地仍是同一天）。 */
function pondState() {
  const state = presetState()
  state.videos = [
    { ...state.videos[0], bvid: 'BV1aa', title: '甲视频', createdAt: '2026-10-27T02:00:00.000Z' },
    { ...state.videos[0], bvid: 'BV1bb', title: '乙视频', createdAt: '2026-10-27T03:00:00.000Z' },
    { ...state.videos[0], bvid: 'BV1cc', title: '丙视频', createdAt: '2026-10-26T02:00:00.000Z' },
  ]
  return state
}

test('右侧鱼塘：按天分组渲染，并带回开渔与看指定视频', async () => {
  const { exported } = await loadBundle()
  const Pond = exported.__test.PondBody
  const html = renderToStaticMarkup(React.createElement(Pond, { preset: pondState() }))
  // 两天各一个分组标题，且按传入顺序（新的在前）。
  const first = html.indexOf('2026 年 10 月 27 日')
  const second = html.indexOf('2026 年 10 月 26 日')
  assert.ok(first >= 0 && second >= 0, '缺少按天分组的日期标题')
  assert.ok(first < second, '分组顺序应按抓取时间倒序')
  assert.ok(html.includes('2 个视频'), '缺少当天条数')
  for (const expected of ['甲视频', '乙视频', '丙视频', '开渔一轮', '看这个', 'BV 号 / 视频链接']) {
    assert.ok(html.includes(expected), `鱼塘缺少「${expected}」`)
  }
})

test('右侧鱼塘：选中某条时先渲染详情区，没选中不渲染', async () => {
  const { exported } = await loadBundle()
  const Pond = exported.__test.PondBody
  const plain = renderToStaticMarkup(React.createElement(Pond, { preset: pondState() }))
  assert.ok(!plain.includes('正在读取…'), '没选中时不该出现详情占位')

  const withSelection = renderToStaticMarkup(React.createElement(Pond, { preset: pondState(), selected: 'BV1aa' }))
  assert.ok(withSelection.includes('正在读取…'), '选中某条后应当渲染详情区（SSR 下是读取占位）')
})

test('左侧鱼塘：日期当文件夹，当天默认展开，其余收起', async () => {
  const { exported } = await loadBundle()
  const Browser = exported.__test.PondBrowser
  const now = new Date()
  const todayIso = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 3).toISOString()
  const yesterdayIso = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 3).toISOString()
  const state = pondState()
  state.videos = [
    { ...state.videos[0], bvid: 'BV1aa', title: '今天的视频', createdAt: todayIso },
    { ...state.videos[0], bvid: 'BV1bb', title: '昨天的视频', createdAt: yesterdayIso },
  ]
  const html = renderToStaticMarkup(React.createElement(Browser, { preset: state }))

  const todayLabel = exported.__test.dayLabel({ createdAt: todayIso })
  const yesterdayLabel = exported.__test.dayLabel({ createdAt: yesterdayIso })
  assert.ok(html.includes(todayLabel), '缺少今天的文件夹')
  assert.ok(html.includes(yesterdayLabel), '缺少昨天的文件夹')
  assert.ok(html.includes('今天的视频'), '当天文件夹应当展开并列出条目')
  assert.ok(!html.includes('昨天的视频'), '非当天文件夹应默认收起')
  for (const expected of ['鱼塘', '搜索标题或 UP 主', '新会话']) {
    assert.ok(html.includes(expected), `左侧鱼塘缺少「${expected}」`)
  }
})

test('按天分组的纯函数：取不到时间就归到「未知日期」', async () => {
  const { exported } = await loadBundle()
  const { groupByDay, dayLabel } = exported.__test
  const groups = groupByDay([
    { bvid: 'a', createdAt: '2026-10-27T01:00:00.000Z' },
    { bvid: 'b', createdAt: '2026-10-27T02:00:00.000Z' },
    { bvid: 'c' },
  ])
  assert.equal(groups.length, 2)
  assert.equal(groups[0].items.length, 2)
  assert.equal(groups[1].day, '未知日期')
  assert.equal(dayLabel({ pubdate: 1761552000 }), dayLabel({ createdAt: new Date(1761552000 * 1000).toISOString() }))
})
