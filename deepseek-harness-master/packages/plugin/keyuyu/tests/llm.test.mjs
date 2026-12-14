/**
 * 走 Harness 已登录模型的总结路径：路由挑选与流式取文。
 * @module @keyuyu/dsh-keyuyu/tests/llm.test
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { harnessComplete, pickRoute } from '../lib/host/llm.js'
import { defaultSettings, missingRequirements } from '../lib/host/settings.js'

/** 造一个假的 llm 服务。 */
function fakeLlm(providers, chunks = []) {
  const prepared = []
  return {
    prepared,
    listProviders: () => providers.map(id => ({ id, name: id })),
    listModels: async id => (providers.includes(id) ? [{ id: `${id}-flash` }] : []),
    prepareCall: async (config) => {
      prepared.push(config)
      return {
        config,
        stream: async function* stream() {
          for (const chunk of chunks) yield chunk
        },
      }
    },
  }
}

test('路由：账户登录的 provider 优先，没有就退到第一个能列出模型的', async () => {
  const two = fakeLlm(['deepseek-official', 'deepseek-account'])
  assert.deepEqual(await pickRoute(two), { provider: 'deepseek-account', model: 'deepseek-account-flash' })

  const one = fakeLlm(['deepseek-official'])
  assert.deepEqual(await pickRoute(one), { provider: 'deepseek-official', model: 'deepseek-official-flash' })

  const odd = fakeLlm(['acme-gateway'])
  assert.deepEqual(await pickRoute(odd), { provider: 'acme-gateway', model: 'acme-gateway-flash' })

  // 设置里显式指定就用指定的，不再自动挑。
  assert.deepEqual(
    await pickRoute(two, { provider: 'x', model: 'y' }),
    { provider: 'x', model: 'y' },
  )
  // 服务还没起来。
  assert.equal(await pickRoute(undefined), undefined)
})

test('补全：把 text-delta 拼起来，失败与空回复都抛错', async () => {
  const llm = fakeLlm(['deepseek-account'], [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text: '刻晴' },
    { type: 'text-delta', index: 0, text: '认为可行。' },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  const text = await harnessComplete(llm, { provider: 'deepseek-account', model: 'deepseek-flash' }, {
    system: '你是刻晴', user: '写一段点评',
  })
  assert.equal(text, '刻晴认为可行。')
  // 请求带上了 system 与 user，并且模型名用路由里的。
  const call = llm.prepared[0]
  assert.equal(call.provider, 'deepseek-account')
  assert.equal(call.model, 'deepseek-flash')

  const broken = fakeLlm(['deepseek-account'], [
    { type: 'finish', reason: { kind: 'error', failure: { message: '限流' } } },
  ])
  await assert.rejects(
    () => harnessComplete(broken, { provider: 'deepseek-account', model: 'x' }, { system: '', user: 'u' }),
    /限流/,
  )

  const empty = fakeLlm(['deepseek-account'], [{ type: 'finish', reason: { kind: 'stop' } }])
  await assert.rejects(
    () => harnessComplete(empty, { provider: 'deepseek-account', model: 'x' }, { system: '', user: 'u' }),
    /空内容/,
  )
})

test('缺失项：有登录模型就不要求接口地址与密钥，接口模式仍然要求', () => {
  const settings = defaultSettings()
  // 没有 B 站 Cookie、没有订阅、没有接口。
  const http = missingRequirements(settings, { harness: false })
  assert.ok(http.some(item => item.includes('接口地址')))
  assert.ok(http.some(item => item.includes('接口密钥')))

  const harness = missingRequirements(settings, { harness: true })
  assert.ok(!harness.some(item => item.includes('接口地址')))
  assert.ok(!harness.some(item => item.includes('接口密钥')))
  assert.ok(harness.some(item => item.includes('SESSDATA')))

  // 明确选了接口模式：即使有登录模型也要求。
  const byHttp = missingRequirements({ ...settings, summarySource: 'http' }, { harness: true })
  assert.ok(byHttp.some(item => item.includes('接口密钥')))
})
