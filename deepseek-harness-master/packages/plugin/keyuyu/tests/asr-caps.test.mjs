/**
 * CapsWriter 识别通路：消息切段与 WebSocket 往返。
 *
 * 真的服务不一定开着，所以这里用一个假 socket 把「连上 → 发送 → 收结果」走完。
 * @module @keyuyu/dsh-keyuyu/tests/asr-caps.test
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'
import { buildMessages, ensureCapsServer, ensureLauncher, transcribePcm, transcribeStream } from '../lib/host/asr-caps.js'

/** 16k、单声道、float32：每秒 64000 字节。 */
const BYTES_PER_SECOND = 16_000 * 4

/** 假 WebSocket：记下发出去的消息，测试里手动触发事件。 */
class FakeSocket {
  static instances = []

  constructor(url, protocols) {
    this.url = url
    this.protocols = protocols
    this.sent = []
    this.handlers = {}
    this.closed = false
    FakeSocket.instances.push(this)
  }

  addEventListener(type, handler) {
    this.handlers[type] = [...(this.handlers[type] ?? []), handler]
  }

  emit(type, event) {
    for (const handler of this.handlers[type] ?? []) handler(event)
  }

  send(data) {
    this.sent.push(JSON.parse(data))
  }

  close() {
    this.closed = true
  }
}

test('切成 60 秒一段，最后一段标 is_final，音频能原样还原', () => {
  const pcm = Buffer.alloc(BYTES_PER_SECOND * 130 + 4, 7)
  const messages = buildMessages(pcm, { taskId: 'task-1', startedAt: 1000 })

  assert.equal(messages.length, 3, '130 秒应当切成 60 + 60 + 10')
  assert.deepEqual(messages.map(m => m.is_final), [false, false, true])
  assert.ok(messages.every(m => m.task_id === 'task-1'), '同一个任务要用同一个 id')
  assert.ok(messages.every(m => m.source === 'file'))
  assert.deepEqual([messages[0].seg_duration, messages[0].seg_overlap], [25, 2])

  // 三段拼回去要和输入一致。
  const joined = Buffer.concat(messages.map(m => Buffer.from(m.data, 'base64')))
  assert.equal(joined.length, pcm.length)
  assert.ok(joined.equals(pcm))
})

test('空音频也发一条结束消息，不然服务端不会回结果', () => {
  const messages = buildMessages(Buffer.alloc(0), { taskId: 'empty' })
  assert.equal(messages.length, 1)
  assert.equal(messages[0].is_final, true)
  assert.equal(messages[0].data, '')
})

test('流式转写：边解码边按 60 秒切帧，末段标 is_final', async () => {
  async function* chunks() {
    yield Buffer.alloc(BYTES_PER_SECOND * 40, 3)
    yield Buffer.alloc(BYTES_PER_SECOND * 90, 4)
  }
  const running = transcribeStream({
    address: '127.0.0.1:6016',
    chunks: chunks(),
    totalSeconds: 130,
    WebSocketImpl: FakeSocket,
  })
  const socket = FakeSocket.instances.at(-1)
  await new Promise(resolve => { setTimeout(resolve, 20) })
  socket.emit('open')
  await new Promise(resolve => { setTimeout(resolve, 20) })

  // 130 秒：60 + 60 + 10，前两帧不是结尾。
  assert.deepEqual(socket.sent.map(message => message.is_final), [false, false, true])
  assert.equal(socket.sent[0].seg_duration, 25)
  const joined = Buffer.concat(socket.sent.map(message => Buffer.from(message.data, 'base64')))
  assert.equal(joined.length, BYTES_PER_SECOND * 130)

  socket.emit('message', { data: JSON.stringify({ is_final: true, text: ' 流式结果 ' }) })
  assert.equal(await running, '流式结果')
})

test('流式转写：空音频直接报错，不把空流当成功', async () => {
  async function* nothing() {}
  await assert.rejects(
    () => transcribeStream({ address: '127.0.0.1:6016', chunks: nothing(), WebSocketImpl: FakeSocket }),
    /音轨转 PCM 出来是空的/,
  )
})

test('连上后发完各段，收到 is_final 就返回文字', async () => {
  const pcm = Buffer.alloc(BYTES_PER_SECOND * 3, 1)
  const running = transcribePcm({
    address: '127.0.0.1:6016',
    pcm,
    WebSocketImpl: FakeSocket,
  })
  const socket = FakeSocket.instances.at(-1)
  assert.equal(socket.url, 'ws://127.0.0.1:6016')
  assert.deepEqual(socket.protocols, ['binary'])

  socket.emit('open')
  assert.equal(socket.sent.length, 1, '3 秒音频应当只有一段')

  socket.emit('message', { data: JSON.stringify({ is_final: false, duration: 1.2 }) })
  socket.emit('message', { data: JSON.stringify({ is_final: true, text: '  这是识别结果。  ' }) })

  assert.equal(await running, '这是识别结果。')
  assert.equal(socket.closed, true, '拿到结果要主动关连接')
})

test('连接断了要给出可读的中文错误，而不是挂住', async () => {
  const running = transcribePcm({ address: '127.0.0.1:6016', pcm: Buffer.alloc(64), WebSocketImpl: FakeSocket })
  const socket = FakeSocket.instances.at(-1)
  socket.emit('close')
  await assert.rejects(() => running, /CapsWriter 连接被关闭/)
})

test('连不上时提示去启动服务', async () => {
  const running = transcribePcm({ address: '127.0.0.1:6016', pcm: Buffer.alloc(64), WebSocketImpl: FakeSocket })
  const socket = FakeSocket.instances.at(-1)
  socket.emit('error')
  await assert.rejects(() => running, /start_server\.exe/)
})

test('服务在跑就不去动它', async () => {
  let started = 0
  const ready = await ensureCapsServer({
    address: '127.0.0.1:6016',
    isServing: async () => true,
    start: () => { started += 1 },
  })
  assert.equal(ready, true)
  assert.equal(started, 0)
})

test('没配目录就给出可执行的提示，而不是干等', async () => {
  await assert.rejects(
    () => ensureCapsServer({ address: '127.0.0.1:6016', isServing: async () => false }),
    /CapsWriter 目录/,
  )
})

test('目录里没有 start_server.exe 也要说清楚', async () => {
  await assert.rejects(
    () => ensureCapsServer({ address: '127.0.0.1:6016', dir: 'D:\\不存在', isServing: async () => false }),
    /没有 start_server\.exe/,
  )
})

test('拉起时直接起 start_server.exe（带工作目录）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-caps-'))
  try {
    await writeFile(join(dir, 'start_server.exe'), '')
    let calls = 0
    let plan
    const ready = await ensureCapsServer({
      address: '127.0.0.1:6016',
      dir,
      isServing: async () => { calls += 1; return calls > 1 },
      start: value => { plan = value },
      timeoutMs: 5000,
    })
    assert.equal(ready, true)
    assert.match(plan.command, /start_server\.exe$/)
    assert.deepEqual(plan.args, [])
    assert.equal(plan.cwd, dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('隐形启动器：写在 CapsWriter 的上一级，UTF-16+BOM，绝对路径 + 窗口样式 0', async () => {
  const root = await mkdtemp(join(tmpdir(), 'keyuyu-caps-'))
  try {
    const dir = join(root, 'CapsWriter-Offline')
    await mkdir(dir, { recursive: true })
    const path = await ensureLauncher(dir)
    assert.equal(basename(path), '启动刻鱼鱼识别.vbs')
    assert.equal(path, join(dir, '..', '启动刻鱼鱼识别.vbs'))

    const bytes = await readFile(path)
    // UTF-16LE 的 BOM：FF FE。没有它就按 ANSI 读，中文路径会变成 ?。
    assert.deepEqual([bytes[0], bytes[1]], [0xFF, 0xFE])
    const source = bytes.toString('utf16le').replace(/^\uFEFF/u, '')
    assert.match(source, /start_server\.exe/)
    assert.match(source, /, 0, False/, '窗口样式 0 = 不显示黑框')

    // 内容没变就不重写。
    const first = (await stat(path)).mtimeMs
    await ensureLauncher(dir)
    assert.equal((await stat(path)).mtimeMs, first)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('超时还起不来就报错，不无限等', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'keyuyu-caps-'))
  try {
    await writeFile(join(dir, 'start_server.exe'), '')
    await assert.rejects(
      () => ensureCapsServer({
        address: '127.0.0.1:6016',
        dir,
        isServing: async () => false,
        start: () => {},
        writeLauncher: async () => {},
        timeoutMs: 0,
      }),
      /仍连不上 CapsWriter/,
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
