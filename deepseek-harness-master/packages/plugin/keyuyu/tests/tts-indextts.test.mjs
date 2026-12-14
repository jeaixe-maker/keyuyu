/**
 * IndexTTS2 合成通路：multipart 请求、SSE 事件解析、取回 wav。
 * 真的服务不一定开着，所以用假 fetch 把整条链路走完。
 * @module @keyuyu/dsh-keyuyu/tests/tts-indextts.test
 */

import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { synthesizeIndextts } from '../lib/host/tts-indextts.js'

/** 造一个 SSE 响应。 */
function sseResponse(events) {
  const encoder = new TextEncoder()
  const body = new ReadableStream({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

/** 造一个假 fetch，记录每次请求。 */
function fakeFetch(handler) {
  const calls = []
  const impl = async (url, init) => {
    calls.push({ url, init })
    return await handler(url, init)
  }
  return { impl, calls }
}

/** 参考音频：随便一段能被读出来的字节。 */
async function makeRef(dir) {
  const path = join(dir, 'ref.wav')
  await writeFile(path, Buffer.from('RIFF0000WAVEfmt ', 'ascii'))
  return path
}

test('正常一轮：发 multipart、等到 done、再取 wav', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-tts-'))
  try {
    const ref = await makeRef(dir)
    const wavBytes = new Uint8Array(1024).fill(7)
    const { impl, calls } = fakeFetch(url => {
      if (String(url).endsWith('/api/v1/tts')) {
        return sseResponse([
          { type: 'started', job_id: 'j1' },
          { type: 'progress', value: 0.2, desc: '生成中' },
          { type: 'done', wav: '/api/v1/audio/abc.wav', elapsed: 3.1 },
        ])
      }
      return new Response(wavBytes, { status: 200 })
    })

    const bytes = await synthesizeIndextts({
      base: 'http://127.0.0.1:7860',
      text: '刻晴，璃月七星之玉衡星。',
      refAudioPath: ref,
      fetchImpl: impl,
    })
    assert.equal(bytes.byteLength, wavBytes.byteLength)

    const form = calls[0].init.body
    assert.ok(form instanceof FormData, '第一个请求应当是 multipart')
    assert.equal(form.get('text'), '刻晴，璃月七星之玉衡星。')
    assert.ok(form.get('spk_audio') instanceof Blob, '要带上参考音频')
    assert.equal(form.get('emo_mode'), '0')
    assert.match(calls[1].url, /\/api\/v1\/audio\/abc\.wav$/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('情绪向量：选了 vector 就把 8 个数发过去', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-tts-'))
  try {
    const ref = await makeRef(dir)
    const { impl, calls } = fakeFetch(url => (String(url).includes('/audio/')
      ? new Response(new Uint8Array(512).fill(1), { status: 200 })
      : sseResponse([{ type: 'done', wav: '/api/v1/audio/x.wav' }])))
    await synthesizeIndextts({
      base: 'http://127.0.0.1:7860/',
      text: '测试',
      refAudioPath: ref,
      emoMode: '2',
      emoVector: [0, 0, 0, 0, 0, 0, 0.2, 0.8],
      fetchImpl: impl,
    })
    const form = calls[0].init.body
    assert.equal(form.get('emo_mode'), '2')
    assert.equal(form.get('vec8'), '0.8')
    assert.equal(form.get('vec7'), '0.2')
    assert.match(calls[0].url, /^http:\/\/127\.0\.0\.1:7860\/api\/v1\/tts$/, 'base 末尾的斜杠要去掉')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('error 事件要抛出来，并说明原因', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-tts-'))
  try {
    const ref = await makeRef(dir)
    const { impl } = fakeFetch(() => sseResponse([{ type: 'error', detail: '显存不足' }]))
    await assert.rejects(
      () => synthesizeIndextts({ base: 'http://127.0.0.1:7860', text: '测试', refAudioPath: ref, fetchImpl: impl }),
      /显存不足/,
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('流里没有 done 就报错，不返回半截音频', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-tts-'))
  try {
    const ref = await makeRef(dir)
    const { impl } = fakeFetch(() => sseResponse([{ type: 'progress', value: 0.1, desc: '生成中' }]))
    await assert.rejects(
      () => synthesizeIndextts({ base: 'http://127.0.0.1:7860', text: '测试', refAudioPath: ref, fetchImpl: impl }),
      /没有 done 事件/,
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('地址没填、文本为空都要有明确提示', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-tts-'))
  try {
    const ref = await makeRef(dir)
    await assert.rejects(() => synthesizeIndextts({ base: '', text: '测试', refAudioPath: ref }), /地址/)
    await assert.rejects(() => synthesizeIndextts({ base: 'http://127.0.0.1:7860', text: '   ', refAudioPath: ref }), /文本/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
