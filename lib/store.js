/**
 * Local JSON state for API Share (A-side providers and access keys, plus a
 * small hint of B-side connection metadata). Upstream keys never leave A.
 */
import fs from 'node:fs'
import path from 'node:path'
import { normalizeOrigin, accessKeyPrefix, accessKeyTail, hashAccessKey } from './keys.js'

export const STATE_VERSION = 1
export const DEFAULT_PORT = 43820
export const PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/u

export function defaultState() {
  return {
    version: STATE_VERSION,
    server: { enabled: false, port: DEFAULT_PORT, host: '0.0.0.0', publicOrigin: '' },
    providers: [],
    clients: [],
    remote: { lastUrl: '', keyTail: '', connectedAt: null, modelCount: 0 },
  }
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function cleanModelIds(input) {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[\n,，;；]+/u) : []
  const out = []
  const seen = new Set()
  for (const item of raw) {
    const id = text(typeof item === 'string' ? item : item?.id, 200)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
    if (out.length >= 500) break
  }
  return out
}

function cleanIso(value, fallback = null) {
  if (typeof value !== 'string' || !value) return fallback
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time).toISOString() : fallback
}

/** Return a fully valid state object plus non-fatal repair warnings. */
export function normalizeState(raw) {
  const warnings = []
  const base = defaultState()
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}

  const server = source.server && typeof source.server === 'object' ? source.server : {}
  let port = Number(server.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) port = DEFAULT_PORT
  let publicOrigin = ''
  if (typeof server.publicOrigin === 'string' && server.publicOrigin.trim()) {
    try {
      publicOrigin = normalizeOrigin(server.publicOrigin)
    } catch {
      warnings.push('对外地址格式无效，已清空')
    }
  }
  base.server = {
    enabled: server.enabled === true,
    port,
    host: server.host === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0',
    publicOrigin,
  }

  const providerIds = new Set()
  for (const item of Array.isArray(source.providers) ? source.providers : []) {
    if (!item || typeof item !== 'object') continue
    const id = text(item.id, 32)
    if (!PROVIDER_ID_PATTERN.test(id) || providerIds.has(id)) {
      warnings.push(`已忽略无效或重复的供应商标识：${id || '(空)'}`)
      continue
    }
    const name = text(item.name, 80) || id
    let baseURL = ''
    try {
      baseURL = normalizeOrigin(text(item.baseURL, 500))
    } catch {
      warnings.push(`供应商 ${id} 的地址无效，已忽略`)
      continue
    }
    const models = cleanModelIds(item.models)
    if (models.length === 0) {
      warnings.push(`供应商 ${id} 没有模型，已忽略`)
      continue
    }
    providerIds.add(id)
    base.providers.push({
      id,
      name,
      baseURL,
      apiKey: typeof item.apiKey === 'string' ? item.apiKey.trim() : '',
      models,
      vision: item.vision === true,
      reasoning: item.reasoning === true,
      createdAt: cleanIso(item.createdAt, new Date().toISOString()),
      updatedAt: cleanIso(item.updatedAt, new Date().toISOString()),
    })
  }

  const clientIds = new Set()
  for (const item of Array.isArray(source.clients) ? source.clients : []) {
    if (!item || typeof item !== 'object') continue
    const id = text(item.id, 64)
    const keyHash = text(item.keyHash, 64).toLowerCase()
    if (!id || clientIds.has(id) || !/^[0-9a-f]{64}$/u.test(keyHash)) {
      warnings.push('已忽略一条无效的访问凭据记录')
      continue
    }
    clientIds.add(id)
    base.clients.push({
      id,
      name: text(item.name, 80) || '未命名设备',
      keyHash,
      keyPrefix: text(item.keyPrefix, 16) || 'dsas_',
      keyTail: text(item.keyTail, 8),
      createdAt: cleanIso(item.createdAt, new Date().toISOString()),
      lastUsedAt: cleanIso(item.lastUsedAt, null),
      revoked: item.revoked === true,
    })
  }

  const remote = source.remote && typeof source.remote === 'object' ? source.remote : {}
  base.remote = {
    lastUrl: text(remote.lastUrl, 500),
    keyTail: text(remote.keyTail, 8),
    connectedAt: cleanIso(remote.connectedAt, null),
    modelCount: Number.isInteger(remote.modelCount) && remote.modelCount >= 0 ? remote.modelCount : 0,
  }
  return { state: base, warnings }
}

export function writeJsonAtomic(file, value) {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`)
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
  try {
    fs.renameSync(tmp, file)
  } catch (error) {
    // Windows can refuse an atomic replace while another process reads the file.
    try {
      fs.rmSync(file, { force: true })
      fs.renameSync(tmp, file)
    } catch {
      try { fs.rmSync(tmp, { force: true }) } catch { /* best effort */ }
      throw error
    }
  }
}

export class StateStore {
  constructor(file) {
    this.file = file
    this.state = defaultState()
    this.warnings = []
    this.saveTimer = null
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      const normalized = normalizeState(raw)
      this.state = normalized.state
      this.warnings = normalized.warnings
    } catch (error) {
      if (error?.code === 'ENOENT') {
        this.state = defaultState()
        this.warnings = []
        return this.state
      }
      // Keep the unreadable file for manual recovery instead of silently overwriting it.
      try {
        if (fs.existsSync(this.file)) fs.renameSync(this.file, `${this.file}.corrupt-${Date.now()}`)
      } catch { /* best effort */ }
      this.state = defaultState()
      this.warnings = [`状态文件无法读取，已备份并重置：${error?.message ?? error}`]
    }
    return this.state
  }

  save() {
    this.state = normalizeState(this.state).state
    writeJsonAtomic(this.file, this.state)
  }

  /** Synchronous mutation followed by an atomic write. */
  mutate(fn) {
    const result = fn(this.state)
    this.state = normalizeState(this.state).state
    this.save()
    return result
  }

  scheduleSave() {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      try { this.save() } catch { /* lastUsedAt is best-effort metadata */ }
    }, 1500)
    if (typeof this.saveTimer.unref === 'function') this.saveTimer.unref()
  }

  touchClient(id) {
    const client = this.state.clients.find(item => item.id === id)
    if (!client) return
    const now = Date.now()
    const previous = client.lastUsedAt ? Date.parse(client.lastUsedAt) : 0
    if (now - previous < 30_000) return
    client.lastUsedAt = new Date(now).toISOString()
    this.scheduleSave()
  }

  flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    this.save()
  }
}

/** Add/refresh one client record after a key was generated or rotated. */
export function upsertClientKey(state, { id, name, key, now = new Date().toISOString() }) {
  const existing = state.clients.find(item => item.id === id)
  const hash = hashAccessKey(key)
  if (existing) {
    existing.name = name ?? existing.name
    existing.keyHash = hash
    existing.keyPrefix = accessKeyPrefix(key)
    existing.keyTail = accessKeyTail(key)
    existing.revoked = false
    existing.lastUsedAt = null
    return existing
  }
  const record = {
    id,
    name: name || '未命名设备',
    keyHash: hash,
    keyPrefix: accessKeyPrefix(key),
    keyTail: accessKeyTail(key),
    createdAt: now,
    lastUsedAt: null,
    revoked: false,
  }
  state.clients.push(record)
  return record
}
