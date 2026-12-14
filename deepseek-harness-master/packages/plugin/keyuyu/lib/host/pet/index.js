/**
 * 桌宠宿主：随刻鱼鱼一起起停。
 *
 * 负责三件事：
 * 1. 拉起 Python 侧车（视觉 + 页面 + WS），并等它就绪；
 * 2. 起一个只监听 127.0.0.1 的 LLM 桥，让 Python 用宿主已登录的模型（免 key）；
 * 3. 在副屏上开全屏窗口，插件停止时按序收尸。
 *
 * 设计约束：
 * - 任何一步失败都不能抛到宿主：只记日志、状态置错，鱼塘照常用。
 * - 幂等：端口已在服务就复用；窗口已在就不重复开。
 * @module @keyuyu/dsh-keyuyu/host/pet
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, openSync, readFileSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import net from 'node:net'

const DEFAULTS = {
  dir: '/home/radxa/刻鱼鱼/live2d-pet',
  httpPort: 8123,
  wsPort: 8124,
  bridgePort: 8125,
  screen: 2,
  model: 'Mao',
}

function portOpen(port, host = '127.0.0.1', timeout = 400) {
  return new Promise(resolve => {
    const socket = net.connect({ port, host })
    const done = value => {
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(timeout)
    socket.once('connect', () => done(true))
    socket.once('timeout', () => done(false))
    socket.once('error', () => done(false))
  })
}

async function waitHttp(url, ms = 15000, step = 300) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) })
      if (response.ok) return true
    } catch {
      /* 还没起 */
    }
    await new Promise(resolve => setTimeout(resolve, step))
  }
  return false
}

/** 窗口位置：有副屏就放副屏；只有一块屏就放它自己的原点（别退回 2048,0 甩到屏幕外）。 */
function detectWindowPos() {
  try {
    const out = execFileSync('xrandr', ['--query'], { encoding: 'utf8' })
    let primary = null
    for (const line of out.split('\n')) {
      if (!line.includes(' connected')) continue
      const m = line.match(/(\d+x\d+)\+(\d+)\+(\d+)/)
      if (!m) continue
      if (line.includes(' primary ')) { primary = `${m[2]},${m[3]}`; continue }
      return `${m[2]},${m[3]}`
    }
    return primary || '0,0'
  } catch {
    /* xrandr 不可用 */
  }
  return '0,0'
}

/** 取一块屏的几何：有副屏用副屏，否则用主屏；返回 {x,y,w,h}。 */
function detectScreenBox() {
  try {
    const out = execFileSync('xrandr', ['--query'], { encoding: 'utf8' })
    const screens = []
    for (const line of out.split('\n')) {
      if (!line.includes(' connected')) continue
      const m = line.match(/(\d+)x(\d+)\+(\d+)\+(\d+)/)
      if (m) screens.push({ w: Number(m[1]), h: Number(m[2]), x: Number(m[3]), y: Number(m[4]), primary: line.includes(' primary ') })
    }
    if (screens.length === 0) return { x: 0, y: 0, w: 1920, h: 1080 }
    return screens.find(s => !s.primary) || screens.find(s => s.primary) || screens[0]
  } catch {
    return { x: 0, y: 0, w: 1920, h: 1080 }
  }
}

/** 只算"浏览器主进程"：排除 zygote/renderer/gpu 等子进程（它们也带同一个 user-data-dir）。
 *  SIGKILL 后子进程会残留十几秒，之前 watchdog 因此误判"窗口还在"而跳过补窗。 */
function mainWindowPids(pattern) {
  const out = []
  for (const pid of pidsOf(pattern)) {
    try {
      const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8')
      if (cmd.includes('--type=')) continue
      out.push(pid)
    } catch {
      /* 进程已退出 */
    }
  }
  return out
}

function pidsOf(pattern) {
  try {
    const out = execFileSync('pgrep', ['-f', pattern], { encoding: 'utf8' })
    return out.split('\n').map(line => Number(line.trim())).filter(pid => pid > 0)
  } catch {
    return []
  }
}

export class PetHost {
  /**
   * @param {{
   *   log: (message: string) => void,
   *   summarise: (request: {system: string, user: string, maxTokens?: number}) => Promise<string>,
   *   settings: () => Record<string, any>,
   * }} options
   */
  constructor(options) {
    this.log = options.log ?? (() => {})
    this.summarise = options.summarise
    this.readSettings = options.settings ?? (() => ({}))
    this.child = undefined
    this.chromium = undefined
    this.bridge = undefined
    this.token = ''
    this.state = { running: false, error: '', readyAt: 0, external: false, bridge: 0 }
  }

  settings() {
    const raw = this.readSettings() ?? {}
    return {
      enabled: raw.petEnabled !== false,
      dir: raw.petDir || DEFAULTS.dir,
      httpPort: Number(raw.petHttpPort) || DEFAULTS.httpPort,
      wsPort: Number(raw.petWsPort) || DEFAULTS.wsPort,
      bridgePort: Number(raw.petBridgePort) || DEFAULTS.bridgePort,
      screen: Number(raw.petScreen) || DEFAULTS.screen,
      model: raw.petModel || DEFAULTS.model,
      mic: raw.petMic === true,
    }
  }

  status() {
    const settings = this.settings()
    return {
      ...this.state,
      enabled: settings.enabled,
      dir: settings.dir,
      httpPort: settings.httpPort,
      model: settings.model,
      pythonPid: this.child?.pid ?? 0,
      chromiumPid: this.chromium?.pid ?? 0,
    }
  }

  // ---------------------------------------------------------------- 启动

  async start() {
    if (this.state.running) return this.status()
    const settings = this.settings()
    if (!settings.enabled) {
      this.log('桌宠：设置里关着，不启动')
      return this.status()
    }
    if (!existsSync(join(settings.dir, 'server', 'app.py'))) {
      this.state.error = `找不到 ${settings.dir}/server/app.py`
      this.log(`桌宠：${this.state.error}`)
      return this.status()
    }

    try { unlinkSync(join(settings.dir, 'state', 'window_closed')) } catch { /* 没有就算了 */ }
    this.stopping = false
    this.restartAttempts = 0
    this.token = randomBytes(12).toString('hex')
    try {
      // 调试/重启侧车用：只在本机、权限 600
      const { writeFileSync, mkdirSync } = await import('node:fs')
      mkdirSync(join(settings.dir, 'state'), { recursive: true })
      const tokenFile = join(settings.dir, 'state', 'llm_token')
      writeFileSync(tokenFile, this.token, { mode: 0o600 })
    } catch {
      /* 写不了就算了 */
    }
    await this.startBridge(settings)

    const running = await portOpen(settings.httpPort)
    if (running) {
      const mine = await this.isOwnSidecar(settings)
      if (mine) {
        this.state.external = true
        this.log(`桌宠：:${settings.httpPort} 是本次的侧车，复用`)
      } else {
        this.log('桌宠：:8123 被一个旧侧车占着（token 不符），先收掉')
        await this.killPortHolder(settings)
        this.spawnPython(settings)
      }
    } else {
      this.spawnPython(settings)
    }

    const ready = await waitHttp(`http://127.0.0.1:${settings.httpPort}/api/state`, 15000)
    if (!ready || (this.child && this.child.exitCode !== null)) {
      this.state.error = 'Python 侧车 15 秒内没就绪'
      this.log(`桌宠：${this.state.error}`)
      return this.status()
    }

    this.spawnWindow(settings)
    this.startWatchdog(settings)
    this.state.running = true
    this.state.readyAt = Date.now()
    this.state.error = ''
    this.log(`桌宠：就绪（页面 :${settings.httpPort}，桥 :${settings.bridgePort}）`)
    return this.status()
  }

  /** 判断占着端口的侧车是不是"当前这次"启动的（token 指纹一致）。 */
  async isOwnSidecar(settings) {
    const mine = createHash('sha256').update(this.token).digest('hex').slice(0, 8)
    try {
      const r = await fetch(`http://127.0.0.1:${settings.httpPort}/api/whoami`,
        { signal: AbortSignal.timeout(1500) })
      if (!r.ok) return false
      const info = await r.json()
      return info.token === mine
    } catch {
      return false
    }
  }

  async killPortHolder(settings) {
    try {
      const info = await fetch(`http://127.0.0.1:${settings.httpPort}/api/whoami`,
        { signal: AbortSignal.timeout(1200) }).then(r => r.json()).catch(() => null)
      if (info?.pid) {
        try {
          process.kill(Number(info.pid), 'SIGTERM')
        } catch {
          /* 已退出 */
        }
        for (let i = 0; i < 20; i++) {
          await new Promise(resolve => setTimeout(resolve, 150))
          if (!(await portOpen(settings.httpPort))) break
        }
      }
    } catch {
      /* 忽略 */
    }
  }

  spawnPython(settings) {
    const python = join(settings.dir, '.venv', 'bin', 'python')
    const logFile = join(settings.dir, 'state', 'plugin-pet.log')
    mkdirSync(join(settings.dir, 'state'), { recursive: true })
    const fd = openSync(logFile, 'a')

    const env = {
      ...process.env,
      PET_LLM_URL: `http://127.0.0.1:${settings.bridgePort}/complete`,
      PET_LLM_TOKEN: this.token,
      PET_HTTP_PORT: String(settings.httpPort),
      PET_WS_PORT: String(settings.wsPort),
      PET_MODEL: settings.model,
      PET_DETECTOR: 'npu',   // 强制 NPU 人脸检测（失败才回退 CPU）
      PYTHONUNBUFFERED: '1',
      // 限制 glibc 分配器 arenas：实测高水位从 ~99.7MB 降到 ~82.7MB（视觉基线不变）
      MALLOC_ARENA_MAX: process.env.MALLOC_ARENA_MAX || '2',
    }
    const child = spawn(python, ['server/app.py'], {
      cwd: settings.dir,
      env,
      stdio: ['ignore', fd, fd],
      detached: false,
    })
    child.on('exit', (code, signal) => {
      this.log(`桌宠：Python 退出 code=${code} signal=${signal}`)
      const wasRunning = this.state.running
      if (wasRunning) {
        this.state.running = false
        this.state.error = `Python 退出（${code ?? signal}）`
      }
      if (wasRunning && !this.stopping && this.settings().enabled) {
        this.scheduleRestart()
      }
    })
    this.child = child
    this.log(`桌宠：已拉起 Python pid=${child.pid}`)
  }

  /** 侧车非预期退出 → 退避重启（3s / 10s / 30s，三次后放弃并留错误）。 */
  scheduleRestart() {
    if (this.restartTimer || this.stopping) return
    const attempt = (this.restartAttempts = (this.restartAttempts || 0) + 1)
    if (attempt > 3) {
      this.state.error = '侧车连续退出，已停止自动重启'
      this.log('桌宠：侧车连续退出，放弃自动重启')
      return
    }
    const delay = attempt === 1 ? 3000 : attempt === 2 ? 10000 : 30000
    this.log(`桌宠：${delay / 1000}s 后自动重启侧车（第 ${attempt} 次）`)
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined
      this.autoRestart().catch((e) => this.log(`桌宠：自动重启失败 ${e}`))
    }, delay)
  }

  async autoRestart() {
    const settings = this.settings()
    if (this.stopping || !settings.enabled) return
    // 先置 running：spawn 后若立刻退出（如端口被占），exit handler 才会继续退避
    this.state.running = true
    this.spawnPython(settings)
    const ready = await waitHttp(`http://127.0.0.1:${settings.httpPort}/api/state`, 15000)
    // 端口被外部侧车占着时 waitHttp 也会成功；必须确认"自己的 child 还活着"
    const alive = this.child && this.child.exitCode === null
    if (!ready || !alive) {
      this.log('桌宠：自动重启后未就绪或 child 已退出，继续退避')
      this.scheduleRestart()
      return
    }
    this.state.running = true
    this.state.readyAt = Date.now()
    this.state.error = ''
    this.restartAttempts = 0
    if (!this.windowClosedByUser(settings)) {
      const pattern = `user-data-dir=${join(process.env.HOME ?? '/home/radxa', '.local/share/live2d-pet/chromium')}( |$)`
      if (mainWindowPids(pattern).length === 0) this.spawnWindow(settings)
    }
    this.startWatchdog(settings)
    this.log('桌宠：侧车已自动恢复')
  }

  /** 把 DSH 事件变成灯语：POST 给桌宠侧车（失败静默，不影响任何流程）。 */
  async notifyLed(kind, ttl) {
    const port = this.settings().httpPort
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/led/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, ttl, src: 'dsh' }),
        signal: AbortSignal.timeout(1500),
      })
      return res.ok
    } catch {
      return false
    }
  }

  /** 用户手动关窗口时留的标记：存在就别自动开回来。 */
  windowClosedByUser(settings) {
    return existsSync(join(settings.dir, 'state', 'window_closed'))
  }

  /** 启动后前 5 分钟看一眼：窗口没了就补开（覆盖崩溃/启动竞态）。
   *  之后不再补窗：用户手动关掉就保持关闭（调试期不"钉死"）。 */
  startWatchdog(settings) {
    if (this.watchdog) return
    let checks = 0
    this.watchdog = setInterval(() => {
      checks += 1
      if (checks > 10) {                       // 10 × 30s = 5 分钟，之后停
        clearInterval(this.watchdog)
        this.watchdog = undefined
        return
      }
      if (!this.state.running || this.stopping) return
      if (!process.env.DISPLAY) return
      const pattern = `user-data-dir=${join(process.env.HOME ?? '/home/radxa', '.local/share/live2d-pet/chromium')}( |$)`
      if (mainWindowPids(pattern).length > 0) return
      if (this.windowClosedByUser(settings)) return
      this.log('桌宠：窗口不在了，重新打开')
      this.spawnWindow(settings)
    }, 30000)
    this.watchdog.unref?.()
  }

  spawnWindow(settings) {
    if (!process.env.DISPLAY) {
      this.log('桌宠：没有 DISPLAY，跳过窗口')
      return
    }
    const userData = join(process.env.HOME ?? '/home/radxa', '.local/share/live2d-pet/chromium')
    if (mainWindowPids(`user-data-dir=${userData}( |$)`).length > 0) {
      this.log('桌宠：窗口已在，跳过')
      return
    }
    const mic = settings.mic ? '1' : '0'
    const url = `http://127.0.0.1:${settings.httpPort}/?model=${encodeURIComponent(settings.model)}&mic=${mic}`
    // 默认窗口化（调试期不钉死）；要钉到副屏/全屏时设 PET_WINDOW_FULLSCREEN=1
    const fullscreen = process.env.PET_WINDOW_FULLSCREEN === '1'
    const WIN_W = Number(process.env.PET_WINDOW_WIDTH) || 440
    const WIN_H = Number(process.env.PET_WINDOW_HEIGHT) || 800
    const box = detectScreenBox()
    const defPos = `${Math.max(box.x, box.x + box.w - WIN_W - 20)},${Math.max(box.y, box.y + Math.round((box.h - WIN_H) / 2))}`
    const args = [
      '--ozone-platform=x11',
      `--app=${url}`,
      `--window-position=${process.env.PET_WINDOW_POS || (fullscreen ? detectWindowPos() : defPos)}`,
      `--window-size=${fullscreen ? '864,1536' : `${WIN_W},${WIN_H}`}`,
      ...(fullscreen ? ['--start-fullscreen'] : []),
      '--hide-scrollbars',
      `--user-data-dir=${userData}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-features=Translate,MediaRouter',
      '--disable-session-crashed-bubble',
      '--remote-debugging-port=9224',   // 本地调试口（CDP）
    ]
    if (!settings.mic) args.push('--deny-permission-prompts')
    const child = spawn('chromium', args, { stdio: 'ignore', detached: false })
    child.on('exit', () => {
      if (this.chromium === child) this.chromium = undefined
    })
    this.chromium = child
    this.log(`桌宠：已开副屏窗口 pid=${child.pid}`)
  }

  // ---------------------------------------------------------------- LLM 桥

  async startBridge(settings) {
    if (this.bridge) return
    const server = createServer(async (request, response) => {
      const url = request.url ?? '/'
      if (request.method === 'GET' && url === '/health') {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ ok: true, ready: this.state.running }))
        return
      }
      if (request.method !== 'POST' || url !== '/complete') {
        response.writeHead(404).end()
        return
      }
      if (request.headers['x-pet-token'] !== this.token) {
        response.writeHead(403).end()
        return
      }
      let body = {}
      try {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      } catch {
        response.writeHead(400).end()
        return
      }
      try {
        const text = await this.summarise({
          system: String(body.system ?? ''),
          user: String(body.user ?? ''),
          maxTokens: Number(body.maxTokens) || 220,
        })
        response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        response.end(JSON.stringify({ text: String(text ?? '') }))
      } catch (error) {
        response.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
        response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
      }
    })

    await new Promise(resolve => {
      server.once('error', error => {
        this.log(`桌宠：LLM 桥绑定失败 ${error.message}`)
        resolve()
      })
      server.listen(settings.bridgePort, '127.0.0.1', () => {
        this.state.bridge = settings.bridgePort
        resolve()
      })
    })
    this.bridge = server
  }

  // ---------------------------------------------------------------- 停止

  async stop() {
    this.stopping = true
    if (this.watchdog) {
      clearInterval(this.watchdog)
      this.watchdog = undefined
    }
    const settings = this.settings()
    if (this.chromium && this.chromium.pid) {
      try {
        this.chromium.kill('SIGTERM')
      } catch {
        /* 已退出 */
      }
      this.chromium = undefined
    }
    // 兜底：按 user-data-dir 清理残留窗口
    for (const pid of pidsOf(`user-data-dir=${join(process.env.HOME ?? '/home/radxa', '.local/share/live2d-pet/chromium')}( |$)`)) {
      try {
        process.kill(pid, 'SIGTERM')
      } catch {
        /* 已退出 */
      }
    }

    if (this.child && this.child.pid && !this.state.external) {
      const child = this.child
      try {
        child.kill('SIGTERM')
      } catch {
        /* 已退出 */
      }
      const deadline = Date.now() + 2500
      while (Date.now() < deadline && child.exitCode === null) {
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      if (child.exitCode === null) {
        try {
          child.kill('SIGKILL')
        } catch {
          /* 已退出 */
        }
      }
    }
    this.child = undefined

    if (this.bridge) {
      await new Promise(resolve => this.bridge.close(() => resolve()))
      this.bridge = undefined
    }
    this.state = { running: false, error: '', readyAt: 0, external: false, bridge: 0 }
    this.stopping = false
    this.log('桌宠：已停止')
    return { ok: true, httpPort: settings.httpPort }
  }

  /** 供路由用的调试指纹。 */
  fingerprint() {
    return createHash('sha1').update(`${this.state.readyAt}:${this.child?.pid ?? 0}`).digest('hex').slice(0, 8)
  }
}
