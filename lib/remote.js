/**
 * B-side integration with DSH's pi-ai adapter. Connecting writes one provider
 * row (`api-share-remote`) whose base URL is A's hub and whose key is stored in
 * DSH's credential store under a reference; the access key itself never goes
 * into the YAML config.
 */
import { normalizeApiBase } from './keys.js'

export const REMOTE_ROW_ID = 'api-share-remote'
export const REMOTE_ROUTE = 'apishare'
export const REMOTE_DISPLAY_NAME = 'API 共享'
export const REMOTE_KEY_REF = 'DSH_API_SHARE_REMOTE_KEY'
export const REMOTE_PLUGIN_NAME = '@deepseek-ai/dsh-llm-pi-ai/provider'

function positiveInt(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined
}

/** Normalize an OpenAI-style model listing plus the extra fields our hub adds. */
export function modelsFromListing(payload) {
  const list = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload?.models)
      ? payload.models
      : Array.isArray(payload)
        ? payload
        : []
  const out = []
  const seen = new Set()
  for (const item of list) {
    if (typeof item === 'string') {
      const id = item.trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      out.push({ id, name: id })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const rawId = typeof item.id === 'string' ? item.id.trim() : typeof item.name === 'string' ? item.name.trim() : ''
    let id = rawId
    if (id.startsWith('models/')) id = id.slice('models/'.length)
    if (!id || seen.has(id)) continue
    seen.add(id)
    const model = { id }
    const display = typeof item.display_name === 'string' ? item.display_name : typeof item.displayName === 'string' ? item.displayName : ''
    const rawName = typeof item.name === 'string' ? item.name.trim() : ''
    let name = display.trim() || (rawName && rawName !== rawId ? rawName : '')
    if (name.startsWith('models/')) name = name.slice('models/'.length)
    model.name = name && name !== id ? name : id

    const contextWindow = positiveInt(item.context_window) ?? positiveInt(item.contextWindow) ?? positiveInt(item.context_length) ?? positiveInt(item.inputTokenLimit)
    if (contextWindow) model.contextWindow = contextWindow
    const maxTokens = positiveInt(item.max_tokens) ?? positiveInt(item.maxTokens) ?? positiveInt(item.outputTokenLimit)
    if (maxTokens) model.maxTokens = maxTokens

    if (Array.isArray(item.input)) {
      const modalities = item.input.filter(value => value === 'text' || value === 'image')
      if (modalities.length) model.input = [...new Set(modalities)]
    } else if (item.vision === true || item.capabilities?.vision === true) {
      model.input = ['text', 'image']
    }
    if (item.reasoning === true || item.capabilities?.reasoning === true) model.reasoning = true
    else if (item.reasoning === false) model.reasoning = false
    out.push(model)
    if (out.length >= 500) break
  }
  return out
}

function networkMessage(error) {
  const cause = error?.cause
  const code = cause?.code || error?.code
  if (code === 'ECONNREFUSED') return '连接被拒绝（ECONNREFUSED）'
  if (code === 'ENOTFOUND') return '域名无法解析（ENOTFOUND）'
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return '连接超时'
  if (code === 'CERT_HAS_EXPIRED') return 'HTTPS 证书已过期'
  if (code === 'DEPTH_ZERO_SELF_SIGNED_CERT' || code === 'SELF_SIGNED_CERT_IN_CHAIN') return 'HTTPS 证书不受信任（自签名）'
  return error?.message ? String(error.message) : '网络错误'
}

/**
 * GET {apiBase}/models with a bearer key. `apiBase` must already end in /v1.
 * Returns normalized models or throws a user-presentable Error.
 */
export async function fetchModelsFromEndpoint({ apiBase, key, fetchImpl = globalThis.fetch, timeoutMs = 15000, label = 'A 机' }) {
  const base = normalizeApiBase(apiBase)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  if (typeof timer.unref === 'function') timer.unref()
  let response
  try {
    response = await fetchImpl(`${base}/models`, {
      method: 'GET',
      headers: {
        'accept': 'application/json',
        'authorization': `Bearer ${key}`,
        'user-agent': 'dsh-api-share/1.0.0',
      },
      signal: controller.signal,
    })
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`${label}没有在 ${Math.round(timeoutMs / 1000)} 秒内响应，请检查地址和网络`)
    throw new Error(`无法连接${label}（${base}）：${networkMessage(error)}`)
  } finally {
    clearTimeout(timer)
  }

  const raw = await response.text()
  let payload = null
  try { payload = raw ? JSON.parse(raw) : null } catch { /* handled below */ }
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || (raw ? raw.slice(0, 200) : '') || `HTTP ${response.status}`
    if (response.status === 401 || response.status === 403) throw new Error(`${label}拒绝了访问 Key（HTTP ${response.status}）：${message}`)
    if (response.status === 404) throw new Error(`${label}没有 /v1/models 接口（HTTP 404），请确认地址以 /v1 结尾`)
    throw new Error(`${label}返回 HTTP ${response.status}：${message}`)
  }
  if (payload === null) throw new Error(`${label}返回的内容不是 JSON，请确认地址指向 A 机或 OpenAI 兼容接口`)
  const models = modelsFromListing(payload)
  if (models.length === 0) throw new Error(`${label}没有返回任何可用模型`)
  return models
}

/** A-side "fetch models from upstream provider" helper. */
export async function fetchUpstreamModels({ baseURL, apiKey, fetchImpl = globalThis.fetch, timeoutMs = 20000 }) {
  const base = normalizeApiBase(baseURL)
  const models = await fetchModelsFromEndpoint({ apiBase: base, key: apiKey, fetchImpl, timeoutMs, label: '上游供应商' })
  return models.map(model => model.id)
}

/** Build the exact config for one `@deepseek-ai/dsh-llm-pi-ai/provider` row. */
export function buildRemoteRowConfig({ apiBase, models, keyRef = REMOTE_KEY_REF, displayName = REMOTE_DISPLAY_NAME }) {
  const base = normalizeApiBase(apiBase)
  if (!Array.isArray(models) || models.length === 0) throw new Error('没有可接入的模型')
  const list = []
  for (const model of models) {
    const id = typeof model === 'string' ? model : model?.id
    if (typeof id !== 'string' || !id.trim()) continue
    const entry = { id: id.trim(), name: typeof model?.name === 'string' && model.name.trim() ? model.name.trim() : id.trim() }
    const contextWindow = positiveInt(model?.contextWindow)
    if (contextWindow) entry.contextWindow = contextWindow
    const maxTokens = positiveInt(model?.maxTokens)
    if (maxTokens) entry.maxTokens = maxTokens
    if (Array.isArray(model?.input) && model.input.length) {
      entry.input = [...new Set(model.input.filter(value => value === 'text' || value === 'image'))]
    }
    if (model?.reasoning === true) entry.reasoningEfforts = { low: 'low', medium: 'medium', high: 'high' }
    else if (model?.reasoning === false) entry.reasoningEfforts = false
    list.push(entry)
  }
  if (list.length === 0) throw new Error('没有可接入的模型')
  return {
    provider: REMOTE_ROUTE,
    displayName: displayName || REMOTE_DISPLAY_NAME,
    apiKeyEnv: keyRef,
    api: 'openai-completions',
    baseURL: base,
    models: list,
  }
}

export function findRemoteEntry(configEditor) {
  try {
    return configEditor?.entries?.().find(entry => entry?.options?.id === REMOTE_ROW_ID)
  } catch {
    return undefined
  }
}

/** Inspect the live provider row so the UI reflects DSH's real state. */
export function remoteRowView(configEditor) {
  const entry = findRemoteEntry(configEditor)
  if (!entry) return { connected: false }
  const config = entry.options?.config && typeof entry.options.config === 'object' ? entry.options.config : {}
  const rawModels = Array.isArray(config.models) ? config.models : []
  const models = rawModels
    .map(item => {
      if (typeof item === 'string') return { id: item, name: item }
      const id = typeof item?.id === 'string' ? item.id : ''
      return id ? { id, name: typeof item.name === 'string' && item.name ? item.name : id } : null
    })
    .filter(Boolean)
  return {
    connected: true,
    rowId: REMOTE_ROW_ID,
    route: typeof config.provider === 'string' ? config.provider : REMOTE_ROUTE,
    url: typeof config.baseURL === 'string' ? config.baseURL : '',
    displayName: typeof config.displayName === 'string' && config.displayName ? config.displayName : REMOTE_DISPLAY_NAME,
    models,
  }
}

/**
 * Store the access key in DSH credentials and insert or update the provider
 * row. `configEditor` and `credentials` are the live Host services.
 */
export async function applyRemote({ configEditor, credentials, apiBase, key, models, displayName = REMOTE_DISPLAY_NAME }) {
  if (!configEditor) throw new Error('DSH 配置编辑服务不可用，无法写入模型路由')
  if (!credentials) throw new Error('DSH 凭据服务不可用，无法保存访问 Key')
  const rowConfig = buildRemoteRowConfig({ apiBase, models, displayName })
  await credentials.set(REMOTE_KEY_REF, key)
  const existing = findRemoteEntry(configEditor)
  if (existing) {
    await configEditor.editRow(existing, () => rowConfig)
  } else {
    await configEditor.insert({ id: REMOTE_ROW_ID, name: REMOTE_PLUGIN_NAME, config: rowConfig })
  }
  return rowConfig
}

export async function resolveRemoteKey(credentials) {
  if (!credentials) return ''
  const hit = await credentials.resolve(REMOTE_KEY_REF)
  return typeof hit?.value === 'string' ? hit.value : ''
}

export async function removeRemote({ configEditor, credentials }) {
  const existing = findRemoteEntry(configEditor)
  let removed = false
  if (existing) {
    await configEditor.remove(existing)
    removed = true
  }
  try {
    await credentials?.unset?.(REMOTE_KEY_REF)
  } catch {
    // The row is already gone; a leftover credential cannot route requests.
  }
  return { removed }
}
