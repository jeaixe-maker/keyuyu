/**
 * 本地 whisper 方案的自测：参数拼装、模型档位回退、已存在二进制能被发现。
 * 不联网、不下载、不真跑推理。
 * @module @keyuyu/dsh-keyuyu/tests/asr-local.test
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ensureWhisper, modelOf, whisperArgs, WHISPER_MODELS } from '../lib/host/asr-local.js'
import { defaultSettings, normalizeSettings } from '../lib/host/settings.js'

test('whisperArgs：参数顺序与开关符合 whisper-cli 的约定', () => {
  const args = whisperArgs({
    model: 'C:/models/ggml-small-q5_1.bin',
    wav: 'C:/tmp/a.wav',
    language: 'zh',
    outBase: 'C:/tmp/a',
    threads: 8,
  })
  assert.deepEqual(args, [
    '-m', 'C:/models/ggml-small-q5_1.bin',
    '-f', 'C:/tmp/a.wav',
    '-l', 'zh',
    '-t', '8',
    '-otxt',
    '-of', 'C:/tmp/a',
    '-nt',
  ])
})

test('whisperArgs：不传线程数时不出现 -t', () => {
  const args = whisperArgs({ model: 'm', wav: 'w', language: 'auto', outBase: 'o' })
  assert.equal(args.includes('-t'), false)
  assert.equal(args.includes('auto'), true)
})

test('模型档位：未知值回退到推荐档，四档都在', () => {
  assert.deepEqual(WHISPER_MODELS.map(model => model.key), ['tiny', 'base', 'small-q5_1', 'small'])
  assert.equal(modelOf('small-q5_1').file, 'ggml-small-q5_1.bin')
  assert.equal(modelOf('不存在').key, 'small-q5_1')
})

test('设置：识别方式与本地模型都被规整', () => {
  const local = normalizeSettings({ asrProvider: 'local', whisperModel: 'base' })
  assert.equal(local.asrProvider, 'local')
  assert.equal(local.whisperModel, 'base')
  const remote = normalizeSettings({ asrProvider: 'api' })
  assert.equal(remote.asrProvider, 'api')
  // 默认走本地的 CapsWriter，符合「先用本地方案」的选择；写错的值也退回它。
  assert.equal(defaultSettings().asrProvider, 'caps')
  assert.equal(normalizeSettings({ asrProvider: '乱写' }).asrProvider, 'caps')
  assert.equal(normalizeSettings({ asrProvider: 'caps' }).asrProvider, 'caps')
  assert.equal(normalizeSettings({ whisperModel: '乱写' }).whisperModel, 'small-q5_1')
})

test('已经装好 whisper 时直接复用，不再下载', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-whisper-'))
  try {
    const exe = join(dataDir, 'bin', 'whisper', 'Release', 'whisper-cli.exe')
    await mkdir(join(dataDir, 'bin', 'whisper', 'Release'), { recursive: true })
    await writeFile(exe, 'stub')
    const found = await ensureWhisper(normalizeSettings({ dataDir }), () => {})
    assert.equal(found, exe)
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('同时存在废弃的 main.exe 时，优先选 whisper-cli.exe', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-whisper-'))
  try {
    const dir = join(dataDir, 'bin', 'whisper', 'Release')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'main.exe'), 'deprecated stub')
    await writeFile(join(dir, 'whisper-cli.exe'), 'stub')
    const found = await ensureWhisper(normalizeSettings({ dataDir }), () => {})
    assert.equal(found, join(dir, 'whisper-cli.exe'))
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('没有 whisper 且平台不是 Windows 时给出可读错误，而不是去下载', async () => {
  if (process.platform === 'win32') {
    // 这台机器就是 Windows：跳过该分支，避免真去下载 9 MB。
    return
  }
  const dataDir = await mkdtemp(join(tmpdir(), 'keyuyu-whisper-'))
  try {
    await assert.rejects(() => ensureWhisper(normalizeSettings({ dataDir }), () => {}), /只准备了 Windows 版/)
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})
