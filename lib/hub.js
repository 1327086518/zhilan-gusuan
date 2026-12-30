/**
 * A-side relay: an OpenAI-compatible endpoint protected by access keys issued
 * from the plugin. Requests are forwarded to the configured third-party
 * provider, and only the upstream provider sees that provider's real key.
 */
import http from 'node:http'
import { accessKeyMatches, normalizeApiBase } from './keys.js'

export const HUB_VERSION = '1.1.0'
export const MAX_REQUEST_BYTES = 25 * 1024 * 1024

export function sendJson(res, status, value, headers = {}) {
  if (res.headersSent) {
    res.end()
    return
  }
  const body = Buffer.from(JSON.stringify(value), 'utf8')
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-length', String(body.length))
  for (const [name, headerValue] of Object.entries(headers)) res.setHeader(name, headerValue)
  res.end(body)
}

export function openaiError(res, status, message, type = 'invalid_request_error', code = null, headers = {}) {
  return sendJson(res, status, { error: { message, type, code } }, headers)
}

function bearerToken(req) {
  const raw = req.headers.authorization
  if (typeof raw !== 'string') return ''
  const match = /^Bearer\s+(.+)$/iu.exec(raw.trim())
  return match ? match[1].trim() : ''
}

export function findAuthorizedClient(state, token) {
  if (!token) return null
  for (const client of state.clients ?? []) {
    if (client.revoked) continue
    if (accessKeyMatches(token, client.keyHash)) return client
  }
  return null
}

/** Flat catalog exposed to B: `<providerId>/<upstreamModelId>`. */
export function buildModelCatalog(state) {
  const data = []
  for (const provider of state.providers ?? []) {
    for (const modelId of provider.models ?? []) {
      const entry = {
        id: `${provider.id}/${modelId}`,
        object: 'model',
        created: 0,
        owned_by: provider.id,
        name: `${provider.name || provider.id} · ${modelId}`,
      }
      if (provider.vision) entry.input = ['text', 'image']
      if (provider.reasoning) entry.reasoning = true
      data.push(entry)
    }
  }
  return data
}

/**
 * Resolve a requested catalog id to the provider and upstream model id.
 * Accepts the namespaced id first, then a unique bare upstream id.
 */
export function resolveCatalogModel(state, requested) {
  const text = String(requested ?? '')
  if (!text) return null
  const providers = state.providers ?? []
  const slash = text.indexOf('/')
  if (slash > 0) {
    const providerId = text.slice(0, slash)
    const modelId = text.slice(slash + 1)
    const provider = providers.find(item => item.id === providerId)
    if (provider && provider.models.includes(modelId)) return { provider, modelId }
  }
  const matches = []
  for (const provider of providers) {
    if (provider.models.includes(text)) matches.push({ provider, modelId: text })
  }
  return matches.length === 1 ? matches[0] : null
}

/**
 * Providers that can serve the same upstream model id, in failover order.
 * The provider encoded in the requested namespaced model id is always tried
 * first; every other keyed provider listing the same id is a fallback.
 */
export function buildFailoverCandidates(state, primary, modelId) {
  const out = []
  const seen = new Set()
  const add = (provider) => {
    if (!provider || !provider.apiKey || seen.has(provider.id)) return
    if (!Array.isArray(provider.models) || !provider.models.includes(modelId)) return
    seen.add(provider.id)
    out.push(provider)
  }
  add(primary)
  for (const provider of state.providers ?? []) add(provider)
  return out
}

/**
 * Decide whether an upstream failure is a provider/account availability
 * problem that another provider may be able to handle. Caller must only use
 * this before any part of a response has been sent to the client.
 */
export function isFailoverResponse(status, bodyText = '') {
  if (status === 401 || status === 402 || status === 403 || status === 404 || status === 408 || status === 409 || status === 425 || status === 429 || status >= 500) {
    return true
  }
  if (status >= 400 && status < 500) {
    return /insufficient[_ -]?quota|quota|rate[_ -]?limit|throttl|too many requests|access[_ -]?denied|arrearage|overdue|balance|billing|欠费|余额|额度|配额|限流|未开通|未授权/iu.test(String(bodyText || ''))
  }
  return false
}

export async function readRequestBody(req, limit = MAX_REQUEST_BYTES) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > limit) {
      const error = new Error('请求体过大')
      error.status = 413
      throw error
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function waitForDrain(res) {
  return new Promise((resolve) => {
    const done = () => {
      res.off('drain', done)
      res.off('close', done)
      res.off('error', done)
      resolve()
    }
    res.once('drain', done)
    res.once('close', done)
    res.once('error', done)
  })
}

function upstreamMessage(error) {
  if (error?.name === 'AbortError') return '请求已取消'
  const cause = error?.cause
  const code = cause?.code || error?.code
  if (code === 'ECONNREFUSED') return '上游拒绝连接（ECONNREFUSED）'
  if (code === 'ENOTFOUND') return '上游域名无法解析（ENOTFOUND）'
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return '连接上游超时'
  if (code === 'CERT_HAS_EXPIRED') return '上游 HTTPS 证书已过期'
  return error?.message ? String(error.message) : '未知网络错误'
}

async function handleModels(req, res, state) {
  if (req.method !== 'GET') {
    res.setHeader('allow', 'GET')
    return openaiError(res, 405, '请使用 GET', 'invalid_request_error', 'method_not_allowed')
  }
  const data = buildModelCatalog(state)
  return sendJson(res, 200, { object: 'list', data })
}

async function handleChat(req, res, state, { fetchImpl, client, onUsed, logger }) {
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST')
    return openaiError(res, 405, '请使用 POST', 'invalid_request_error', 'method_not_allowed')
  }
  const contentType = String(req.headers['content-type'] || '')
  if (!contentType.toLowerCase().includes('application/json')) {
    return openaiError(res, 415, 'Content-Type 必须是 application/json')
  }
  let raw
  try {
    raw = await readRequestBody(req)
  } catch (error) {
    return openaiError(res, error.status || 400, error.message || '读取请求失败')
  }
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    return openaiError(res, 400, '请求体不是合法 JSON')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return openaiError(res, 400, '请求体必须是 JSON 对象')
  }
  if (typeof payload.model !== 'string' || !payload.model) {
    return openaiError(res, 400, '缺少 model 字段')
  }
  const found = resolveCatalogModel(state, payload.model)
  if (!found) {
    return openaiError(res, 404, `模型不存在或已下线：${payload.model}`, 'invalid_request_error', 'model_not_found')
  }
  const { provider: primaryProvider, modelId } = found
  const candidates = buildFailoverCandidates(state, primaryProvider, modelId)
  if (candidates.length === 0) {
    return openaiError(res, 502, `A 机上的供应商 ${primaryProvider.name || primaryProvider.id} 还没有保存 API Key`, 'upstream_error', 'provider_without_key')
  }

  // Notify only after authorization passes; failures here never block the relay.
  try { onUsed?.(client.id) } catch (error) { logger?.warn?.('[api-share] touch client failed:', error?.message || error) }

  const outBody = { ...payload, model: modelId }
  const controller = new AbortController()
  const abortIfUnfinished = () => {
    if (!res.writableEnded) controller.abort()
  }
  res.on('close', abortIfUnfinished)

  let success = null
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]
    const hasMore = index + 1 < candidates.length
    let upstream
    try {
      upstream = await fetchImpl(`${normalizeApiBase(candidate.baseURL)}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'accept': typeof req.headers.accept === 'string' && req.headers.accept ? req.headers.accept : 'application/json',
          'authorization': `Bearer ${candidate.apiKey}`,
          'user-agent': `dsh-api-share/${HUB_VERSION}`,
        },
        body: JSON.stringify(outBody),
        signal: controller.signal,
      })
    } catch (error) {
      if (controller.signal.aborted) {
        res.off('close', abortIfUnfinished)
        if (!res.writableEnded) res.destroy()
        return
      }
      const message = upstreamMessage(error)
      logger?.warn?.(`[api-share] upstream ${candidate.id} failed: ${message}${hasMore ? `; trying next provider for ${modelId}` : ''}`)
      if (hasMore) continue
      res.off('close', abortIfUnfinished)
      res.setHeader('x-api-share-attempts', String(index + 1))
      return openaiError(res, 502, `A 机连接上游 ${candidate.name || candidate.id} 失败：${message}`, 'upstream_error', 'upstream_unreachable')
    }

    if (!upstream.ok) {
      let bodyText = ''
      try {
        bodyText = await upstream.text()
      } catch (error) {
        if (controller.signal.aborted) {
          res.off('close', abortIfUnfinished)
          if (!res.writableEnded) res.destroy()
          return
        }
        logger?.warn?.(`[api-share] upstream ${candidate.id} error body failed: ${upstreamMessage(error)}`)
      }
      if (isFailoverResponse(upstream.status, bodyText) && hasMore) {
        logger?.warn?.(`[api-share] upstream ${candidate.id} returned HTTP ${upstream.status} for ${modelId}; trying next provider`)
        continue
      }
      res.off('close', abortIfUnfinished)
      res.statusCode = upstream.status
      res.setHeader('content-type', upstream.headers.get('content-type') || 'application/json')
      res.setHeader('cache-control', upstream.headers.get('cache-control') || 'no-store')
      const retryAfter = upstream.headers.get('retry-after')
      if (retryAfter) res.setHeader('retry-after', retryAfter)
      const requestId = upstream.headers.get('x-request-id')
      if (requestId) res.setHeader('x-request-id', requestId)
      res.setHeader('x-api-share-provider', candidate.id)
      res.setHeader('x-api-share-attempts', String(index + 1))
      if (index > 0) res.setHeader('x-api-share-failover', '1')
      res.end(bodyText)
      return
    }

    success = { upstream, candidate, attempt: index + 1 }
    break
  }

  if (!success) {
    res.off('close', abortIfUnfinished)
    return openaiError(res, 502, 'A 机没有可用的上游供应商', 'upstream_error', 'no_upstream')
  }
  const { upstream, candidate, attempt } = success
  const upstreamType = upstream.headers.get('content-type') || 'application/json'
  res.statusCode = upstream.status
  res.setHeader('content-type', upstreamType)
  res.setHeader('cache-control', upstream.headers.get('cache-control') || 'no-cache')
  const retryAfter = upstream.headers.get('retry-after')
  if (retryAfter) res.setHeader('retry-after', retryAfter)
  const requestId = upstream.headers.get('x-request-id')
  if (requestId) res.setHeader('x-request-id', requestId)
  res.setHeader('x-api-share-provider', candidate.id)
  res.setHeader('x-api-share-attempts', String(attempt))
  if (attempt > 1) res.setHeader('x-api-share-failover', '1')
  if (/text\/event-stream/iu.test(upstreamType)) {
    res.setHeader('x-accel-buffering', 'no')
    res.flushHeaders?.()
  }

  if (!upstream.body) {
    res.end()
    res.off('close', abortIfUnfinished)
    return
  }

  // Node's fetch gives a web ReadableStream; convert and pipe while preserving backpressure.
  const reader = upstream.body.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (res.destroyed) {
        try { await reader.cancel() } catch { /* already gone */ }
        return
      }
      if (value && value.byteLength) {
        const buffer = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
        if (!res.write(buffer)) await waitForDrain(res)
        if (res.destroyed) return
      }
    }
    if (!res.writableEnded) res.end()
  } catch (error) {
    if (controller.signal.aborted) {
      if (!res.writableEnded && !res.destroyed) res.destroy()
    } else if (!res.headersSent) {
      openaiError(res, 502, `A 机转发上游响应失败：${upstreamMessage(error)}`, 'upstream_error', 'upstream_stream_failed')
    } else if (!res.destroyed) {
      res.destroy(error instanceof Error ? error : undefined)
    }
  } finally {
    res.off('close', abortIfUnfinished)
  }
}

async function handleRequest(req, res, { getState, fetchImpl, onUsed, logger }) {
  const state = getState()
  let url
  try {
    url = new URL(req.url || '/', 'http://api-share.local')
  } catch {
    return openaiError(res, 400, '请求地址无效')
  }

  if (url.pathname === '/health') {
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET')
      return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    }
    return sendJson(res, 200, {
      ok: true,
      service: 'dsh-api-share',
      version: HUB_VERSION,
      providers: state.providers.length,
      models: buildModelCatalog(state).length,
    })
  }

  if (url.pathname !== '/v1/models' && url.pathname !== '/v1/chat/completions') {
    return openaiError(res, 404, '接口不存在', 'invalid_request_error', 'not_found')
  }

  const token = bearerToken(req)
  const client = findAuthorizedClient(state, token)
  if (!client) {
    const headers = { 'www-authenticate': 'Bearer realm="dsh-api-share"' }
    return openaiError(res, 401, '访问 Key 无效、已吊销或缺失', 'authentication_error', 'invalid_api_key', headers)
  }

  if (url.pathname === '/v1/models') return handleModels(req, res, state)
  return handleChat(req, res, state, { fetchImpl, client, onUsed, logger })
}

export function createHubServer(options) {
  const resolved = { fetchImpl: globalThis.fetch, ...options, logger: options.logger ?? console }
  return http.createServer((req, res) => {
    Promise.resolve(handleRequest(req, res, resolved)).catch((error) => {
      resolved.logger?.error?.('[api-share] hub request failed:', error)
      if (!res.headersSent) openaiError(res, 500, 'A 机内部错误')
      else if (!res.writableEnded) res.end()
    })
  })
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.off('error', onError)
      const address = server.address()
      resolve({ port: typeof address === 'object' && address ? address.port : port, host })
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, host)
  })
}

function bindErrorMessage(error, port) {
  const code = error?.code
  if (code === 'EADDRINUSE') return `端口 ${port} 已被占用，请在“服务设置”里换一个端口`
  if (code === 'EACCES') return `没有权限监听端口 ${port}，请换用 1024 以上的端口`
  if (code === 'EADDRNOTAVAIL') return `监听地址不可用（${error.message}）`
  return error?.message ? String(error.message) : '启动失败'
}

/**
 * Binding 0.0.0.0 can succeed on Windows even while another service already
 * owns 127.0.0.1 on the same port; loopback traffic would then silently go to
 * the other service. Probe loopback first so a busy port is reported instead.
 */
function probeLoopback(port) {
  return new Promise((resolve, reject) => {
    const probe = http.createServer()
    const onError = (error) => {
      probe.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      probe.off('error', onError)
      probe.close(() => resolve())
    }
    probe.once('error', onError)
    probe.once('listening', onListening)
    probe.listen(port, '127.0.0.1')
  })
}

export class HubRuntime {
  constructor({ getState, onUsed = () => {}, fetchImpl = globalThis.fetch, logger = console }) {
    this.getState = getState
    this.onUsed = onUsed
    this.fetchImpl = fetchImpl
    this.logger = logger
    this.server = null
    this.sockets = new Set()
    this.bindKey = ''
    this.info = { running: false, host: '', port: 0, error: null, startedAt: null }
  }

  status() {
    return { ...this.info }
  }

  async reconcile() {
    const cfg = this.getState().server
    const bindKey = `${cfg.host}:${cfg.port}`
    if (!cfg.enabled) {
      await this.stop()
      this.info = { running: false, host: cfg.host, port: cfg.port, error: null, startedAt: null }
      return this.status()
    }
    if (this.server && this.bindKey === bindKey) return this.status()
    await this.stop()

    if (cfg.host === '0.0.0.0') {
      try {
        await probeLoopback(cfg.port)
      } catch (error) {
        this.info = { running: false, host: cfg.host, port: cfg.port, error: bindErrorMessage(error, cfg.port), startedAt: null }
        return this.info
      }
    }

    const server = createHubServer({ getState: this.getState, fetchImpl: this.fetchImpl, onUsed: this.onUsed, logger: this.logger })
    const sockets = new Set()
    server.on('connection', (socket) => {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
    })
    try {
      await listen(server, cfg.port, cfg.host)
      server.on('error', (error) => {
        this.logger?.warn?.('[api-share] hub server error:', error?.message || error)
        this.info = { ...this.info, error: String(error?.message || error) }
      })
      this.server = server
      this.sockets = sockets
      this.bindKey = bindKey
      this.info = { running: true, host: cfg.host, port: cfg.port, error: null, startedAt: new Date().toISOString() }
    } catch (error) {
      try { server.close() } catch { /* ignore */ }
      this.server = null
      this.bindKey = ''
      this.info = { running: false, host: cfg.host, port: cfg.port, error: bindErrorMessage(error, cfg.port), startedAt: null }
    }
    return this.status()
  }

  async stop() {
    const server = this.server
    this.server = null
    this.bindKey = ''
    if (!server) return
    for (const socket of this.sockets) {
      try { socket.destroy() } catch { /* ignore */ }
    }
    this.sockets = new Set()
    await new Promise((resolve) => {
      try { server.close(() => resolve()) } catch { resolve() }
    })
  }
}

export const __test = { waitForDrain, upstreamMessage }
