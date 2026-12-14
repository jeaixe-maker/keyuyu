/**
 * 音频落盘：wav 就存 wav、mp3 就存 mp3，读回来要带上正确的 MIME。
 * @module @keyuyu/dsh-keyuyu/tests/audio-format.test
 */

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Library } from '../lib/host/store.js'

/** 造一个最小的 wav 头。 */
function wavBytes() {
  const bytes = new Uint8Array(256)
  bytes.set([0x52, 0x49, 0x46, 0x46], 0) // RIFF
  bytes.set([0x57, 0x41, 0x56, 0x45], 8) // WAVE
  return bytes
}

/** 造一个最小的 mp3 头。 */
function mp3Bytes() {
  const bytes = new Uint8Array(256)
  bytes.set([0x49, 0x44, 0x33], 0) // ID3
  return bytes
}

test('wav 存成 wav，读回来带 audio/wav', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-audio-'))
  try {
    const library = new Library(dir)
    await library.load()
    const url = await library.saveAudio('BV1xx411c7mD', 'review', wavBytes())
    assert.match(url, /\/api\/keyuyu\/audio\?bvid=BV1xx411c7mD&kind=review/)
    assert.ok(existsSync(join(dir, 'audio', 'BV1xx411c7mD.review.wav')), 'wav 要原名存')
    assert.ok(!existsSync(join(dir, 'audio', 'BV1xx411c7mD.review.mp3')), '不该多出 mp3')

    const read = await library.readAudio('BV1xx411c7mD', 'review')
    assert.equal(read.mime, 'audio/wav')
    assert.equal(read.bytes.length, 256)
    assert.equal(library.hasAudio('BV1xx411c7mD', 'review'), true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('换格式重存会清掉另一种，不会留两份', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-audio-'))
  try {
    const library = new Library(dir)
    await library.load()
    await library.saveAudio('BV1xx411c7mD', 'video', mp3Bytes())
    assert.ok(existsSync(join(dir, 'audio', 'BV1xx411c7mD.video.mp3')))
    assert.equal((await library.readAudio('BV1xx411c7mD', 'video')).mime, 'audio/mpeg')

    await library.saveAudio('BV1xx411c7mD', 'video', wavBytes())
    assert.ok(existsSync(join(dir, 'audio', 'BV1xx411c7mD.video.wav')))
    assert.ok(!existsSync(join(dir, 'audio', 'BV1xx411c7mD.video.mp3')), '旧 mp3 应当被删掉')
    assert.equal((await library.readAudio('BV1xx411c7mD', 'video')).mime, 'audio/wav')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('没有音频时读会报错、hasAudio 为 false', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-audio-'))
  try {
    const library = new Library(dir)
    await library.load()
    assert.equal(library.hasAudio('BV1xx411c7mD', 'comment'), false)
    await assert.rejects(() => library.readAudio('BV1xx411c7mD', 'comment'), /没有这段音频/)
    // 顺手把写文件的老路也验一下：目录是 Library.load() 建的。
    await writeFile(join(dir, 'audio', 'probe.txt'), 'ok')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
