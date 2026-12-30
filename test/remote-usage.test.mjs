import test from 'node:test'
import assert from 'node:assert/strict'

import { apply, meteredProviders, SNAPSHOT_PATH } from '../index.js'
import { UsageLedger } from '../lib/ledger.js'
import { REMOTE_ROUTE } from '../lib/remote.js'

const usage = { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }

function modelEvent(seq, time, provider, model = 'qwen4-max') {
  return {
    type: 'assistant/message',
    seq,
    time,
    data: {
      usage,
      message: { source: { kind: 'model', provider, model } },
    },
  }
}

async function until(check, timeoutMs = 2000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for host initialization')
    await new Promise(resolve => setImmediate(resolve))
  }
}

test('metered providers always include the B-side remote route without mutating config', () => {
  const config = { provider: 'aliyun', providers: [' feilong ', '', 'apishare', null, 'custom'] }
  const snapshot = structuredClone(config)
  assert.deepEqual(meteredProviders(config), ['feilong', 'apishare', 'custom', REMOTE_ROUTE])
  assert.deepEqual(config, snapshot)
  assert.deepEqual(meteredProviders(), [REMOTE_ROUTE])
  assert.deepEqual(meteredProviders({ providers: 'not-an-array' }), [REMOTE_ROUTE])
})

test('remote catalog ids are normalized to the bare upstream tariff id', () => {
  const time = Date.parse('2026-12-30T05:00:00Z') // off-peak Wednesday in Shanghai
  const ledger = new UsageLedger({
    provider: 'aliyun',
    providers: ['aliyun', REMOTE_ROUTE],
    remoteProviders: [REMOTE_ROUTE],
  })
  // A's catalog id is `<providerId>/<upstreamModelId>`; the upstream id may
  // itself contain a slash (MiniMax/MiniMax-M4).
  assert.equal(ledger.addEvent('s1', modelEvent(1, time, REMOTE_ROUTE, 'ce1/qwen4-max')), true)
  assert.equal(ledger.addEvent('s1', modelEvent(2, time, REMOTE_ROUTE, 'ce1/MiniMax/MiniMax-M4')), true)
  assert.equal(ledger.addEvent('s1', modelEvent(3, time, REMOTE_ROUTE, 'ce1/not-in-catalog')), true)
  // Direct routes are not prefix-stripped, even if the name looks namespaced.
  assert.equal(ledger.addEvent('s1', modelEvent(4, time, 'aliyun', 'ce1/qwen4-max')), true)

  const report = ledger.report(time + 1000)
  const byModel = new Map(report.models.map(model => [model.model, model]))
  assert.equal(report.diagnostics.trackedCalls, 4)
  assert.equal(byModel.get('qwen4-max').priced, true)
  assert.equal(byModel.get('qwen4-max').lifetime.grossAmount, 10)
  assert.equal(byModel.get('MiniMax/MiniMax-M4').priced, true)
  assert.ok(byModel.get('MiniMax/MiniMax-M4').lifetime.grossAmount > 0)
  assert.equal(byModel.get('ce1/not-in-catalog').priced, false)
  assert.equal(byModel.get('ce1/not-in-catalog').lifetime.unpricedCalls, 1)
  assert.equal(byModel.get('ce1/not-in-catalog').lifetime.grossAmount, 0)
  assert.equal(byModel.get('ce1/qwen4-max').priced, false)
  assert.equal(byModel.get('ce1/qwen4-max').lifetime.unpricedCalls, 1)
  assert.equal(report.month.unpricedCalls, 2)
  assert.equal(report.month.pricedCalls, 2)
  // Raw metering (used by sync/export) carries the canonical priced model id.
  const rawModels = ledger.rawDailyUsage(time + 1000)[0].usage.map(bucket => bucket.model)
  assert.ok(rawModels.includes('qwen4-max'))
  assert.ok(rawModels.includes('MiniMax/MiniMax-M4'))
})

test('an exact custom tariff for a namespaced remote id wins over prefix stripping', () => {
  const time = Date.parse('2026-12-30T05:00:00Z')
  const ledger = new UsageLedger({
    provider: 'aliyun',
    providers: ['aliyun', REMOTE_ROUTE],
    remoteProviders: [REMOTE_ROUTE],
    tariffs: { 'ce1/qwen4-max': { rates: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 } } },
  })
  ledger.addEvent('s1', modelEvent(1, time, REMOTE_ROUTE, 'ce1/qwen4-max'))
  const report = ledger.report(time + 1000)
  assert.equal(report.models.length, 1)
  assert.equal(report.models[0].model, 'ce1/qwen4-max')
  assert.equal(report.models[0].lifetime.grossAmount, 1)
})

test('B client connecting to A records apishare usage in today, month and model totals', async () => {
  const now = Date.now()
  const cleanups = []
  let onEvent
  let route
  const ctx = {
    get() { return undefined },
    effect(setup) {
      const cleanup = setup()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    },
    on(name, handler) {
      assert.equal(name, 'session/event')
      onEvent = handler
      return () => { onEvent = undefined }
    },
    webServer: {
      register(value) {
        route = value
        return () => { route = undefined }
      },
    },
    sessionQuery: {
      async listSessions() {
        return [{ header: { id: 'client-session' }, live: false, persisted: true }]
      },
      async readSession() {
        return {
          session: { id: 'client-session' },
          inheritedEventCount: 0,
          events: [
            modelEvent(1, now, REMOTE_ROUTE, 'ce1/qwen4-max'), // remote call through A machine
            modelEvent(2, now, 'ollama'), // unrelated local provider stays excluded
          ],
        }
      },
    },
  }

  // Same shape as a fresh B-side config: only the defaults plus the old direct route.
  apply(ctx, { provider: 'aliyun', providers: ['feilong'] })

  try {
    await until(() => route !== undefined)
    const read = async () => {
      const response = await route.resource(new Request(`http://127.0.0.1${SNAPSHOT_PATH}`))
      assert.equal(response.status, 200)
      return response.json()
    }
    let report
    for (let i = 0; i < 200; i += 1) {
      report = await read()
      if (report.status === 'ready') break
      await new Promise(resolve => setImmediate(resolve))
    }

    assert.equal(report.status, 'ready')
    assert.equal(report.diagnostics.trackedCalls, 1)
    assert.equal(report.diagnostics.sessionsLoaded, 1)
    assert.equal(report.models.length, 1)
    assert.equal(report.models[0].model, 'qwen4-max')
    assert.equal(report.models[0].priced, true)
    // qwen4-max list price: 10 CNY per million uncached input tokens.
    assert.equal(report.today.calls, 1)
    assert.equal(report.today.unpricedCalls, 0)
    assert.ok(report.today.grossAmount > 0, 'today spend must be non-zero')
    assert.ok(report.month.grossAmount > 0, 'month spend must be non-zero')
    assert.ok(report.models[0].today.amount > 0)
    assert.ok(report.models[0].month.amount > 0)
    assert.equal(report.lifetime.grossAmount, report.today.grossAmount)

    // Fold a live remote completion and make sure the displayed amount advances.
    const before = report.today.grossAmount
    onEvent(
      { header: { id: 'client-session' }, inheritedEventCount: 0 },
      modelEvent(3, now + 1, REMOTE_ROUTE, 'ce1/kimi-k3.1-pro'),
    )
    report = await read()
    assert.equal(report.diagnostics.trackedCalls, 2)
    assert.equal(report.today.calls, 2)
    assert.equal(report.models.length, 2)
    assert.ok(report.today.grossAmount > before, 'live remote usage must increase today spend')
    assert.ok(report.month.grossAmount >= report.today.grossAmount)
  } finally {
    for (const dispose of cleanups.reverse()) { try { dispose() } catch { /* ignore */ } }
  }
})
