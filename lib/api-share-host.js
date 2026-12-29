/**
 * API 共享（合并进知澜估算的 Host 半）。
 *
 * A 机：配置第三方 OpenAI 兼容供应商、启动中转服务、签发连接 Key。
 * B 机：只粘贴 A 机生成的连接 Key，插件自动拉取模型并写入 DSH 的
 *       `@deepseek-ai/dsh-llm-pi-ai/provider` 行（路由名 apishare）。
 *
 * 由知澜估算的 apply() 在 configEditor / credentials 可用时调用；继续使用
 * `$DSH_HOME/data/dsh-api-share/state.json`，所以单独版 API 共享已有的供应商和
 * 访问 Key 可直接沿用。浏览器管理路由仍受 DSH 自带网页鉴权保护；A 机中转只
 * 暴露 `/health`、`/v1/models` 和 `/v1/chat/completions`。
 */
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { StateStore, cleanModelIds, PROVIDER_ID_PATTERN, upsertClientKey } from './store.js'
import {
  accessKeyTail, buildConnectionKey, generateAccessKey,
  normalizeApiBase, normalizeOrigin, parseConnectionKey, ACCESS_KEY_PREFIX, CONNECTION_KEY_PREFIX,
} from './keys.js'
import { HubRuntime, readRequestBody, sendJson } from './hub.js'
import {
  applyRemote, fetchModelsFromEndpoint, fetchUpstreamModels, modelsFromListing, REMOTE_ROUTE,
  remoteRowView, removeRemote, resolveRemoteKey,
} from './remote.js'

const MAX_ACTION_BODY = 1024 * 1024

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}

function dataDirectory() {
  if (process.env.DSH_API_SHARE_DATA_DIR && process.env.DSH_API_SHARE_DATA_DIR.trim()) {
    return process.env.DSH_API_SHARE_DATA_DIR.trim()
  }
  const home = process.env.DSH_HOME && process.env.DSH_HOME.trim()
    ? process.env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh')
  return path.join(home, 'data', 'dsh-api-share')
}

function ipv4Rank(address) {
  if (address.startsWith('192.168.')) return 0
  if (address.startsWith('10.')) return 1
  if (/^172\.(1[6-9]|2\d|3[01])\./u.test(address)) return 2
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./u.test(address)) return 3
  if (address.startsWith('169.254.')) return 9
  return 5
}

export function listAddresses() {
  const found = []
  const seen = new Set()
  let interfaces = {}
  try { interfaces = os.networkInterfaces() } catch { interfaces = {} }
  for (const [iface, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      const family = typeof entry.family === 'string' ? entry.family : String(entry.family)
      if (family !== 'IPv4' && family !== '4') continue
      if (entry.internal || !entry.address || seen.has(entry.address)) continue
      seen.add(entry.address)
      found.push({ name: iface, address: entry.address })
    }
  }
  found.sort((a, b) => ipv4Rank(a.address) - ipv4Rank(b.address) || a.address.localeCompare(b.address))
  return found
}

function effectiveOrigin(server) {
  if (server.publicOrigin) {
    try { return normalizeOrigin(server.publicOrigin) } catch { /* fall through */ }
  }
  if (server.host === '127.0.0.1') return `http://127.0.0.1:${server.port}`
  const first = listAddresses()[0]
  if (first) return `http://${first.address}:${server.port}`
  return `http://127.0.0.1:${server.port}`
}

function isLoopbackOrigin(origin) {
  try {
    const hostname = new URL(origin).hostname
    return hostname === 'localhost' || hostname === '::1' || hostname === '[::1]' || hostname.startsWith('127.')
  } catch {
    return true
  }
}

function validateProviderId(raw) {
  const id = clean(raw, 32)
  if (!PROVIDER_ID_PATTERN.test(id)) {
    throw new Error('供应商标识只能用小写字母、数字、- 和 _，以字母或数字开头，最长 32 位')
  }
  return id
}

function validateModelIds(raw) {
  const models = cleanModelIds(raw)
  if (models.length === 0) throw new Error('至少填写一个模型 ID')
  for (const id of models) {
    if (/[\s\u0000-\u001f\u007f]/u.test(id)) throw new Error(`模型 ID 不能包含空白或控制字符：${id}`)
  }
  return models
}

function sanitizeProvider(provider) {
  return {
    id: provider.id,
    name: provider.name,
    baseURL: provider.baseURL,
    hasKey: Boolean(provider.apiKey),
    keyTail: provider.apiKey ? accessKeyTail(provider.apiKey) : '',
    models: [...provider.models],
    vision: provider.vision === true,
    reasoning: provider.reasoning === true,
    createdAt: provider.createdAt,
    updatedAt: provider.updatedAt,
  }
}

function sanitizeClient(client) {
  return {
    id: client.id,
    name: client.name,
    keyPrefix: client.keyPrefix,
    keyTail: client.keyTail,
    createdAt: client.createdAt,
    lastUsedAt: client.lastUsedAt || null,
    revoked: client.revoked === true,
  }
}

function newClientId() {
  return 'c_' + randomBytes(6).toString('hex')
}

export async function applyApiShare(ctx) {
  const store = new StateStore(path.join(dataDirectory(), 'state.json'))
  store.load()
  const hub = new HubRuntime({
    getState: () => store.state,
    onUsed: (clientId) => store.touchClient(clientId),
  })

  function buildView() {
    const server = store.state.server
    const origin = effectiveOrigin(server)
    const remote = remoteRowView(ctx.configEditor)
    const hint = store.state.remote
    return {
      version: 1,
      server: {
        enabled: server.enabled,
        port: server.port,
        host: server.host,
        lan: server.host === '0.0.0.0',
        publicOrigin: server.publicOrigin,
        status: hub.status(),
        effectiveOrigin: origin,
        addresses: listAddresses().map(item => ({
          name: item.name,
          address: item.address,
          origin: `http://${item.address}:${server.port}`,
        })),
        loopbackOnly: isLoopbackOrigin(origin),
      },
      providers: store.state.providers.map(sanitizeProvider),
      clients: store.state.clients.map(sanitizeClient),
      remote: remote.connected
        ? { ...remote, lastUrl: hint.lastUrl || remote.url, keyTail: hint.keyTail || '', connectedAt: hint.connectedAt || null, modelCount: Array.isArray(remote.models) ? remote.models.length : 0 }
        : { connected: false, lastUrl: hint.lastUrl || '', keyTail: hint.keyTail || '', connectedAt: hint.connectedAt || null, modelCount: hint.modelCount || 0 },
      warnings: [...store.warnings],
    }
  }

  function assertPortFreeForDsh(port, host) {
    if (host !== '0.0.0.0') return
    let webOrigin = ''
    try { webOrigin = ctx.webServer.getOrigin?.() || '' } catch { webOrigin = '' }
    if (!webOrigin) return
    try {
      const parsed = new URL(webOrigin)
      const webPort = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80))
      if (webPort === port) throw new Error(`端口 ${port} 正被 DSH 网页本身使用，请换一个端口`)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('端口 ')) throw error
    }
  }

  async function runAction(action, body) {
    switch (action) {
      case 'saveServer': {
        const port = Number(body.port)
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口必须是 1–65535 的整数')
        const lan = body.lan !== false
        const host = lan ? '0.0.0.0' : '127.0.0.1'
        assertPortFreeForDsh(port, host)
        let publicOrigin = ''
        if (typeof body.publicOrigin === 'string' && body.publicOrigin.trim()) publicOrigin = normalizeOrigin(body.publicOrigin)
        store.mutate(state => {
          state.server = { ...state.server, enabled: body.enabled === true, port, host, publicOrigin }
        })
        const status = await hub.reconcile()
        if (status.error) throw new Error(status.error)
        return {}
      }
      case 'saveProvider': {
        const id = validateProviderId(body.providerId ?? body.id)
        const name = clean(body.name, 80) || id
        const baseURL = normalizeOrigin(clean(body.baseURL, 500))
        const models = validateModelIds(body.models)
        const existing = store.state.providers.find(item => item.id === id)
        const incomingKey = clean(body.apiKey, 1000)
        if (!existing && !incomingKey) throw new Error('请填写上游供应商的 API Key')
        if (store.state.providers.some(item => item.id === id && item !== existing)) throw new Error('供应商标识已存在')
        const now = new Date().toISOString()
        const record = {
          id,
          name,
          baseURL,
          apiKey: incomingKey || existing?.apiKey || '',
          models,
          vision: body.vision === true,
          reasoning: body.reasoning === true,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        }
        store.mutate(state => {
          const index = state.providers.findIndex(item => item.id === id)
          if (index >= 0) state.providers[index] = record
          else state.providers.push(record)
        })
        return { providerId: id }
      }
      case 'deleteProvider': {
        const id = clean(body.providerId ?? body.id, 32)
        if (!store.state.providers.some(item => item.id === id)) throw new Error('找不到这个供应商')
        store.mutate(state => { state.providers = state.providers.filter(item => item.id !== id) })
        return { providerId: id }
      }
      case 'fetchModels': {
        const providerId = clean(body.providerId ?? body.id, 32)
        const existing = store.state.providers.find(item => item.id === providerId)
        const baseURL = clean(body.baseURL, 500) ? normalizeOrigin(clean(body.baseURL, 500)) : existing?.baseURL
        if (!baseURL) throw new Error('请先填写上游 Base URL')
        const apiKey = clean(body.apiKey, 1000) || existing?.apiKey || ''
        if (!apiKey) throw new Error('请先填写上游 API Key')
        const models = await fetchUpstreamModels({ baseURL, apiKey })
        return { models }
      }
      case 'createClient': {
        const name = clean(body.name, 80) || '未命名设备'
        const id = newClientId()
        const key = generateAccessKey()
        const origin = effectiveOrigin(store.state.server)
        store.mutate(state => { upsertClientKey(state, { id, name, key }) })
        const created = store.state.clients.find(item => item.id === id)
        return { connectionKey: buildConnectionKey({ apiBase: normalizeApiBase(origin), key }), client: sanitizeClient(created) }
      }
      case 'rotateClient': {
        const id = clean(body.id, 64)
        const origin = effectiveOrigin(store.state.server)
        const key = generateAccessKey()
        let record = null
        store.mutate(state => {
          const client = state.clients.find(item => item.id === id)
          if (!client) throw new Error('找不到这台设备')
          record = upsertClientKey(state, { id, name: client.name, key })
        })
        return { connectionKey: buildConnectionKey({ apiBase: normalizeApiBase(origin), key }), client: sanitizeClient(record) }
      }
      case 'setClientRevoked': {
        const id = clean(body.id, 64)
        let record = null
        store.mutate(state => {
          const client = state.clients.find(item => item.id === id)
          if (!client) throw new Error('找不到这台设备')
          client.revoked = body.revoked === true
          record = client
        })
        return { client: sanitizeClient(record) }
      }
      case 'deleteClient': {
        const id = clean(body.id, 64)
        if (!store.state.clients.some(item => item.id === id)) throw new Error('找不到这台设备')
        store.mutate(state => { state.clients = state.clients.filter(item => item.id !== id) })
        return { id }
      }
      case 'connectRemote': {
        const raw = clean(body.connectionKey ?? body.key, 20000)
        let apiBase
        let key
        if (raw.startsWith(ACCESS_KEY_PREFIX)) {
          const lastUrl = store.state.remote.lastUrl
          if (!lastUrl) throw new Error('这是访问 Key，但本机还没有记录 A 机地址；请粘贴 A 机生成的完整连接 Key（dsapi1_ 开头）')
          apiBase = normalizeApiBase(lastUrl)
          key = raw
          if (!/^dsas_[A-Za-z0-9_-]{32,}$/u.test(key)) throw new Error('访问 Key 格式不对')
        } else if (raw.startsWith(CONNECTION_KEY_PREFIX)) {
          const parsed = parseConnectionKey(raw)
          apiBase = parsed.apiBase
          key = parsed.key
        } else {
          parseConnectionKey(raw) // throws a precise message
        }
        const models = await fetchModelsFromEndpoint({ apiBase, key, label: 'A 机' })
        const rowConfig = await applyRemote({
          configEditor: ctx.configEditor,
          credentials: ctx.credentials,
          apiBase,
          key,
          models,
        })
        store.mutate(state => {
          state.remote = {
            lastUrl: apiBase,
            keyTail: accessKeyTail(key),
            connectedAt: new Date().toISOString(),
            modelCount: rowConfig.models.length,
          }
        })
        return { apiBase, count: rowConfig.models.length, models: rowConfig.models.map(item => item.id) }
      }
      case 'refreshRemote': {
        const remote = remoteRowView(ctx.configEditor)
        if (!remote.connected) throw new Error('还没有连接到 A 机')
        const key = await resolveRemoteKey(ctx.credentials)
        if (!key) throw new Error('本机凭据里没有连接 Key，请断开后重新连接')
        const models = await fetchModelsFromEndpoint({ apiBase: remote.url, key, label: 'A 机' })
        const rowConfig = await applyRemote({
          configEditor: ctx.configEditor,
          credentials: ctx.credentials,
          apiBase: remote.url,
          key,
          models,
          displayName: remote.displayName,
        })
        store.mutate(state => {
          state.remote = {
            lastUrl: remote.url,
            keyTail: accessKeyTail(key),
            connectedAt: new Date().toISOString(),
            modelCount: rowConfig.models.length,
          }
        })
        return { apiBase: remote.url, count: rowConfig.models.length, models: rowConfig.models.map(item => item.id) }
      }
      case 'disconnectRemote': {
        const result = await removeRemote({ configEditor: ctx.configEditor, credentials: ctx.credentials })
        store.mutate(state => {
          state.remote = { lastUrl: '', keyTail: '', connectedAt: null, modelCount: 0 }
        })
        return { removed: result.removed }
      }
      case 'setDefaultModel': {
        const remote = remoteRowView(ctx.configEditor)
        if (!remote.connected) throw new Error('还没有连接到 A 机')
        const model = clean(body.model, 300)
        if (!model || !remote.models.some(item => item.id === model)) throw new Error('这个模型不在已连接的模型列表里')
        const service = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined
        if (!service || typeof service.saveSelection !== 'function') throw new Error('DSH 默认模型服务不可用，请直接在模型选择器里选择')
        await service.saveSelection({ provider: remote.route || REMOTE_ROUTE, model })
        return { model }
      }
      default:
        throw new Error(`未知操作：${String(action)}`)
    }
  }

  const stateRoute = async (req, res) => {
    try {
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET')
        return sendJson(res, 405, { ok: false, error: 'method not allowed' })
      }
      return sendJson(res, 200, { ok: true, ...buildView() })
    } catch (error) {
      return sendJson(res, 500, { ok: false, error: errorText(error) })
    }
  }

  const actionRoute = async (req, res) => {
    try {
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST')
        return sendJson(res, 405, { ok: false, error: 'method not allowed' })
      }
      const contentType = String(req.headers['content-type'] || '').toLowerCase()
      if (!contentType.includes('application/json')) return sendJson(res, 415, { ok: false, error: 'Content-Type 必须是 application/json' })
      let body
      try {
        body = JSON.parse(await readRequestBody(req, MAX_ACTION_BODY))
      } catch (error) {
        return sendJson(res, error?.status === 413 ? 413 : 400, { ok: false, error: error?.status === 413 ? '请求过大' : '请求体不是合法 JSON' })
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return sendJson(res, 400, { ok: false, error: '请求体必须是 JSON 对象' })
      const action = clean(body.action, 64)
      try {
        const result = await runAction(action, body)
        return sendJson(res, 200, { ok: true, ...result, state: buildView() })
      } catch (error) {
        return sendJson(res, 400, { ok: false, error: errorText(error), state: buildView() })
      }
    } catch (error) {
      return sendJson(res, 500, { ok: false, error: errorText(error) })
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api-share/state',
    auth: 'required',
    handler: stateRoute,
  }), 'api-share: state route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api-share/action',
    auth: 'required',
    handler: actionRoute,
  }), 'api-share: action route')

  ctx.effect(() => () => {
    try { store.flush() } catch { /* best effort on unload */ }
    void hub.stop()
  }, 'api-share: relay cleanup')

  await hub.reconcile()
}

export const __test = { listAddresses, effectiveOrigin, sanitizeProvider, sanitizeClient, modelsFromListing }
