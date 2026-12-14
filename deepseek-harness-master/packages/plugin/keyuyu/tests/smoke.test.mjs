/**
 * 刻鱼鱼的离线自测：不联网、不调用真实接口，用假的 fetch 走完整条流水线。
 *
 * 覆盖：设置脱敏与「留空不改」、wbi 签名、分区列表解析、弹幕与评论解析、
 * 音轨下载、总结、鱼塘落盘，以及关掉语音合成时的行为。
 * @module @keyuyu/dsh-keyuyu/tests/smoke.test
 */

import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { BiliClient } from '../lib/host/bili.js'
import { Fisher, danmakuKey, normalizeDanmaku, stripMetaOpener } from '../lib/host/pipeline.js'
import { defaultSettings, normalizeSettings, publicSettings, saveSettings } from '../lib/host/settings.js'
import { Library } from '../lib/host/store.js'
import { KEQING_PERSONA, summaryRequest, fishingContext } from '../lib/host/prompt.js'

// 设置文件固定在 <DSH_HOME>/keyuyu/settings.json；测试把 DSH_HOME 指到临时目录，
// 绝不碰真实的 ~/.dsh。
const testHome = await mkdtemp(join(tmpdir(), 'keyuyu-home-'))
process.env.DSH_HOME = testHome
const settingsOnDisk = join(testHome, 'keyuyu', 'settings.json')

/** 一个视频详情响应。 */
const VIEW = {
  code: 0,
  data: {
    bvid: 'BV1xx411c7mD',
    aid: 123456,
    cid: 654321,
    title: '测试：三十分钟讲透一件事',
    desc: '这是一段简介。',
    duration: 1800,
    pubdate: 1700000000,
    pic: 'https://i0.hdslb.com/cover.jpg',
    owner: { mid: '42', name: '测试 UP' },
    stat: { view: 10000, danmaku: 500, reply: 120, like: 900 },
    pages: [{ cid: 654321, duration: 1800 }],
  },
}

/** 假的 B 站与 AI 接口。 */
function installFakeFetch(calls) {
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, method: init?.method ?? 'GET' })
    const json = value => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.includes('api.bilibili.com/x/web-interface/nav')) {
      return json({ code: 0, data: { wbi_img: { img_url: 'https://i0.hdslb.com/bfs/wbi/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa0.png', sub_url: 'https://i0.hdslb.com/bfs/wbi/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb1.png' } } })
    }
    if (url.includes('/x/web-interface/view')) return json(VIEW)
    if (url.includes('/x/web-interface/newlist')) {
      // 只有第一页有内容；子分区列表靠父分区条目的 tname 过滤。
      const archives = url.includes('pn=1') ? [{ ...VIEW.data, tname: '单机游戏' }] : []
      return json({ code: 0, data: { archives } })
    }
    if (url.includes('/x/space/wbi/arc/search')) {
      return json({ code: 0, data: { list: { vlist: [{ ...VIEW.data, length: '30:00' }] } } })
    }
    if (url.includes('comment.bilibili.com/654321.xml')) {
      // 故意带重复：同一条内容出现三次（含只差标点的写法），去重后应只剩两条不同内容。
      return new Response(
        '<?xml version="1.0"?><i>'
        + '<d p="1,1,25">前排</d>'
        + '<d p="2,1,25">前排！</d>'
        + '<d p="3,1,25">前排</d>'
        + '<d p="4,1,25">这段讲得好</d>'
        + '</i>',
        { status: 200 },
      )
    }
    if (url.includes('/x/v2/reply')) {
      return json({
        code: 0,
        data: {
          replies: [
            { member: { uname: '观众甲' }, content: { message: '讲得很清楚' }, like: 88, rcount: 3 },
            { member: { uname: '观众乙' }, content: { message: '结论我有不同看法' }, like: 12, rcount: 1 },
          ],
        },
      })
    }
    if (url.includes('/x/player/playurl')) {
      return json({ code: 0, data: { dash: { audio: [{ baseUrl: 'https://audio.example/stream.m4s', bandwidth: 132000, mimeType: 'audio/mp4' }] } } })
    }
    if (url === 'https://audio.example/stream.m4s') return new Response(new Uint8Array(4096), { status: 200 })
    if (url.endsWith('/chat/completions')) {
      const body = JSON.parse(String(init.body))
      const system = body.messages[0].content
      // 五类总结共用同一套硬性约束，所以按首句判类，别按词频。
      const kind = /刻鱼鱼点评/.test(system) ? '点评'
        : /写弹幕总结/.test(system) ? '弹幕总结'
          : /写评论总结/.test(system) ? '评论总结'
            : /写重点总结/.test(system) ? '重点总结'
              : '视频总结'
      return json({ choices: [{ message: { content: `${kind}：讲清楚了一件事。` } }] })
    }
    if (url.endsWith('/audio/transcriptions')) return json({ text: '这是音轨转写出来的正文。' })
    if (url.endsWith('/audio/speech')) return new Response(new Uint8Array(2048), { status: 200 })
    return new Response('not found', { status: 404 })
  }
}

/** 一套可用的设置。 */
function testSettings(dataDir) {
  return normalizeSettings({
    ...defaultSettings(),
    apiBase: 'https://ai.example/v1',
    apiKey: 'sk-test',
    bili: { SESSDATA: 'sess', bili_jct: 'jct', buvid3: 'buvid' },
    dataDir,
    autoTts: false,
    requestIntervalMs: 0,
    // 这条用例走接口识别（本地 whisper 需要真二进制与模型，见 asr-local.test）。
    asrProvider: 'api',
    limits: { perZone: 1, perUp: 1, minDurationMin: 10, maxMinutes: 90, maxVideosPerRun: 2 },
  })
}

test('设置：越界值被夹取，未知字段被丢弃，密钥与 Cookie 只报是否已填', () => {
  const settings = normalizeSettings({
    apiBase: ' https://ai.example/v1 ',
    limits: { perZone: 999, perUp: -3, maxMinutes: 0 },
    zones: [17, 17, 0, -2, '86'],
    ups: [{ mid: '123', name: '甲' }, { mid: 'abc' }],
    bili: { SESSDATA: 'x' },
  })
  assert.equal(settings.apiBase, 'https://ai.example/v1')
  assert.equal(settings.limits.perZone, 20)
  assert.equal(settings.limits.perUp, 0)
  assert.equal(settings.limits.maxMinutes, 1)
  assert.deepEqual(settings.zones, [17, 0, 86])
  assert.deepEqual(settings.ups, [{ mid: '123', name: '甲' }])
  const view = publicSettings(settings)
  assert.equal(view.apiKey, '')
  assert.equal(view.apiKeyConfigured, false)
  assert.equal(view.bili.SESSDATA, '')
  assert.equal(view.bili.SESSDATAConfigured, true)
})

test('设置：留空的密钥与 Cookie 不会被保存动作抹掉', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-settings-'))
  try {
    const base = normalizeSettings({ ...testSettings(dataDir) })
    const saved = await saveSettings(base, { apiKey: '', bili: { SESSDATA: '', bili_jct: '', buvid3: '' }, chatModel: 'deepseek-chat' })
    assert.equal(saved.apiKey, 'sk-test')
    assert.equal(saved.bili.SESSDATA, 'sess')
    const raw = JSON.parse(await readFile(settingsOnDisk, 'utf8'))
    assert.equal(raw.apiKey, 'sk-test')
    const replaced = await saveSettings(saved, { apiKey: 'sk-new', bili: { SESSDATA: 'new' } })
    assert.equal(replaced.apiKey, 'sk-new')
    assert.equal(replaced.bili.SESSDATA, 'new')
    assert.equal(replaced.bili.bili_jct, 'jct')
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('wbi 签名：请求被补上 wts 与 w_rid', async () => {
  const calls = []
  installFakeFetch(calls)
  const client = new BiliClient(testSettings(tmpdir()))
  const query = new URLSearchParams({ mid: '42', pn: '1' })
  await client.sign(query)
  assert.match(query.get('w_rid') ?? '', /^[0-9a-f]{32}$/)
  assert.ok(Number(query.get('wts')) > 0)
})

test('分区与 UP 主列表解析成内部结构', async () => {
  const calls = []
  installFakeFetch(calls)
  const client = new BiliClient(testSettings(tmpdir()))
  const zone = await client.zoneVideos(17, 5)
  assert.equal(zone.length, 1)
  assert.equal(zone[0].bvid, 'BV1xx411c7mD')
  assert.equal(zone[0].owner.name, '测试 UP')
  assert.equal(zone[0].zone, '单机游戏')
  // 父分区直接取列表。
  const parent = await client.zoneVideos(4, 5)
  assert.equal(parent.length, 1)
  // 不认识的分区号要给出可执行的中文提示。
  await assert.rejects(() => client.zoneVideos(99999, 5), /不在内置分区表/)
  const up = await client.upVideos('42', 5)
  assert.equal(up[0].duration, 1800)
})

test('整条流水线：音轨 → 文字 → 五类总结 → 落盘', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-pipeline-'))
  try {
    const calls = []
    installFakeFetch(calls)
    const settings = testSettings(dataDir)
    const library = new Library(dataDir)
    await library.load()
    const fisher = new Fisher({ getSettings: async () => settings, library })
    const record = await fisher.watchVideo('BV1xx411c7mD', { zone: 17 })

    assert.equal(record.status, 'done')
    assert.equal(record.title, '测试：三十分钟讲透一件事')
    assert.match(record.summaries.video, /视频总结/)
    assert.match(record.summaries.danmaku, /弹幕总结/)
    assert.match(record.summaries.comment, /评论总结/)
    assert.match(record.summaries.highlight, /重点总结/)
    // 点评排在最后生成，读的是上面四类写完之后的结果。
    assert.match(record.summaries.review, /点评/)
    assert.equal(record.counts.danmaku, 4)
    // 「前排」「前排！」「前排」指纹相同，只留一条；加上「这段讲得好」共两条。
    assert.equal(record.counts.danmakuUnique, 2)
    // 默认翻 3 页热评，每页 2 条。
    assert.equal(record.counts.comments, 6)
    assert.ok(record.transcriptChars > 0)
    assert.deepEqual(record.audio, {})

    const onDisk = JSON.parse(await readFile(join(dataDir, 'library.json'), 'utf8'))
    assert.ok(onDisk.videos.BV1xx411c7mD)
    const brief = Library.brief(onDisk.videos.BV1xx411c7mD)
    assert.equal(brief.has.video, true)
    assert.equal(brief.has.review, true)
    assert.equal(brief.status, 'done')
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('五类总结：视频 / 弹幕 / 评论并发写，重点与点评排在后面', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-parallel-'))
  try {
    const calls = []
    installFakeFetch(calls)
    const settings = { ...testSettings(dataDir), autoTts: false }
    const library = new Library(dataDir)
    await library.load()
    let active = 0
    let peak = 0
    const order = []
    /** 按系统提示词判类，和假接口里的判法一致。 */
    const kindOf = system => (/刻鱼鱼点评/.test(system) ? 'review'
      : /写弹幕总结/.test(system) ? 'danmaku'
        : /写评论总结/.test(system) ? 'comment'
          : /写重点总结/.test(system) ? 'highlight'
            : 'video')
    const fisher = new Fisher({
      getSettings: async () => settings,
      library,
      summarize: async request => {
        const kind = kindOf(request.system)
        active += 1
        peak = Math.max(peak, active)
        order.push(kind)
        await new Promise(resolve => { setTimeout(resolve, 20) })
        active -= 1
        return `${kind}：并发写好了。`
      },
    })
    const record = await fisher.watchVideo('BV1xx411c7mD')
    // 三类无依赖的总结必须同时在跑（原来是串行五次请求）。
    assert.equal(peak, 3)
    assert.deepEqual(order.slice(0, 3).sort(), ['comment', 'danmaku', 'video'])
    // 重点拿到视频总结当基准，点评永远最后。
    assert.ok(order.indexOf('highlight') >= 3)
    assert.equal(order.at(-1), 'review')
    assert.match(record.summaries.highlight, /highlight/)
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('语音复用：同一段文字再跑一次不再请求合成', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-tts-cache-'))
  try {
    const calls = []
    installFakeFetch(calls)
    const settings = { ...testSettings(dataDir), autoTts: true }
    const library = new Library(dataDir)
    await library.load()
    const fisher = new Fisher({ getSettings: async () => settings, library })
    const speechCalls = () => calls.filter(call => call.url.endsWith('/audio/speech')).length

    const first = await fisher.watchVideo('BV1xx411c7mD')
    assert.equal(speechCalls(), 1, '默认只合「点评」，第一次要合一次')
    assert.equal(first.audio.review, '/api/keyuyu/audio?bvid=BV1xx411c7mD&kind=review')
    assert.ok(library.hasAudio('BV1xx411c7mD', 'review'))

    // 文字没变：直接复用文件，不再打合成接口。
    const second = await fisher.watchVideo('BV1xx411c7mD')
    assert.equal(speechCalls(), 1, '第二次不该再合成')
    assert.equal(second.audio.review, first.audio.review)
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('语音合成与「重点 / 点评」并行：写点评时前面的音已经在合', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-tts-pipeline-'))
  try {
    const calls = []
    installFakeFetch(calls)
    const original = globalThis.fetch
    let firstSpeechAt
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.url
      if (url.endsWith('/audio/speech') && firstSpeechAt === undefined) firstSpeechAt = Date.now()
      return original(input, init)
    }
    const settings = { ...testSettings(dataDir), autoTts: true, ttsKinds: 'all' }
    const library = new Library(dataDir)
    await library.load()
    let reviewDoneAt
    const kindOf = system => (/刻鱼鱼点评/.test(system) ? 'review'
      : /写弹幕总结/.test(system) ? 'danmaku'
        : /写评论总结/.test(system) ? 'comment'
          : /写重点总结/.test(system) ? 'highlight'
            : 'video')
    const fisher = new Fisher({
      getSettings: async () => settings,
      library,
      summarize: async request => {
        const kind = kindOf(request.system)
        await new Promise(resolve => { setTimeout(resolve, kind === 'review' ? 200 : 10) })
        if (kind === 'review') reviewDoneAt = Date.now()
        return `${kind} 正文`
      },
    })
    await fisher.watchVideo('BV1xx411c7mD')
    assert.ok(firstSpeechAt !== undefined, '应当有合成请求')
    assert.ok(reviewDoneAt !== undefined)
    // 前面的三类总结一写完就开始合成，不等点评。
    assert.ok(firstSpeechAt < reviewDoneAt, '合成应当在点评写完之前就开始')
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('转写缓存：同一个视频重看不再重新识别', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-transcript-'))
  try {
    const calls = []
    installFakeFetch(calls)
    const settings = { ...testSettings(dataDir), autoTts: false }
    const library = new Library(dataDir)
    await library.load()
    const fisher = new Fisher({ getSettings: async () => settings, library })
    const asrCalls = () => calls.filter(call => call.url.endsWith('/audio/transcriptions')).length

    await fisher.watchVideo('BV1xx411c7mD')
    assert.equal(asrCalls(), 1, '第一次要真识别')
    await fisher.watchVideo('BV1xx411c7mD')
    assert.equal(asrCalls(), 1, '第二次应当复用转写缓存，不再识别')
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('删除：记录与音频文件一起清掉', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-delete-'))
  try {
    const library = new Library(dataDir)
    await library.load()
    const wav = new Uint8Array(64)
    wav.set([0x52, 0x49, 0x46, 0x46], 0)
    wav.set([0x57, 0x41, 0x56, 0x45], 8)
    await library.saveAudio('BV1xx411c7mD', 'review', wav)
    await library.upsert('BV1xx411c7mD', {
      title: '要删掉的一条',
      summaries: { review: '正文' },
      audio: { review: '/api/keyuyu/audio?bvid=BV1xx411c7mD&kind=review' },
    })
    assert.equal(library.hasAudio('BV1xx411c7mD', 'review'), true)

    assert.equal(await library.remove('BV1xx411c7mD'), true)
    assert.equal(library.get('BV1xx411c7mD'), undefined)
    assert.equal(library.hasAudio('BV1xx411c7mD', 'review'), false)
    // 再删一次就是 false，不会报错。
    assert.equal(await library.remove('BV1xx411c7mD'), false)
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('视频内容：开头那句元信息会被剥掉，正常开头不动', () => {
  const meta = '这期视频是 UP 主「切片快剪手」的直播切片，时长约 42 分钟。正片里他先讲了怎么选鱼。'
  assert.equal(stripMetaOpener(meta), '正片里他先讲了怎么选鱼。')
  // 同样以「这期视频是」开头，但没有元信息，就不该动。
  const normal = '这期视频是把「苟住」当成策略来论证的。后面他用三个例子说明。'
  assert.equal(stripMetaOpener(normal), normal)
  // 只提到「UP 主对着镜头讲话」是内容描述，不是元信息，不能删。
  const content = '这期视频是 UP 主对着镜头讲话，穿插吃外卖的画面，主要回应三件事。后面……'
  assert.equal(stripMetaOpener(content), content)
  assert.equal(stripMetaOpener(''), '')
})

test('提示词：刻晴设定与素材请求成型', () => {
  assert.ok(KEQING_PERSONA.includes('刻晴'))
  assert.ok(KEQING_PERSONA.includes('玉衡星'))
  const request = summaryRequest('danmaku', {
    title: '标题',
    owner: 'UP',
    duration: 600,
    desc: '',
    transcript: '',
    danmaku: ['前排', '笑死'],
    comments: [],
  })
  assert.match(request.user, /前排/)
  assert.match(request.system, /弹幕/)
  // 三道硬性约束必须写进每一类总结。
  assert.match(request.system, /（音）/)
  assert.match(request.system, /（刷屏）/)
  assert.match(request.system, /矛盾/)
  // 「重点」拿到视频总结作事实基准，避免两份总结写出矛盾数字。
  const highlight = summaryRequest('highlight', {
    title: '标题',
    owner: 'UP',
    duration: 600,
    desc: '',
    transcript: '转写正文',
    danmaku: [],
    comments: [],
    reference: '已确认：8G 显存跑普通模型。',
  })
  assert.match(highlight.user, /已确认的视频总结/)
  assert.match(highlight.user, /8G 显存跑普通模型/)
  const context = fishingContext({ settings: normalizeSettings({ zones: [17], ups: [{ mid: '1', name: '甲' }] }), library: { list: () => [] } })
  assert.match(context, /17/)
  assert.match(context, /甲/)
})

test('弹幕清洗：刷屏被压缩、超长被截断、重复被去重', () => {
  const spam = '？'.repeat(300)
  const repeat = '哈哈哈'.repeat(40)
  assert.equal(normalizeDanmaku(spam), '？？？…')
  assert.ok(normalizeDanmaku(repeat).length <= 61)
  assert.equal(normalizeDanmaku('  前排  '), '前排')
  assert.equal(normalizeDanmaku('   '), '')
  // 截断：长文本不超过 61 个字符（60 + 省略号）
  assert.ok(normalizeDanmaku('字'.repeat(200)).length <= 61)
})

test('弹幕去重：只差标点、空格、大小写的同一条内容只算一次', () => {
  // 「速度呢」「速度呢？」「速度呢！」「速度 呢」指纹相同。
  const keys = ['速度呢', '速度呢？', '速度呢！', '速度 呢', '快吗'].map(danmakuKey)
  assert.equal(keys[0], keys[1])
  assert.equal(keys[0], keys[2])
  assert.equal(keys[0], keys[3])
  assert.notEqual(keys[0], keys[4])
  // 纯标点会归一成空指纹，但仍保留第一条作为代表。
  assert.equal(danmakuKey('？？？？'), '')
  assert.equal(danmakuKey('哈哈哈'), '哈哈哈')
})
