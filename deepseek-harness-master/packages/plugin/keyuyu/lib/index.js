/**
 * 刻鱼鱼：以刻晴的视角替用户「看」B 站。
 *
 * 宿主半负责四件事：
 * 1. 把刻晴的角色提示词与鱼塘现状注入系统提示；
 * 2. 暴露 keyuyu_* 工具，让模型能开渔、看视频、读总结；
 * 3. 在 /api 下注册设置页与鱼塘看板用的接口；
 * 4. 持有设置、鱼塘与开渔流水线。
 *
 * 浏览器半（lib/client.js）只通过 /api/keyuyu/* 读写，因此 Web 与桌面版
 * 行为一致。
 * @module @keyuyu/dsh-keyuyu
 */

import { PetHost } from './host/pet/index.js'
import { KeyuyuHost } from './host/host.js'
import { KEQING_PERSONA, fishingContext } from './host/prompt.js'
import { registerRoutes } from './host/routes.js'
import { registerTools } from './host/tools.js'
import { appendFileSync } from 'node:fs'

export const name = 'keyuyu'

/** 需要的服务：/api 路由注册、工具表、系统提示。 */
export const inject = ['connection', 'tools', 'systemPrompt']

/** 刻晴段落排在部署角色前缀之后、角色后缀之前。 */
const PERSONA_ORDER = 9000

/** 动态上下文排在提示词段落之后。 */
const CONTEXT_ORDER = 6000

/**
 * 插件入口。
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ dataDir?: string }} [config]
 */
export function apply(ctx, config = {}) {
  const logger = typeof ctx.logger === 'function' ? ctx.logger('keyuyu') : console
  const log = message => {
    if (typeof logger?.info === 'function') logger.info(message)
    else console.log(message)
  }

  const host = new KeyuyuHost({ log, llm: () => ctx.get('llm') })

  // 初始化失败不应该拖垮整个宿主：记录并在界面上暴露。
  host.whenReady().catch(error => {
    host.lastError = error instanceof Error ? error.message : String(error)
    log(`初始化失败：${host.lastError}`)
  })

  // 刻晴的角色段落：可以在设置里关掉，关掉后留空。
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'keyuyu:persona',
    order: PERSONA_ORDER,
    text: () => (host.settings.personaEnabled ? KEQING_PERSONA : ''),
  }), 'keyuyu: persona')

  // 鱼塘现状：让模型随时知道订阅了什么、看过什么。
  ctx.effect(() => ctx.systemPrompt.context({
    name: 'keyuyu:fishing',
    order: CONTEXT_ORDER,
    text: () => {
      const library = host.library
      if (library === undefined) return ''
      return fishingContext({ settings: host.settings, library })
    },
  }), 'keyuyu: fishing context')

  for (const dispose of registerRoutes(ctx, host)) ctx.effect(() => dispose, 'keyuyu: route')
  for (const dispose of registerTools(ctx, host)) ctx.effect(() => dispose, 'keyuyu: tool')

  // 桌宠：随刻鱼鱼一起起停。启动失败只记日志，不影响鱼塘。
  const pet = new PetHost({
    log,
    summarise: request => host.summarize(request),
    settings: () => host.settings,
  })
  host.pet = pet
  ctx.effect(() => () => {
    pet.stop().catch(error => log(`桌宠停止失败：${error}`))
  }, 'keyuyu: pet lifecycle')
  // 把 DSH 的关键事件接到灯带：需要你授权 / 在问你问题 / 这一轮结束。
  let lastLedAt = 0
  let lastLedKind = ''
  const ledThrottle = (kind) => {
    const now = Date.now()
    if (kind === lastLedKind && now - lastLedAt < 600) return false
    lastLedKind = kind
    lastLedAt = now
    return true
  }
  const ledTrace = (m) => {
    try {
      appendFileSync('/tmp/keyuyu-led.log', `${new Date().toISOString()} ${m}\n`)
    } catch {}
  }

  // 会话事件是作用域派发的，插件不在那棵树上；改轮询 sessions 的日志（确定可行）。
  const handleSessionEvent = (session, event) => {
    const type = event && event.type
    if (!type) return
    if (/^(approval\/|tool\/call$|turn\/(start|end)$)/.test(type)) {
      ledTrace(`event ${type}${event.data && event.data.name ? ':' + event.data.name : ''}`)
    }
    if (type === 'approval/asked') {
      if (ledThrottle('approval')) pet.notifyLed('approval', 120)
    } else if (type === 'approval/decided') {
      pet.notifyLed('clear').then(() => pet.notifyLed('thinking', 0))
    } else if (type === 'tool/call' && event.data && event.data.name === 'ask_user_question') {
      if (ledThrottle('question')) pet.notifyLed('question', 600)
    } else if (type === 'turn/end') {
      if (ledThrottle('turn_end')) pet.notifyLed('turn_end', 6)
    } else if (type === 'turn/start') {
      pet.notifyLed('thinking', 0)
    }
  }

  const seen = new WeakMap()
  let pollDiag = 0
  ctx.inject(['sessions', 'agents'], (scoped) => {
    const timer = setInterval(() => {
      try {
        let list = []
        let src = 'sessions'
        try {
          const agents = scoped.agents
          if (agents && typeof agents.list === 'function') {
            list = agents.list().map((a) => a && a.session).filter(Boolean)
            src = 'agents'
          }
        } catch {}
        if (list.length === 0) {
          const store = scoped.sessions
          if (store && typeof store.list === 'function') list = store.list()
          src = 'sessions'
        }
        if (pollDiag++ % 20 === 0) ledTrace(`poll src=${src} sessions=${list.length}`)
        for (const session of list) {
          const events = session && session.events
          if (!Array.isArray(events)) continue
          const from = seen.get(session)
          if (from === undefined || events.length < from) {
            seen.set(session, events.length)   // 首次见到：只记基线，不补历史
            continue
          }
          for (let i = from; i < events.length; i += 1) handleSessionEvent(session, events[i])
          seen.set(session, events.length)
        }
      } catch (error) {
        ledTrace(`poll error ${error instanceof Error ? error.message : String(error)}`)
      }
    }, 500)
    scoped.effect(() => () => clearInterval(timer), 'keyuyu: led poll')
    ledTrace('poll started (sessions injected)')
  })

  host.whenReady()
    .then(() => pet.start())
    .catch(error => log(`桌宠启动失败：${error instanceof Error ? error.message : String(error)}`))

  log('刻鱼鱼已就位：设置 → 刻鱼鱼 填接口与 B 站 Cookie，然后开渔。')
}
