import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { buildEstimateEnvelope } from './estimate-export.js'

const DEFAULT_HEARTBEAT_MS = 60_000

function positiveDelay(value, fallback, minimum = 25) {
  const number = Number(value)
  return Number.isFinite(number) && number >= minimum ? Math.floor(number) : fallback
}

function validState(value) {
  return value
    && typeof value === 'object'
    && typeof value.streamId === 'string'
    && /^[A-Za-z0-9_-]{8,128}$/.test(value.streamId)
    && Number.isSafeInteger(value.revision)
    && value.revision >= 0
}

async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 })
  await rename(temporary, path)
}

/**
 * Derive a stable local state path without placing the bearer token in a
 * filename. The token is only used as one input to this one-way digest.
 */
export function defaultSyncStatePath({ url, token, home = homedir() }) {
  const key = createHash('sha256').update(`${url}\0${token}`).digest('hex').slice(0, 16)
  return join(home, '.dsh', 'zhilan-sync', `device-${key}.json`)
}

/**
 * Reliable, one-way delivery of the latest aggregate estimate.
 *
 * Only the most recent snapshot matters. A new call can arrive while a request
 * is in flight; it is folded into the next revision. The revision is persisted
 * before a request leaves, so a retry cannot overwrite a newer centre copy.
 */
export class EstimateSyncAgent {
  constructor(options) {
    this.endpoint = new URL(options.url)
    if (this.endpoint.protocol !== 'http:' && this.endpoint.protocol !== 'https:') {
      throw new TypeError('sync.url must use http or https')
    }
    if (typeof options.token !== 'string' || options.token.length < 16) {
      throw new TypeError('sync.token is missing or too short')
    }
    this.token = options.token
    this.ledger = options.ledger
    this.trackRoute = options.trackRoute === true
    this.getMeta = options.getMeta ?? (() => ({}))
    this.statePath = options.statePath ?? defaultSyncStatePath({ url: options.url, token: options.token })
    this.now = options.now ?? (() => Date.now())
    this.fetchImpl = options.fetchImpl ?? fetch
    this.debounceMs = positiveDelay(options.debounceMs, 400)
    this.heartbeatMs = positiveDelay(options.heartbeatMs, DEFAULT_HEARTBEAT_MS, 1000)
    this.requestTimeoutMs = positiveDelay(options.requestTimeoutMs, 10_000)
    this.retryBaseMs = positiveDelay(options.retryBaseMs, 1500)
    this.retryMaxMs = positiveDelay(options.retryMaxMs, 5 * 60_000, this.retryBaseMs)
    this.warn = options.warn ?? (message => console.warn(`[dsh-zhilan-meter] ${message}`))
    this.state = null
    this.started = false
    this.stopped = false
    this.dirty = false
    this.force = false
    this.timer = null
    this.heartbeatTimer = null
    this.inFlight = false
    this.retryAttempt = 0
    this.lastReportedError = ''
  }

  async start() {
    if (this.started) return
    this.started = true
    this.stopped = false
    try {
      const saved = JSON.parse(await readFile(this.statePath, 'utf8'))
      this.state = validState(saved)
        ? {
          streamId: saved.streamId,
          revision: saved.revision,
          ...(Number.isFinite(saved.routeTrackingSince) && saved.routeTrackingSince >= 0 ? { routeTrackingSince: saved.routeTrackingSince } : {}),
        }
        : null
    } catch {
      this.state = null
    }
    if (!this.state) {
      this.state = { streamId: randomUUID(), revision: 0 }
    }
    if (this.trackRoute && !Number.isFinite(this.state.routeTrackingSince)) {
      // 从这台电脑首次启用来源追踪的时刻起，实时新事件才带 provider；此前重放的旧账继续走历史归属。
      this.state.routeTrackingSince = this.now()
    }
    if (this.ledger) this.ledger.routeTrackingSince = Number.isFinite(this.state.routeTrackingSince) ? this.state.routeTrackingSince : null
    try {
      await this.persistState()
    } catch (error) {
      this.reportError(`could not save local delivery state: ${error?.code ?? error?.name ?? 'error'}`)
      this.stopped = true
      return
    }
    if (this.stopped) return
    this.dirty = true
    this.arm(this.debounceMs)
    this.heartbeatTimer = setInterval(() => {
      if (this.stopped) return
      this.force = true
      this.arm(0)
    }, this.heartbeatMs)
    this.heartbeatTimer.unref?.()
  }

  stop() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    this.timer = null
    this.heartbeatTimer = null
  }

  notify() {
    if (this.stopped || !this.started) return
    this.dirty = true
    this.force = true
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.arm(this.debounceMs)
  }

  async persistState() {
    await writeJsonAtomic(this.statePath, this.state)
  }

  arm(delay) {
    if (this.stopped || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.pump()
    }, delay)
    this.timer.unref?.()
  }

  reportError(message) {
    if (message === this.lastReportedError) return
    this.lastReportedError = message
    this.warn(message)
  }

  async pump() {
    if (this.stopped || this.inFlight || !this.state || (!this.dirty && !this.force)) return
    this.dirty = false
    this.force = false
    this.inFlight = true
    let payload
    try {
      this.state.revision += 1
      await this.persistState()
      payload = buildEstimateEnvelope({
        ledger: this.ledger,
        now: this.now(),
        meta: this.getMeta(),
        streamId: this.state.streamId,
        revision: this.state.revision,
      })
    } catch (error) {
      this.inFlight = false
      this.dirty = true
      this.reportError(`could not prepare estimate snapshot: ${error?.message ?? error?.name ?? 'error'}`)
      this.retryLater()
      return
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs)
    timeout.unref?.()
    let accepted = false
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.token}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      if (response.ok) {
        accepted = true
        this.retryAttempt = 0
        this.lastReportedError = ''
      } else {
        this.reportError(`sync endpoint returned HTTP ${response.status}; cached revision will be retried`)
      }
    } catch (error) {
      this.reportError(`sync delivery failed (${error?.name === 'AbortError' ? 'timeout' : error?.code ?? 'network'}); cached revision will be retried`)
    } finally {
      clearTimeout(timeout)
      this.inFlight = false
    }
    if (this.stopped) return
    if (!accepted || this.dirty || this.force) {
      if (!accepted) this.dirty = true
      this.retryLater()
    }
  }

  retryLater() {
    if (this.stopped) return
    const delay = Math.min(this.retryMaxMs, this.retryBaseMs * (2 ** Math.min(this.retryAttempt, 10)))
    this.retryAttempt += 1
    this.arm(delay)
  }
}

export function syncOptions(config) {
  const sync = config?.sync
  if (!sync || sync.enabled === false) return null
  if (typeof sync.url !== 'string' || typeof sync.token !== 'string') return null
  return sync
}
