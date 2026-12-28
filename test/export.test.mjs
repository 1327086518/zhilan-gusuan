import test from 'node:test'
import assert from 'node:assert/strict'

import { UsageLedger } from '../lib/ledger.js'
import { buildEstimateEnvelope, ESTIMATE_KIND, ESTIMATE_SCHEMA_VERSION } from '../lib/estimate-export.js'

const million = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000 }

function event(seq, time, model = 'qwen4-max', usage = million) {
  return {
    type: 'assistant/message',
    seq,
    time,
    data: { usage, message: { source: { kind: 'model', provider: 'aliyun', model } } },
  }
}

function envelope(ledger, now) {
  return buildEstimateEnvelope({
    ledger,
    now,
    meta: { modelName: '测试路由' },
    streamId: 'stream-test-0001',
    revision: 7,
  })
}

test('raw metering follows Shanghai date and hour and reconciles with the priced lifetime report', () => {
  const ledger = new UsageLedger()
  ledger.addSnapshot({
    session: { id: 'session-private-a' },
    inheritedEventCount: 0,
    events: [
      event(1, Date.parse('2026-11-30T15:59:59Z')),
      event(2, Date.parse('2026-11-30T16:00:00Z')),
      event(3, Date.parse('2026-12-28T05:00:00Z'), 'some-unpriced-model', { inputTokens: 123, outputTokens: 45 }),
    ],
  })
  ledger.finishScan()
  const now = Date.parse('2026-12-28T05:00:01Z')
  const regular = ledger.report(now)
  assert.equal(regular.days, undefined)
  const raw = ledger.rawDailyUsage(now)
  assert.deepEqual(raw.map(day => day.date), ['2026-11-30', '2026-12-01', '2026-12-28'])
  assert.deepEqual(raw[0].usage.map(item => [item.model, item.hour]), [['qwen4-max', 23]])
  assert.deepEqual(raw[1].usage.map(item => [item.model, item.hour]), [['qwen4-max', 0]])
  assert.equal(raw[2].usage[0].model, 'some-unpriced-model')
  assert.equal(raw[2].usage[0].calls, 1)
  const all = raw.flatMap(day => day.usage)
  assert.equal(all.reduce((total, item) => total + item.calls, 0), regular.lifetime.calls)
  for (const key of ['input', 'output', 'cacheRead', 'cacheWrite']) {
    assert.equal(all.reduce((total, item) => total + item.tokens[key], 0), regular.lifetime.tokens[key])
  }
})

test('v2 export carries only raw model, hour and token buckets, never local money or private ids', () => {
  const ledger = new UsageLedger()
  ledger.addEvent('session-private-b', event(1, Date.parse('2026-12-28T05:00:00Z')))
  ledger.finishScan()
  const payload = envelope(ledger, Date.parse('2026-12-28T05:00:01Z'))
  assert.equal(payload.kind, ESTIMATE_KIND)
  assert.equal(payload.schemaVersion, ESTIMATE_SCHEMA_VERSION)
  assert.equal(payload.schemaVersion, 2)
  assert.equal(payload.revision, 7)
  assert.equal(payload.status, 'ready')
  assert.equal(payload.timezone, 'Asia/Shanghai')
  assert.equal(payload.provider, 'aliyun')
  assert.equal(payload.pricingProfile, 'builtin')
  assert.equal(payload.configuredModelName, '测试路由')
  assert.equal(payload.completeness.scanComplete, true)
  assert.deepEqual(payload.days[0], {
    date: '2026-12-28',
    usage: [{
      model: 'qwen4-max', hour: 13, calls: '1',
      tokens: { input: '1000000', output: '1000000', cacheRead: '1000000', cacheWrite: '0' },
    }],
  })
  const text = JSON.stringify(payload)
  assert.equal(text.includes('42'), false, 'producer must not send a price or amount for central use')
  assert.equal(text.includes('grossAmount'), false)
  assert.equal(text.includes('session-private-b'), false)
  assert.equal(text.includes('apiKey'), false)
  assert.equal(text.includes('messages'), false)
})

test('loading reports never publish partial usage', () => {
  const ledger = new UsageLedger()
  ledger.addEvent('s', event(1, Date.parse('2026-12-28T05:00:00Z')))
  const payload = envelope(ledger, Date.parse('2026-12-28T05:00:01Z'))
  assert.equal(payload.status, 'loading')
  assert.equal(payload.completeness.scanComplete, false)
  assert.deepEqual(payload.days, [])
})

test('unknown models still produce raw tokens and custom tariff overrides are explicit', () => {
  const ledger = new UsageLedger({ tariffs: { 'not-in-catalog-xyz': { rates: { input: 1 } } } })
  ledger.addEvent('s', event(1, Date.parse('2026-12-28T05:00:00Z'), 'another-unknown', { inputTokens: 11, outputTokens: 1 }))
  ledger.finishScan()
  const payload = envelope(ledger, Date.parse('2026-12-28T05:00:01Z'))
  assert.equal(payload.pricingProfile, 'custom')
  assert.deepEqual(payload.days[0].usage[0].tokens, { input: '11', output: '1', cacheRead: '0', cacheWrite: '0' })
  assert.equal('grossAmount' in payload, false)
})
