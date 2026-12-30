/**
 * B-side only API Share host for 知澜估算.
 *
 * The A-side (providers, keys, admin password, hub, quota gateway, Tailscale
 * Funnel panel) has been split into the standalone 知澜 API 共享 software under
 * api-share-ops. This module keeps only what a B machine needs: paste a
 * connection key, discover the remote models, write the DSH provider row and
 * manage the default model. It no longer contains or exposes any A-side
 * endpoint, state store, admin vault or relay implementation.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  ACCESS_KEY_PREFIX, CONNECTION_KEY_PREFIX, accessKeyTail, normalizeApiBase, parseConnectionKey,
} from './keys.js'
import {
  applyRemote, fetchModelsFromEndpoint, remoteRowView, removeRemote, resolveRemoteKey,
  REMOTE_ROUTE,
} from './remote.js'

const MAX_ACTION_BODY = 1024 * 1024
const ALLOWED_ACTIONS = new Set(['connectRemote', 'refreshRemote', 'disconnectRemote', 'setDefaultModel'])

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}
function errorText(error) {
  return error instanceof Error ? error.message : String(error)
}
function dataFile() {
  if (process.env.DSH_API_SHARE_DATA_DIR && process.env.DSH_API_SHARE_DATA_DIR.trim()) {
    return path.join(process.env.DSH_API_SHARE_DATA_DIR.trim(), 'state.json')
  }
  const home = process.env.DSH_HOME && process.env.DSH_HOME.trim() ? process.env.DSH_HOME.trim() : path.join(os.homedir(), '.dsh')
  return path.join(home, 'data', 'dsh-api-share', 'state.json')
}
function emptyRemote() {
  return { lastUrl: '', keyTail: '', connectedAt: null, modelCount: 0 }
}
function loadRemoteState(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    const hint = raw && typeof raw === 'object' && raw.remote && typeof raw.remote === 'object' ? raw.remote : {}
    return { version: 1, remote: { ...emptyRemote(), ...hint } }
  } catch {
    return { version: 1, remote: emptyRemote() }
  }
}
function saveRemoteState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, remote: state.remote }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(tmp, file)
}
export function sendJson(res, status, value) {
  if (res.headersSent) { res.end(); return }
  const body = Buffer.from(JSON.stringify(value), 'utf8')
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-length', String(body.length))
  res.end(body)
}
export async function readRequestBody(req, limit = MAX_ACTION_BODY) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > limit) { const error = new Error('请求体过大'); error.status = 413; throw error }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export async function applyRemoteShare(ctx) {
  const file = dataFile()
  const store = { state: loadRemoteState(file) }
  store.mutate = mutate => { const draft = structuredClone(store.state); mutate(draft); store.state = draft; saveRemoteState(file, draft) }

  const remoteRow = () => {
    try { return remoteRowView(ctx.configEditor || { entries: () => [] }) } catch { return { connected: false } }
  }
  function buildView() {
    const remote = remoteRow()
    const hint = store.state.remote
    return {
      version: 1,
      plugin: 'dsh-zhilan-meter',
      scope: 'b-client',
      remote: remote.connected
        ? { ...remote, lastUrl: hint.lastUrl || remote.url, keyTail: hint.keyTail || '', connectedAt: hint.connectedAt || null, modelCount: Array.isArray(remote.models) ? remote.models.length : 0 }
        : { connected: false, lastUrl: hint.lastUrl || '', keyTail: hint.keyTail || '', connectedAt: hint.connectedAt || null, modelCount: hint.modelCount || 0 },
      warnings: [],
    }
  }

  async function runAction(action, body) {
    if (!ALLOWED_ACTIONS.has(action)) throw new Error('该功能已拆分到独立的「知澜 API 共享」软件；知澜估算插件现在只负责用量估算和 B 机连接')
    switch (action) {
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
          parseConnectionKey(raw)
        }
        const models = await fetchModelsFromEndpoint({ apiBase, key, label: 'A 机' })
        const rowConfig = await applyRemote({ configEditor: ctx.configEditor, credentials: ctx.credentials, apiBase, key, models })
        store.mutate(state => {
          state.remote = { lastUrl: apiBase, keyTail: accessKeyTail(key), connectedAt: new Date().toISOString(), modelCount: rowConfig.models.length }
        })
        return { apiBase, count: rowConfig.models.length, models: rowConfig.models.map(item => item.id) }
      }
      case 'refreshRemote': {
        const remote = remoteRow()
        if (!remote.connected) throw new Error('还没有连接到 A 机')
        const key = await resolveRemoteKey(ctx.credentials)
        if (!key) throw new Error('本机凭据里没有连接 Key，请断开后重新连接')
        const models = await fetchModelsFromEndpoint({ apiBase: remote.url, key, label: 'A 机' })
        const rowConfig = await applyRemote({ configEditor: ctx.configEditor, credentials: ctx.credentials, apiBase: remote.url, key, models, displayName: remote.displayName })
        store.mutate(state => {
          state.remote = { lastUrl: remote.url, keyTail: accessKeyTail(key), connectedAt: new Date().toISOString(), modelCount: rowConfig.models.length }
        })
        return { apiBase: remote.url, count: rowConfig.models.length, models: rowConfig.models.map(item => item.id) }
      }
      case 'disconnectRemote': {
        const result = await removeRemote({ configEditor: ctx.configEditor, credentials: ctx.credentials })
        store.mutate(state => { state.remote = emptyRemote() })
        return { removed: result.removed }
      }
      case 'setDefaultModel': {
        const remote = remoteRow()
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
    if (req.method !== 'GET') { res.setHeader('allow', 'GET'); return sendJson(res, 405, { ok: false, error: 'method not allowed' }) }
    return sendJson(res, 200, { ok: true, ...buildView() })
  }
  const actionRoute = async (req, res) => {
    try {
      if (req.method !== 'POST') { res.setHeader('allow', 'POST'); return sendJson(res, 405, { ok: false, error: 'method not allowed' }) }
      const contentType = String(req.headers['content-type'] || '').toLowerCase()
      if (!contentType.includes('application/json')) return sendJson(res, 415, { ok: false, error: 'Content-Type 必须是 application/json' })
      let body
      try { body = JSON.parse(await readRequestBody(req, MAX_ACTION_BODY)) } catch (error) {
        return sendJson(res, error?.status === 413 ? 413 : 400, { ok: false, error: error?.status === 413 ? '请求过大' : '请求体不是合法 JSON' })
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return sendJson(res, 400, { ok: false, error: '请求体必须是 JSON 对象' })
      try {
        const result = await runAction(clean(body.action, 64), body)
        return sendJson(res, 200, { ok: true, ...result, state: buildView() })
      } catch (error) {
        return sendJson(res, 400, { ok: false, error: errorText(error), state: buildView() })
      }
    } catch (error) {
      return sendJson(res, 500, { ok: false, error: errorText(error) })
    }
  }

  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: '/api-share/state', auth: 'required', handler: stateRoute }), 'api-share: B-side state route')
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: '/api-share/action', auth: 'required', handler: actionRoute }), 'api-share: B-side action route')
}

export const __test = { dataFile, loadRemoteState, saveRemoteState, ALLOWED_ACTIONS }
