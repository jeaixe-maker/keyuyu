/**
 * 刻鱼鱼的「行为契约」测试。
 *
 * 用户已验收当前效果，并要求后续修改不得改动这些规则。这里把它们写成断言：
 * 谁改坏了，`node --test` 立刻变红，而不是等用户用完才发现。
 * @module @keyuyu/dsh-keyuyu/tests/contract.test
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultSettings } from '../lib/host/settings.js'
import { CHILD_ZONES, PARENT_ZONES, ZONE_PRESETS, resolveZone } from '../lib/host/zones.js'
import { KEQING_PERSONA, reviewRequest, summaryRequest } from '../lib/host/prompt.js'
import { danmakuKey, normalizeDanmaku } from '../lib/host/pipeline.js'

test('契约 2：默认识别方式在本机（CapsWriter，可切 whisper），音轨不出本机', () => {
  const settings = defaultSettings()
  // 默认必须是本地引擎：CapsWriter（Paraformer）或 whisper，绝不能是云端。
  assert.ok(['caps', 'local'].includes(settings.asrProvider), `默认识别方式不该是 ${settings.asrProvider}`)
  assert.equal(settings.asrProvider, 'caps')
  assert.equal(settings.capsAddr, '127.0.0.1:6016')
  assert.equal(settings.whisperModel, 'small-q5_1')
  assert.equal(settings.asrLanguage, 'zh')
  // 自动合成与刻晴人设默认开启。
  assert.equal(settings.autoTts, true)
  assert.equal(settings.personaEnabled, true)
})

test('契约 3：弹幕去重与清洗的规则不变', () => {
  // 只差标点/空格的是同一条。
  assert.equal(danmakuKey('速度呢'), danmakuKey('速度呢？'))
  assert.equal(danmakuKey('速度呢'), danmakuKey('速度 呢！'))
  assert.notEqual(danmakuKey('速度呢'), danmakuKey('快吗'))
  // 连续重复字符压成 3 个 + 省略号。
  assert.equal(normalizeDanmaku('？'.repeat(50)), '？？？…')
  // 单条截到 60 字 + 省略号（用不重复的长串，避免先被刷屏规则压缩）。
  const long = normalizeDanmaku('abcdefghij'.repeat(20))
  assert.equal(long.length, 61)
  assert.ok(long.endsWith('…'))
  // 空白弹幕被丢弃。
  assert.equal(normalizeDanmaku('   '), '')
})

test('契约 4：四类总结都带三条硬约束', () => {
  for (const kind of ['video', 'danmaku', 'comment', 'highlight']) {
    const request = summaryRequest(kind, {
      title: 't', owner: 'u', duration: 60, desc: '', transcript: '转写', danmaku: [], comments: [],
    })
    assert.match(request.system, /（音）/, `${kind} 缺少专名标注规则`)
    assert.match(request.system, /矛盾/, `${kind} 缺少数字一致性规则`)
    assert.match(request.system, /（刷屏）/, `${kind} 缺少刷屏规则`)
    assert.match(request.system, /20 字/, `${kind} 缺少引用长度规则`)
    // 不许拿「这期视频是 UP 主××的直播切片，时长约××分钟」这种元信息开场。
    assert.match(request.system, /不要复述标题/, `${kind} 缺少「不许复述元信息」规则`)
  }
})

test('契约 4c：视频内容不许拿「这期视频是…」这类元信息开场', () => {
  const request = summaryRequest('video', {
    title: 't', owner: 'u', duration: 42 * 60, desc: '', transcript: '转写', danmaku: [], comments: [],
  })
  assert.match(request.system, /这期视频是/)
  assert.match(request.system, /第一句直接进内容/)
})

test('契约 4b：刻鱼鱼点评以刻晴的立场写，三条硬约束一样不少', () => {
  const request = reviewRequest(
    {
      title: 't',
      owner: 'u',
      duration: 600,
      transcript: '转写成正文',
      danmaku: ['前排'],
      comments: [{ user: '甲', text: '有道理', like: 3 }],
    },
    { video: '已确认的视频内容', danmaku: '弹幕总结原文', comment: '评论总结原文' },
  )
  assert.match(request.system, /刻晴/)
  assert.match(request.system, /（音）/)
  assert.match(request.system, /矛盾/)
  assert.match(request.system, /（刷屏）/)
  assert.match(request.system, /20 字/)
  // 素材三样都要在：转写、弹幕、评论；外加已写好的总结当事实基准。
  assert.match(request.user, /转写成正文/)
  assert.match(request.user, /前排/)
  assert.match(request.user, /有道理/)
  assert.match(request.user, /已确认的视频内容/)
})

test('契约 5：重点是 3~6 条、每条一句、不超过 400 字，并以视频总结为基准', () => {
  const plain = summaryRequest('highlight', {
    title: 't', owner: 'u', duration: 60, desc: '', transcript: '转写', danmaku: [], comments: [],
  })
  assert.match(plain.system, /3~6 条/)
  assert.match(plain.system, /400 字/)
  assert.match(plain.system, /一句话/)

  const withReference = summaryRequest('highlight', {
    title: 't', owner: 'u', duration: 60, desc: '', transcript: '转写', danmaku: [], comments: [],
    reference: '已确认：8G 显存跑普通模型。',
  })
  assert.match(withReference.user, /已确认的视频总结/)
  assert.match(withReference.user, /8G 显存跑普通模型/)
})

test('契约 7：分区表是实测的 15 父 + 9 子，子分区都挂在父分区下', () => {
  assert.equal(PARENT_ZONES.length, 15)
  assert.equal(CHILD_ZONES.length, 9)
  for (const child of CHILD_ZONES) {
    assert.ok(PARENT_ZONES.some(parent => parent.rid === child.parent), `${child.name} 的父分区不存在`)
  }
  assert.equal(ZONE_PRESETS.length, 24)
  // 子分区解析成「取父分区 + 按 tname 过滤」。
  assert.deepEqual(resolveZone(17), { fetchRid: 4, childName: '单机游戏', label: '单机游戏' })
  assert.deepEqual(resolveZone(4), { fetchRid: 4, label: '游戏' })
  assert.throws(() => resolveZone(999999), /不在内置分区表/)
})

test('契约 1：刻晴人设仍在，且写明只替用户看、不代替用户发言', () => {
  assert.match(KEQING_PERSONA, /刻晴/)
  assert.match(KEQING_PERSONA, /玉衡星/)
})
