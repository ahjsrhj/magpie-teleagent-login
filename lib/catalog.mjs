/**
 * TeleAgent 网页端模型目录（model-options）客户端。
 *
 * 网页端用 operationToken + x-token 调这个只读接口，不走聊天网关的两步 HMAC；
 * 每次请求仍需新的秒级时间戳和 nonce。目录读取失败时返回空目录。
 */
import crypto from 'node:crypto'
import { TELEAI_ORIGIN, TELEAI_API_PREFIX } from './models.mjs'

export const MODEL_OPTIONS_PATH = '/api/v1/model-options'
export const MODEL_OPTIONS_URL = TELEAI_ORIGIN + TELEAI_API_PREFIX + MODEL_OPTIONS_PATH

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_TTL_MS = 5 * 60_000
const DEFAULT_ERROR_TTL_MS = 30_000

function finiteNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function normalizeRate(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return `x${value}`
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (/^x/i.test(trimmed)) return trimmed
  return /^\d+(?:\.\d+)?$/.test(trimmed) ? `x${trimmed}` : ''
}

function safeCookie(name, value) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(name)) return false
  if (typeof value !== 'string' || value.length === 0 || value.length > 8192) return false
  return !/[;\r\n]/.test(value)
}

function cookieHeaderOf(auth) {
  const jar = { ...(auth?.jar && typeof auth.jar === 'object' ? auth.jar : {}) }
  if (auth?.operToken) jar.operToken = auth.operToken
  if (auth?.operationToken) jar.operationToken = auth.operationToken
  if (auth?.userId) jar.userId = auth.userId
  return Object.entries(jar)
    .filter(([name, value]) => safeCookie(name, value))
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
}

export function normalizeCatalogModel(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = String(raw.model ?? raw.modelID ?? raw.id ?? '').trim()
  if (!id) return null

  const limits = raw.context_limit && typeof raw.context_limit === 'object'
    ? raw.context_limit
    : raw.limits && typeof raw.limits === 'object'
      ? raw.limits
      : {}
  const contextWindow = finiteNumber(limits.context ?? raw.contextWindow)
  const maxTokens = finiteNumber(limits.output ?? raw.maxTokens)
  const inputWindow = finiteNumber(limits.input) ?? contextWindow
  const capabilities = raw.capabilities && typeof raw.capabilities === 'object'
    ? raw.capabilities
    : {}
  const vision = capabilities.input?.image === true
  const name = String(raw.display_name ?? raw.displayName ?? raw.name ?? id).trim() || id

  return {
    id,
    name,
    contextWindow,
    inputWindow,
    maxTokens,
    vision,
    rate: normalizeRate(raw.points_multiplier ?? raw.creditMultiplier ?? raw.rate),
    category: typeof raw.category === 'string' ? raw.category : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    isDefault: raw.is_default === true || raw.isDefault === true,
  }
}

export function parseModelOptions(json) {
  const data = json?.data && typeof json.data === 'object' ? json.data : json
  const rawModels = Array.isArray(data?.models)
    ? data.models
    : Array.isArray(data?.groups)
      ? data.groups.flatMap((group) => Array.isArray(group?.models) ? group.models : [])
      : []
  return rawModels.map(normalizeCatalogModel).filter(Boolean)
}

export async function fetchModelOptions(auth, {
  language = 'zh-CN',
  fetchImpl,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  now = Date.now(),
  nonce = crypto.randomUUID(),
} = {}) {
  const token = typeof auth?.operationToken === 'string' ? auth.operationToken.trim() : ''
  if (!token) {
    return { ok: false, status: 0, models: [], error: '缺少门户 operationToken' }
  }

  const doFetch = typeof fetchImpl === 'function'
    ? fetchImpl
    : (input, init) => globalThis.fetch(input, init)
  if (typeof doFetch !== 'function') {
    return { ok: false, status: 0, models: [], error: '当前环境没有可用的 fetch' }
  }

  const url = new URL(MODEL_OPTIONS_URL)
  url.searchParams.set('language', language)
  const headers = {
    Accept: '*/*',
    'Content-Type': 'application/json',
    'X-Timestamp': String(Math.floor(Number(now) / 1000)),
    'X-Nonce': String(nonce),
    'X-OS-Type': 'web',
    'X-Token': token,
    Referer: TELEAI_ORIGIN + '/teleagent',
    'User-Agent': 'Mozilla/5.0 (compatible; TeleAgent magpie plugin)',
  }
  if (auth?.deviceId) headers['X-SuperAgent-Device-Id'] = String(auth.deviceId)
  const cookie = cookieHeaderOf({ ...auth, operationToken: token })
  if (cookie) headers.Cookie = cookie

  let response
  try {
    response = await doFetch(url.toString(), {
      method: 'GET',
      headers,
      signal: typeof globalThis.AbortSignal?.timeout === 'function'
        ? globalThis.AbortSignal.timeout(timeoutMs)
        : undefined,
    })
  } catch (error) {
    return {
      ok: false,
      status: 0,
      models: [],
      error: `请求模型目录失败：${String(error?.message ?? error)}`,
    }
  }

  const status = Number(response?.status ?? 0)
  let text = ''
  try {
    text = typeof response?.text === 'function' ? await response.text() : ''
  } catch {}
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {}

  if (!response?.ok) {
    const detail = json?.message ?? json?.msg ?? json?.error?.message ?? ''
    return {
      ok: false,
      status,
      models: [],
      code: json?.code,
      error: detail ? `HTTP ${status}：${detail}` : `HTTP ${status}`,
    }
  }
  if (!json || typeof json !== 'object') {
    return { ok: false, status, models: [], error: '模型目录响应不是 JSON' }
  }

  const code = json.code
  const accepted = json.success === true ||
    code === undefined ||
    Number(code) === 0 ||
    Number(code) === 200
  if (!accepted) {
    const detail = json.message ?? json.msg ?? ''
    return {
      ok: false,
      status,
      models: [],
      code,
      error: `${code}${detail ? ` ${detail}` : ''}`.trim(),
    }
  }

  const models = parseModelOptions(json)
  if (models.length === 0) {
    return { ok: false, status, models: [], code, error: '模型目录为空' }
  }
  const data = json.data && typeof json.data === 'object' ? json.data : json
  return {
    ok: true,
    status,
    models,
    language: data.language ?? language,
    version: data.version ?? '',
  }
}

export function catalogModelToMagpie(model) {
  const out = {
    id: model.id,
    name: model.rate ? `${model.name} · ${model.rate}` : model.name,
    reasoning: true,
    tool_call: true,
    attachment: model.vision,
    modalities: {
      input: model.vision ? ['text', 'image'] : ['text'],
      output: ['text'],
    },
    interleaved: { field: 'reasoning_content' },
    capabilities: {
      reasoning: true,
      toolcall: true,
      attachment: model.vision,
      input: { text: true, ...(model.vision ? { image: true } : {}) },
      output: { text: true },
      interleaved: true,
    },
  }
  const limit = {}
  if (model.contextWindow !== undefined) limit.context = model.contextWindow
  if (model.inputWindow !== undefined) limit.input = model.inputWindow
  if (model.maxTokens !== undefined) limit.output = model.maxTokens
  if (Object.keys(limit).length > 0) out.limit = limit
  if (model.rate) out.rate = model.rate
  if (model.description) out.description = model.description
  return out
}

export function catalogModelsToMagpie(catalogModels) {
  const out = {}
  for (const model of catalogModels ?? []) {
    if (!model?.id) continue
    out[model.id] = catalogModelToMagpie(model)
  }
  return out
}

export function createModelCatalogClient({
  fetchImpl: defaultFetchImpl,
  ttlMs = DEFAULT_TTL_MS,
  errorTtlMs = DEFAULT_ERROR_TTL_MS,
} = {}) {
  const cache = new Map()
  const inflight = new Map()

  function keyOf(scope) {
    return scope || 'default'
  }

  async function get(auth, { scope = '', fetchImpl } = {}) {
    const key = keyOf(scope)
    const cached = cache.get(key)
    if (cached && cached.expiresAt > Date.now()) return cached.result
    if (inflight.has(key)) return inflight.get(key)

    const promise = fetchModelOptions(auth, { fetchImpl: fetchImpl ?? defaultFetchImpl })
      .then((result) => {
        cache.set(key, {
          result,
          expiresAt: Date.now() + (result.ok ? ttlMs : errorTtlMs),
        })
        return result
      })
      .catch((error) => {
        const result = {
          ok: false,
          status: 0,
          models: [],
          error: String(error?.message ?? error),
        }
        cache.set(key, { result, expiresAt: Date.now() + errorTtlMs })
        return result
      })
      .finally(() => {
        inflight.delete(key)
      })

    inflight.set(key, promise)
    return promise
  }

  function knownIds(scope) {
    const cached = cache.get(keyOf(scope))
    if (!cached?.result?.ok) return new Set()
    return new Set(cached.result.models.map((model) => model.id))
  }

  function clear() {
    cache.clear()
    inflight.clear()
  }

  return { get, knownIds, clear }
}
