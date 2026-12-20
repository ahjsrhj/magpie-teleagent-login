/**
 * 离线测试：网页模型目录解析、鉴权头、缓存与 magpie 模型映射。
 * 红线：不发真实网络请求、不读真实凭据、不打印 token。
 */
import { test, expect } from 'bun:test'
import {
  MODEL_OPTIONS_URL,
  fetchModelOptions,
  parseModelOptions,
  catalogModelsToMagpie,
  createModelCatalogClient,
} from '../lib/catalog.mjs'

function modelOptionsBody() {
  return {
    code: 0,
    message: 'ok',
    data: {
      language: 'zh-CN',
      version: 'catalog-v1',
      models: [
        {
          model: 'chat-pro',
          display_name: '智能',
          category: 'preset',
          context_limit: null,
          capabilities: { input: { text: true, image: false }, attachment: true },
          points_multiplier: '0.3',
        },
        {
          model: 'xing4.1-preview',
          display_name: 'Xing4.1-Preview',
          category: 'frontier',
          context_limit: { input: 896000, output: 128000, context: 1024000 },
          capabilities: { input: { text: true, image: false }, attachment: true },
          points_multiplier: '',
        },
        {
          model: 'deepseek-v4.1-flash-1214',
          display_name: 'DeepSeek V4.1 Flash 1214',
          category: 'frontier',
          description: 'DeepSeek最新旗舰模型',
          context_limit: { context: 1000000, output: 65536 },
          capabilities: { input: { text: true, image: true }, attachment: true },
          points_multiplier: '0.4',
        },
      ],
    },
  }
}

test('parseModelOptions 解析网页目录并映射 DeepSeek 元数据', () => {
  const models = parseModelOptions(modelOptionsBody())
  expect(models.map((model) => model.id)).toEqual([
    'chat-pro', 'xing4.1-preview', 'deepseek-v4.1-flash-1214',
  ])
  const deepseek = models.find((model) => model.id === 'deepseek-v4.1-flash-1214')
  expect(deepseek).toMatchObject({
    name: 'DeepSeek V4.1 Flash 1214',
    contextWindow: 1_000_000,
    inputWindow: 1_000_000,
    maxTokens: 65_536,
    vision: true,
    rate: 'x0.4',
  })
  const xing = models.find((model) => model.id === 'xing4.1-preview')
  expect(xing.contextWindow).toBe(1_024_000)
  expect(xing.inputWindow).toBe(896_000)
  expect(xing.maxTokens).toBe(128_000)
  expect(xing.rate).toBe('')
  expect(xing.vision).toBe(false)
})

test('parseModelOptions 也接受前端归一化后的 groups 形状', () => {
  const models = parseModelOptions({
    data: {
      groups: [{
        models: [{
          modelID: 'deepseek-v4.1-flash-1214',
          displayName: 'DeepSeek V4.1 Flash 1214',
          limits: { context: 1000000, output: 65536 },
          capabilities: { input: { image: true } },
          creditMultiplier: '0.4',
        }],
      }],
    },
  })
  expect(models).toHaveLength(1)
  expect(models[0].id).toBe('deepseek-v4.1-flash-1214')
  expect(models[0].rate).toBe('x0.4')
})

test('fetchModelOptions 只带 operationToken 鉴权并生成新的时间戳/nonce', async () => {
  let captured = null
  const fetchImpl = async (url, init) => {
    captured = { url, init }
    return new Response(JSON.stringify(modelOptionsBody()), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const result = await fetchModelOptions({
    operationToken: 'portal-token',
    operToken: 'oper-token',
    userId: 'user-1',
    deviceId: 'dev-1',
    jar: { 'x-token': 'sso-token', operationToken: 'stale', bad: 'a;b' },
  }, {
    fetchImpl,
    now: 1_700_000_000_000,
    nonce: 'nonce-1',
  })

  expect(result.ok).toBe(true)
  expect(result.models).toHaveLength(3)
  expect(captured.url).toBe(MODEL_OPTIONS_URL + '?language=zh-CN')
  expect(captured.init.method).toBe('GET')
  const headers = new Headers(captured.init.headers)
  expect(headers.get('x-token')).toBe('portal-token')
  expect(headers.get('x-timestamp')).toBe('1700000000')
  expect(headers.get('x-nonce')).toBe('nonce-1')
  expect(headers.get('x-os-type')).toBe('web')
  expect(headers.get('x-superagent-device-id')).toBe('dev-1')
  expect(headers.get('authorization')).toBeNull()
  expect(headers.get('cookie')).toContain('operationToken=portal-token')
  expect(headers.get('cookie')).toContain('x-token=sso-token')
  expect(headers.get('cookie')).not.toContain('bad=')
})

test('fetchModelOptions 缺少 token 时不发网络请求', async () => {
  let called = false
  const result = await fetchModelOptions({}, {
    fetchImpl: async () => {
      called = true
      return new Response('{}')
    },
  })
  expect(result.ok).toBe(false)
  expect(result.error).toContain('operationToken')
  expect(called).toBe(false)
})

test('fetchModelOptions 把业务错误与 HTTP 错误转成结构化失败', async () => {
  const business = await fetchModelOptions({ operationToken: 'token' }, {
    fetchImpl: async () => new Response(JSON.stringify({
      code: 40105,
      message: '您的请求疑似攻击请求，请稍后重试',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  })
  expect(business.ok).toBe(false)
  expect(business.code).toBe(40105)
  expect(business.error).toContain('40105')

  const http = await fetchModelOptions({ operationToken: 'token' }, {
    fetchImpl: async () => new Response(JSON.stringify({
      code: '4001',
      message: '当前令牌是否存在',
    }), { status: 401, headers: { 'Content-Type': 'application/json' } }),
  })
  expect(http.ok).toBe(false)
  expect(http.status).toBe(401)
  expect(http.error).toContain('HTTP 401')
  expect(http.error).toContain('当前令牌是否存在')
})

test('catalogModelsToMagpie 只输出接口返回的模型，不注入本地静态目录', () => {
  const models = parseModelOptions(modelOptionsBody())
  const deepseekOnly = catalogModelsToMagpie(models.filter((model) => model.id === 'deepseek-v4.1-flash-1214'))

  expect(Object.keys(deepseekOnly)).toEqual(['deepseek-v4.1-flash-1214'])
  const deepseek = deepseekOnly['deepseek-v4.1-flash-1214']
  expect(deepseek.name).toBe('DeepSeek V4.1 Flash 1214 · x0.4')
  expect(deepseek.rate).toBe('x0.4')
  expect(deepseek.limit).toEqual({ context: 1_000_000, input: 1_000_000, output: 65_536 })
  expect(deepseek.modalities.input).toEqual(['text', 'image'])
  expect(deepseek.capabilities.input.image).toBe(true)
  expect(deepseek.description).toBe('DeepSeek最新旗舰模型')

  const all = catalogModelsToMagpie(models)
  expect(Object.keys(all).sort()).toEqual([
    'chat-pro', 'deepseek-v4.1-flash-1214', 'xing4.1-preview',
  ])
  const xing = all['xing4.1-preview']
  expect(xing.name).toBe('Xing4.1-Preview')
  expect(xing.rate).toBeUndefined()
  expect(xing.modalities.input).toEqual(['text'])
  expect(all['chat-pro'].rate).toBe('x0.3')
})

test('createModelCatalogClient 按账号缓存并合并并发请求', async () => {
  let calls = 0
  const client = createModelCatalogClient({
    ttlMs: 60_000,
    fetchImpl: async () => {
      calls += 1
      return new Response(JSON.stringify(modelOptionsBody()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })
  const auth = { operationToken: 'portal-token' }

  const [first, second] = await Promise.all([
    client.get(auth, { scope: 'acc-1' }),
    client.get(auth, { scope: 'acc-1' }),
  ])
  expect(first.ok).toBe(true)
  expect(second.ok).toBe(true)
  expect(calls).toBe(1)
  expect(client.knownIds('acc-1').has('deepseek-v4.1-flash-1214')).toBe(true)

  await client.get(auth, { scope: 'acc-2' })
  expect(calls).toBe(2)
})
