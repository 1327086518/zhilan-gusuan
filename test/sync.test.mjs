import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { UsageLedger } from '../lib/ledger.js'
import { EstimateSyncAgent, defaultSyncStatePath } from '../lib/sync-agent.js'

const event = (seq, time) => ({
  type: 'assistant/message',
  seq,
  time,
  data: {
    usage: { inputTokens: 1000, outputTokens: 100 },
    message: { source: { kind: 'model', provider: 'aliyun', model: 'qwen4-max' } },
  },
})

async function until(check, timeoutMs = 2500) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

test('default state path is stable and does not contain the bearer token', () => {
  const first = defaultSyncStatePath({ url: 'https://sync.example/v1/estimate', token: 'secret-token-123456', home: 'C:/Users/test' })
  const second = defaultSyncStatePath({ url: 'https://sync.example/v1/estimate', token: 'secret-token-123456', home: 'C:/Users/test' })
  assert.equal(first, second)
  assert.equal(first.includes('secret-token'), false)
})

test('agent retries the latest data, keeps the token out of the body, and advances persisted revisions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zhilan-sync-test-'))
  try {
    const statePath = join(directory, 'state.json')
    const ledger = new UsageLedger()
    const time = Date.parse('2026-12-28T05:00:00Z')
    ledger.addEvent('private-session', event(1, time))
    ledger.finishScan()
    const calls = []
    let failuresLeft = 1
    const fetchImpl = async (url, options) => {
      calls.push({ url: String(url), headers: options.headers, payload: JSON.parse(options.body) })
      if (failuresLeft > 0) {
        failuresLeft -= 1
        throw TypeError('offline')
      }
      return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const warnings = []
    const token = 'test-secret-token-0123456789'
    const agent = new EstimateSyncAgent({
      ledger, url: 'http://127.0.0.1:9/v1/estimate', token, statePath, fetchImpl,
      debounceMs: 25, retryBaseMs: 30, retryMaxMs: 80, heartbeatMs: 60_000,
      getMeta: () => ({ modelName: '测试' }), warn: message => warnings.push(message),
    })
    await agent.start()
    await until(() => calls.length >= 2)
    assert.equal(calls[0].headers.authorization, `Bearer ${token}`)
    assert.equal(JSON.stringify(calls[1].payload).includes(token), false)
    assert.equal(calls[0].payload.streamId, calls[1].payload.streamId)
    assert.ok(calls[1].payload.revision > calls[0].payload.revision)
    assert.equal(calls[1].payload.status, 'ready')
    assert.equal(calls[1].payload.days[0].usage[0].calls, '1')
    assert.ok(warnings.some(message => message.includes('network')))
    const saved = JSON.parse(await readFile(statePath, 'utf8'))
    assert.equal(saved.revision, calls[1].payload.revision)
    assert.equal(saved.streamId, calls[1].payload.streamId)
    agent.stop()

    let next
    const second = new EstimateSyncAgent({
      ledger, url: 'http://127.0.0.1:9/v1/estimate', token, statePath,
      fetchImpl: async (url, options) => {
        next = JSON.parse(options.body)
        return new Response('{}', { status: 200 })
      },
      debounceMs: 25, heartbeatMs: 60_000, warn: () => {},
    })
    await second.start()
    await until(() => next !== undefined)
    assert.equal(next.streamId, saved.streamId)
    assert.equal(next.revision, saved.revision + 1)
    second.stop()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('new usage while a request is in flight is delivered afterwards', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zhilan-sync-test-'))
  try {
    const ledger = new UsageLedger()
    const time = Date.parse('2026-12-28T05:00:00Z')
    ledger.addEvent('s', event(1, time))
    ledger.finishScan()
    let release
    const gate = new Promise(resolve => { release = resolve })
    const received = []
    let entered = false
    const agent = new EstimateSyncAgent({
      ledger, url: 'http://127.0.0.1:9/v1/estimate', token: 'test-secret-token-0123456789',
      statePath: join(directory, 'state.json'), debounceMs: 25, heartbeatMs: 60_000, retryBaseMs: 25, warn: () => {},
      fetchImpl: async (url, options) => {
        received.push(JSON.parse(options.body))
        if (!entered) {
          entered = true
          await gate
        }
        return new Response('{}', { status: 200 })
      },
    })
    await agent.start()
    await until(() => entered)
    ledger.addEvent('s', event(2, time + 1000))
    agent.notify()
    release()
    await until(() => received.length >= 2)
    assert.equal(received[0].days[0].usage[0].calls, '1')
    assert.equal(received[1].days[0].usage[0].calls, '2')
    assert.ok(received[1].revision > received[0].revision)
    agent.stop()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('route tracking starts once, persists its start time, and is not reset by a restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zhilan-route-sync-test-'))
  try {
    const statePath = join(directory, 'state.json')
    const ledger = new UsageLedger({ providers: ['aliyun-feilong'] })
    ledger.finishScan()
    const startedAt = Date.parse('2026-12-28T15:30:00Z')
    const make = now => new EstimateSyncAgent({
      ledger, url: 'http://127.0.0.1:9/v1/estimate', token: 'test-secret-token-0123456789', statePath,
      fetchImpl: async () => new Response('{}', { status: 200 }), debounceMs: 60_000, heartbeatMs: 60_000,
      trackRoute: true, now: () => now, warn: () => {},
    })
    const first = make(startedAt)
    await first.start()
    assert.equal(ledger.routeTrackingSince, startedAt)
    const saved = JSON.parse(await readFile(statePath, 'utf8'))
    assert.equal(saved.routeTrackingSince, startedAt)
    first.stop()
    ledger.routeTrackingSince = null
    const second = make(startedAt + 60_000)
    await second.start()
    assert.equal(ledger.routeTrackingSince, startedAt, 'restart keeps the original activation boundary')
    second.stop()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
