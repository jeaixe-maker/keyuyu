/**
 * 用 Harness 自己登录的模型写总结。
 *
 * 用户只登录了 DeepSeek，不该再让他填一份 API 密钥：这里直接走宿主已经注册好、
 * 带登录凭据的 `ctx.llm`，和对话用的是同一条路由；接口地址 + 密钥只在
 * `summarySource = 'http'` 时才用。
 * @module @keyuyu/dsh-keyuyu/host/llm
 */

/** 账户登录的 provider 排在前：不用另配密钥。 */
const PREFERRED = ['deepseek-account', 'deepseek-official']

/**
 * provider 的优先顺序：越靠前越优先。
 * @param {string} id provider id
 * @returns {number} 排序权重
 */
function rank(id) {
  const index = PREFERRED.indexOf(id)
  return index === -1 ? PREFERRED.length : index
}

/**
 * 挑一条可用的模型路由。
 * @param {object | undefined} llm 宿主的 llm 服务
 * @param {{ provider?: string, model?: string }} [preferred] 设置里显式指定的路由
 * @returns {Promise<{ provider: string, model: string } | undefined>} 没有可用模型时 undefined
 */
export async function pickRoute(llm, preferred = {}) {
  if (llm === undefined || llm === null || typeof llm.listProviders !== 'function') return undefined
  const chosenProvider = typeof preferred.provider === 'string' ? preferred.provider.trim() : ''
  const chosenModel = typeof preferred.model === 'string' ? preferred.model.trim() : ''
  if (chosenProvider !== '' && chosenModel !== '') return { provider: chosenProvider, model: chosenModel }

  let providers = []
  try {
    providers = [...llm.listProviders()]
  } catch {
    return undefined
  }
  providers.sort((left, right) => rank(left.id) - rank(right.id))
  for (const provider of providers) {
    try {
      const models = await llm.listModels(provider.id)
      const model = models[0]
      if (model !== undefined && typeof model.id === 'string') {
        return { provider: provider.id, model: chosenModel !== '' ? chosenModel : model.id }
      }
    } catch { /* 这个 provider 列不出模型就换下一个 */ }
  }
  return undefined
}

/**
 * 一次纯文本补全，走 Harness 的模型路由。
 * @param {object} llm 宿主的 llm 服务
 * @param {{ provider: string, model: string }} route 已解析的路由
 * @param {{ system: string, user: string, maxTokens?: number, signal?: AbortSignal }} input 请求
 * @returns {Promise<string>} 模型返回的纯文本
 * @throws 当路由不可用、模型报错或返回空内容时
 */
export async function harnessComplete(llm, route, input) {
  if (llm === undefined || llm === null || typeof llm.prepareCall !== 'function') {
    throw new Error('Harness 的模型服务还没就绪')
  }
  const maxTokens = input.maxTokens ?? 2500
  // 推理档位会先把预算烧在思考上，正文一个字都不剩：总结这类任务关掉它。
  const prepare = effort => llm.prepareCall(
    effort === undefined
      ? { provider: route.provider, model: route.model, maxTokens }
      : { provider: route.provider, model: route.model, maxTokens, reasoningEffort: effort },
    input.signal,
  )
  let call
  try {
    call = await prepare('off')
  } catch { /* 有些模型不支持显式关闭推理，退回默认档位 */ }
  if (call === undefined) call = await prepare(undefined)
  const messages = [{ role: 'user', content: [{ type: 'text', text: input.user }] }]
  // 有的适配器发的是 delta 流，有的是整块 block-end；两种都收。
  const byIndex = new Map()
  const seen = new Set()
  for await (const chunk of call.stream({
    ...call.config,
    messages,
    system: input.system,
    signal: input.signal,
  })) {
    seen.add(chunk.type)
    if (chunk.type === 'text-delta') {
      byIndex.set(chunk.index, `${byIndex.get(chunk.index) ?? ''}${chunk.text}`)
    } else if (chunk.type === 'block-end') {
      const block = chunk.block
      if (block !== null && typeof block === 'object' && block.type === 'text'
        && typeof block.text === 'string' && block.text !== '') {
        byIndex.set(chunk.index, block.text)
      }
    } else if (chunk.type === 'finish' && (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted')) {
      throw new Error(`模型调用失败：${(chunk.reason.failure && chunk.reason.failure.message) || chunk.reason.kind}`)
    }
  }
  const text = [...byIndex.keys()]
    .sort((left, right) => left - right)
    .map(index => byIndex.get(index))
    .join('\n')
    .trim()
  if (text === '') {
    const kinds = [...seen].join('、') || '一个也没有'
    const hint = seen.has('reasoning-delta') ? '（只有思考、没有正文：把推理档位关掉或调大 maxTokens）' : ''
    throw new Error(`模型返回了空内容${hint}（收到的事件：${kinds}）`)
  }
  return text
}
