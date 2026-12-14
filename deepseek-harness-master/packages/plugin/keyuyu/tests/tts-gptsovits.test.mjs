/**
 * GPT-SoVITS 合成通路：请求体、切块、清洗、wav 拼接与错误处理。
 * @module @keyuyu/dsh-keyuyu/tests/tts-gptsovits.test
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { concatWav, normalizeBases, sanitizeForTts, splitForTts, synthesizeGptsovits } from '../lib/host/tts-gptsovits.js'

/** 造一个最小的合法 wav（32k/16bit/单声道，data 段填同一个字节）。 */
function fakeWav(samples = 100, marker = 0) {
  const pcm = Buffer.alloc(samples * 2, marker)
  const out = Buffer.alloc(44 + pcm.length)
  out.write('RIFF', 0, 'ascii')
  out.writeUInt32LE(out.length - 8, 4)
  out.write('WAVE', 8, 'ascii')
  out.write('fmt ', 12, 'ascii')
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(1, 22)
  out.writeUInt32LE(32000, 24)
  out.writeUInt32LE(64000, 28)
  out.writeUInt16LE(2, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36, 'ascii')
  out.writeUInt32LE(pcm.length, 40)
  pcm.copy(out, 44)
  return new Uint8Array(out.buffer, out.byteOffset, out.length)
}

test('短文本：一个请求，请求体字段正确，直接拿回 wav', async () => {
  let captured
  const bytes = await synthesizeGptsovits({
    base: 'http://127.0.0.1:9880/',
    text: '你好，刻晴。',
    refAudioPath: 'D:/ref.wav',
    promptText: '一二三。',
    language: 'zh',
    fetchImpl: async (url, init) => {
      captured = { url, init }
      return new Response(fakeWav(), { status: 200 })
    },
  })
  assert.equal(captured.url, 'http://127.0.0.1:9880/')
  assert.equal(captured.init.method, 'POST')
  assert.deepEqual(JSON.parse(captured.init.body), {
    refer_wav_path: 'D:/ref.wav',
    prompt_text: '一二三。',
    prompt_language: 'zh',
    text: '你好，刻晴。',
    text_language: 'zh',
  })
  assert.equal(bytes.byteLength, fakeWav().byteLength)
})

test('清洗：日文假名、@、下划线、花式引号被丢掉，标点保留', () => {
  assert.equal(sanitizeForTts('你好@世界_にこ 测试“引号”'), '你好世界 测试引号')
  assert.equal(sanitizeForTts('正常，标点！保留？'), '正常，标点！保留？')
})

test('切块：按句切、每块不超过 100 字、不丢字', () => {
  const text = '第一句。第二句！第三句？' + '长句子'.repeat(40) + '。'
  const chunks = splitForTts(text, 100)
  assert.ok(chunks.length >= 3)
  assert.ok(chunks.every(chunk => chunk.length <= 100), chunks.map(c => c.length).join(','))
  assert.equal(chunks.join('').replace(/[。！？]/gu, ''), text.replace(/[。！？]/gu, ''))
})

test('长文本会分多次请求，最后拼成一个 wav', async () => {
  let calls = 0
  const text = '这是第一句。' + '这是第二句。'.repeat(30)
  const bytes = await synthesizeGptsovits({
    base: 'http://x',
    text,
    refAudioPath: 'r.wav',
    promptText: 'p',
    chunkChars: 50,
    fetchImpl: async () => {
      calls += 1
      return new Response(fakeWav(100), { status: 200 })
    },
  })
  assert.ok(calls > 1, '应该被切成多块')
  // 每块 100 个样本，拼起来就是 calls * 100 个样本。
  assert.equal(bytes.byteLength, 44 + calls * 100 * 2)
})

test('缺参考音频或参考文本时直接报错，不发请求', async () => {
  let called = 0
  const fetchImpl = async () => { called += 1; return new Response(fakeWav()) }
  await assert.rejects(
    () => synthesizeGptsovits({ base: 'http://x', text: 'a', refAudioPath: '', promptText: 'p', fetchImpl }),
    /参考音频/,
  )
  await assert.rejects(
    () => synthesizeGptsovits({ base: 'http://x', text: 'a', refAudioPath: 'r.wav', promptText: '', fetchImpl }),
    /参考音频文本/,
  )
  assert.equal(called, 0)
})

test('返回的不是 wav 就报错，不把 JSON 错误当音频存下来', async () => {
  await assert.rejects(
    () => synthesizeGptsovits({
      base: 'http://x',
      text: 'a',
      refAudioPath: 'r.wav',
      promptText: 'p',
      fetchImpl: async () => new Response('{"message":"boom"}', { status: 200 }),
    }),
    /不是 wav/,
  )
})

test('HTTP 错误带正文与块序号', async () => {
  await assert.rejects(
    () => synthesizeGptsovits({
      base: 'http://x',
      text: 'a',
      refAudioPath: 'r.wav',
      promptText: 'p',
      fetchImpl: async () => new Response('{"message":"ffmpeg missing"}', { status: 400 }),
    }),
    /返回 400.*第 1\/1 块.*ffmpeg missing/,
  )
})

test('两个实例：块轮流分给两边，按原顺序拼接', async () => {
  const text = '甲乙。丙丁。戊己。庚辛。'
  const chunks = splitForTts(sanitizeForTts(text), 3)
  assert.ok(chunks.length >= 2, `应当切出多块，实际 ${chunks.length}`)
  const urls = []
  const bytes = await synthesizeGptsovits({
    base: 'http://a, http://b',
    text,
    refAudioPath: 'r.wav',
    promptText: 'p',
    chunkChars: 3,
    fetchImpl: async (url, init) => {
      const chunk = JSON.parse(init.body).text
      urls.push(url)
      const index = chunks.indexOf(chunk)
      assert.ok(index >= 0, `请求里出现了不认识的块：${chunk}`)
      return new Response(fakeWav(50, index + 1), { status: 200 })
    },
  })
  // 两个实例都用上了。
  assert.deepEqual([...new Set(urls)].sort(), ['http://a/', 'http://b/'])
  // 拼接顺序必须和原文一致：第 i 块里（躲开淡入淡出窗口）的样本就是 i+1。
  for (let index = 0; index < chunks.length; index += 1) {
    assert.equal(bytes[44 + index * 100 + 50], index + 1, `第 ${index + 1} 块被拼错了位置`)
  }
  // 接缝处做了淡入：第二块的首个样本被压低。
  const sampleAt = offset => new DataView(bytes.buffer, bytes.byteOffset).getInt16(offset, true)
  assert.ok(sampleAt(44 + 100) < sampleAt(44 + 100 + 50), '第二块开头应当有淡入')
})

test('地址列表：逗号、分号、空格都能拆，重复的去掉', () => {
  assert.deepEqual(normalizeBases('http://a/ , http://b;http://a'), ['http://a', 'http://b'])
  assert.deepEqual(normalizeBases(['http://a', 'http://b/']), ['http://a', 'http://b'])
  assert.deepEqual(normalizeBases('   '), [])
})

test('concatWav：两段拼起来，data 长度是两段之和', () => {
  const joined = concatWav([fakeWav(10), fakeWav(20)])
  const view = new DataView(joined.buffer, joined.byteOffset, joined.byteLength)
  assert.equal(view.getUint32(40, true), 60)
  assert.equal(joined.byteLength, 44 + 60)
})
