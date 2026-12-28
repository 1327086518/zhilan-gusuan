import test from 'node:test'
import assert from 'node:assert/strict'

import { UsageLedger } from '../lib/ledger.js'

function event(seq, time, model, usage, overrides = {}) {
  return {
    type: 'assistant/message',
    seq,
    time,
    data: {
      usage,
      message: {
        source: {
          kind: 'model',
          provider: overrides.provider ?? 'aliyun',
          model,
        },
      },
    },
  }
}

const cheapQwen = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000 }
const cheapMinimax = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000 }
const ready = ledger => {
  ledger.finishScan()
  return ledger
}
const assertSpendIdentity = bucket => {
  const allocated = bucket.freeAllowance + bucket.promotionDiscount + bucket.voucherDiscount + bucket.estimatedPayable
  assert.ok(Math.abs(bucket.grossAmount - allocated) < 1e-7, `${bucket.grossAmount} != ${allocated}`)
}

test('natural day attribution uses Asia/Shanghai and ignores inherited copies', () => {
  const ledger = ready(new UsageLedger())
  ledger.addSnapshot({
    session: { id: 's1' },
    inheritedEventCount: 0,
    events: [
      event(0, Date.parse('2026-12-28T15:59:59Z'), 'qwen4-max', cheapQwen),
      event(1, Date.parse('2026-12-28T16:00:00Z'), 'qwen4-max', cheapQwen),
    ],
  })
  const report = ledger.report(Date.parse('2026-12-28T17:00:00Z'))
  assert.equal(report.today.key, '2026-12-29')
  assert.equal(report.month.key, '2026-12')
  assert.equal(report.today.calls, 1)
  assert.equal(report.month.calls, 2)
  assert.equal(report.lifetime.calls, 2)
  assert.ok(Math.abs(report.today.amount - 42) < 1e-8)
  assert.ok(Math.abs(report.month.amount - 84) < 1e-8)

  const forked = ready(new UsageLedger())
  forked.addSnapshot({
    session: { id: 'child' },
    inheritedEventCount: 1,
    events: [
      event(0, Date.parse('2026-12-28T15:59:59Z'), 'qwen4-max', cheapQwen),
      event(1, Date.parse('2026-12-28T16:00:00Z'), 'qwen4-max', cheapQwen),
    ],
  })
  assert.equal(forked.report(Date.parse('2026-12-28T17:00:00Z')).lifetime.calls, 1)
})

test('calendar month resets on the first at Shanghai midnight', () => {
  const ledger = ready(new UsageLedger())
  ledger.addEvent('s1', event(1, Date.parse('2026-11-30T15:59:59Z'), 'qwen4-max', cheapQwen))
  ledger.addEvent('s1', event(2, Date.parse('2026-11-30T16:00:00Z'), 'qwen4-max', cheapQwen))
  const report = ledger.report(Date.parse('2026-12-28T05:00:00Z'))
  assert.equal(report.month.key, '2026-12')
  assert.equal(report.month.calls, 1)
  assert.equal(report.lifetime.calls, 2)
})

test('startup replay and live append dedupe by session id and seq', () => {
  const ledger = ready(new UsageLedger())
  const time = Date.parse('2026-12-28T05:00:00Z')
  const first = event(7, time, 'qwen4-max', cheapQwen)
  assert.equal(ledger.addEvent('session-a', first), true)
  assert.equal(ledger.addEvent('session-a', first), false)
  assert.equal(ledger.addSnapshot({ session: { id: 'session-a' }, events: [first] }), 0)
  assert.equal(ledger.addEvent('session-b', first), true)
  assert.equal(ledger.report(time).lifetime.calls, 2)
})

test('other providers, non-model messages and malformed usage are excluded', () => {
  const ledger = ready(new UsageLedger({ provider: 'aliyun' }))
  const time = Date.parse('2026-12-28T05:00:00Z')
  assert.equal(ledger.addEvent('s', event(1, time, 'deepseek-flash', cheapQwen, { provider: 'deepseek-account' })), false)
  assert.equal(ledger.addEvent('s', { type: 'user/message', seq: 2, time, data: {} }), false)
  assert.equal(ledger.addEvent('s', event(3, time, 'qwen4-max', { inputTokens: -4, outputTokens: 1 })), false)
  assert.equal(ledger.addEvent('s', { ...event(4, time, 'qwen4-max', cheapQwen), data: { message: { source: { kind: 'model', provider: 'aliyun', model: 'qwen4-max' } } } }), false)
  const report = ledger.report(time)
  assert.equal(report.lifetime.calls, 0)
  assert.equal(report.diagnostics.invalidEventsIgnored, 1)
})

test('per-model amounts aggregate and the student credit covers eligible Zhilan models', () => {
  const ledger = ready(new UsageLedger())
  const time = Date.parse('2026-12-28T05:00:00Z')
  ledger.addEvent('s', event(1, time, 'qwen4-max', cheapQwen))
  ledger.addEvent('s', event(2, time + 1000, 'MiniMax/MiniMax-M4', cheapMinimax))
  const report = ledger.report(time + 2000)
  assert.equal(report.models.length, 2)
  assert.equal(report.today.calls, 2)
  assert.ok(Math.abs(report.today.amount - 67.3) < 1e-8)
  assert.ok(Math.abs(report.coupon.eligibleUsed - 42) < 1e-8)
  assert.ok(Math.abs(report.coupon.ineligibleUsed - 25.3) < 1e-8)
  assert.ok(Math.abs(report.coupon.estimatedRemaining - 258) < 1e-8)
  assert.ok(Math.abs(report.coupon.estimatedSelfPay - 25.3) < 1e-8)
  assert.equal(report.coupon.hasThirdPartyUsage, true)
})

test('an older coupon can optionally cover vendor-direct usage', () => {
  const ledger = ready(new UsageLedger({ coupon: { thirdPartyEligible: true } }))
  const time = Date.parse('2026-12-28T05:00:00Z')
  ledger.addEvent('s', event(1, time, 'MiniMax/MiniMax-M4', cheapMinimax))
  const report = ledger.report(time + 1000)
  assert.ok(Math.abs(report.coupon.eligibleUsed - 25.3) < 1e-8)
  assert.ok(Math.abs(report.coupon.estimatedSelfPay) < 1e-8)
  assert.equal(report.coupon.ineligibleUsed, 0)
})

test('credit exhaustion moves eligible overage into estimated cash due', () => {
  const ledger = ready(new UsageLedger())
  const time = Date.parse('2026-12-28T05:00:00Z')
  // qwen4-max: 10 CNY per million uncached input -> 1000 CNY for 100M input.
  ledger.addEvent('s', event(1, time, 'qwen4-max', { inputTokens: 100_000_000, outputTokens: 0 }))
  const report = ledger.report(time + 1000)
  assert.ok(Math.abs(report.lifetime.amount - 1000) < 1e-8)
  assert.equal(report.coupon.estimatedRemaining, 0)
  assert.ok(Math.abs(report.coupon.eligibleUsed - 1000) < 1e-8)
  assert.ok(Math.abs(report.coupon.estimatedSelfPay - 700) < 1e-8)
})

test('unknown models contribute tokens and a warning but never invented money', () => {
  const ledger = ready(new UsageLedger())
  const time = Date.parse('2026-12-28T05:00:00Z')
  ledger.addEvent('s', event(1, time, 'some-future-model', {
    inputTokens: 1200, outputTokens: 345, cacheReadTokens: 67,
  }))
  const report = ledger.report(time + 1000)
  assert.equal(report.today.calls, 1)
  assert.equal(report.today.unpricedCalls, 1)
  assert.equal(report.today.amount, 0)
  assert.deepEqual(report.today.tokens, { input: 1200, output: 345, cacheRead: 67, cacheWrite: 0 })
  assert.equal(report.models[0].priced, false)
  assert.equal(report.lifetime.unpricedCalls, 1)
  assert.equal(report.coupon.estimatedSelfPay, 0)
  assert.equal(report.coupon.estimatedRemaining, 300)
})

test('the disabled-credit option reports all priced usage as cash due', () => {
  const ledger = ready(new UsageLedger({ coupon: { enabled: false } }))
  const time = Date.parse('2026-12-28T05:00:00Z')
  ledger.addEvent('s', event(1, time, 'qwen4-max', cheapQwen))
  const report = ledger.report(time + 1000)
  assert.equal(report.coupon.enabled, false)
  assert.equal(report.coupon.estimatedRemaining, 0)
  assert.ok(Math.abs(report.coupon.estimatedSelfPay - 42) < 1e-8)
})

test('DeepSeek Flash follows the official bill layers: free allowance, activity discount, voucher, payable', () => {
  const ledger = ready(new UsageLedger())
  const offPeak = Date.parse('2026-12-28T05:00:00Z') // 13:00 Shanghai, ¥1 / million input
  // 10M uncached input -> ¥10.00 raw list price.
  ledger.addEvent('s', event(1, offPeak, 'deepseek-v4.1-flash-1214', {
    inputTokens: 10_000_000, outputTokens: 0,
  }))
  let report = ledger.report(offPeak + 1000)
  assert.ok(Math.abs(report.today.grossAmount - 10) < 1e-8)
  assert.ok(Math.abs(report.today.freeAllowance - 1) < 1e-8)
  assert.ok(Math.abs(report.today.amount - 9) < 1e-8) // official-style catalog usage total
  assert.ok(Math.abs(report.today.promotionDiscount - 0.099) < 1e-8)
  assert.ok(Math.abs(report.today.netAmount - 8.901) < 1e-8)
  assert.ok(Math.abs(report.today.voucherDiscount - 8.901) < 1e-8)
  assert.equal(report.today.estimatedPayable, 0)
  assert.ok(Math.abs(report.coupon.eligibleUsed - 8.901) < 1e-8)
  assert.ok(Math.abs(report.coupon.estimatedRemaining - 291.099) < 1e-8)
  assertSpendIdentity(report.today)

  // The allowance is already consumed once per model; activity discount and
  // voucher still apply to later usage in the same period.
  ledger.addEvent('s', event(2, offPeak + 1000, 'deepseek-v4.1-flash-1214', {
    inputTokens: 2_000_000, outputTokens: 0,
  }))
  report = ledger.report(offPeak + 2000)
  assert.ok(Math.abs(report.today.grossAmount - 12) < 1e-8)
  assert.ok(Math.abs(report.today.freeAllowance - 1) < 1e-8)
  assert.ok(Math.abs(report.today.amount - 11) < 1e-8)
  assert.ok(Math.abs(report.today.promotionDiscount - 0.121) < 1e-8)
  assert.ok(Math.abs(report.today.netAmount - 10.879) < 1e-8)
  assert.ok(Math.abs(report.today.voucherDiscount - 10.879) < 1e-8)
  assert.equal(report.today.estimatedPayable, 0)
  assertSpendIdentity(report.today)
})

test('free allowance is consumed in the earliest period and never granted again in a later month', () => {
  const ledger = ready(new UsageLedger())
  const november = Date.parse('2026-11-30T15:00:00Z') // Nov 30 23:00 Shanghai
  const december = Date.parse('2026-11-30T16:00:00Z') // Dec 1 00:00 Shanghai
  ledger.addEvent('s', event(1, november, 'deepseek-v4.1-flash-1214', { inputTokens: 10_000_000, outputTokens: 0 }))
  ledger.addEvent('s', event(2, december, 'deepseek-v4.1-flash-1214', { inputTokens: 2_000_000, outputTokens: 0 }))
  const report = ledger.report(Date.parse('2026-12-28T05:00:00Z'))
  assert.ok(Math.abs(report.month.grossAmount - 2) < 1e-8)
  assert.equal(report.month.freeAllowance, 0)
  assert.ok(Math.abs(report.month.amount - 2) < 1e-8)
  assert.ok(Math.abs(report.lifetime.freeAllowance - 1) < 1e-8)
})

test('a small student voucher pays the post-promotion amount and the rest becomes payable', () => {
  const ledger = ready(new UsageLedger({ coupon: { faceValue: 5 } }))
  const time = Date.parse('2026-12-28T05:00:00Z')
  ledger.addEvent('s', event(1, time, 'deepseek-v4.1-flash-1214', { inputTokens: 10_000_000, outputTokens: 0 }))
  const report = ledger.report(time + 1000)
  // 10 - 1 free allowance = 9 catalog; - 0.099 activity = 8.901 net.
  assert.ok(Math.abs(report.coupon.covered - 5) < 1e-8)
  assert.equal(report.coupon.estimatedRemaining, 0)
  assert.ok(Math.abs(report.coupon.estimatedSelfPay - 3.901) < 1e-8)
  assert.ok(Math.abs(report.today.estimatedPayable - 3.901) < 1e-8)
})

test('total spend is grossAmount and keeps growing after the voucher is exhausted', () => {
  const ledger = ready(new UsageLedger({ coupon: { faceValue: 5 } }))
  const time = Date.parse('2026-12-28T05:00:00Z')
  ledger.addEvent('s', event(1, time, 'deepseek-v4.1-flash-1214', { inputTokens: 10_000_000, outputTokens: 0 }))
  let report = ledger.report(time + 1000)
  assert.equal(report.today.grossAmount, 10) // main “spend”, never capped at the voucher face value
  assert.equal(report.today.estimatedPayable, 3.901)
  assertSpendIdentity(report.today)

  ledger.addEvent('s', event(2, time + 1000, 'deepseek-v4.1-flash-1214', { inputTokens: 10_000_000, outputTokens: 0 }))
  report = ledger.report(time + 2000)
  // Second ¥10 of usage: no allowance left, 1.1% activity discount = ¥0.11,
  // no voucher left, so ¥9.89 is self-pay. Total spend still rises to ¥20.
  assert.equal(report.today.grossAmount, 20)
  assert.equal(report.today.freeAllowance, 1)
  assert.ok(Math.abs(report.today.promotionDiscount - 0.209) < 1e-8)
  assert.equal(report.today.voucherDiscount, 5) // voucher did not grow past its remaining balance
  assert.ok(Math.abs(report.today.estimatedPayable - 13.791) < 1e-8)
  assertSpendIdentity(report.today)
  assertSpendIdentity(report.month)
  assertSpendIdentity(report.lifetime)
  assertSpendIdentity(report.models[0].today)
})

test('allowance and activity discount can be overridden for other accounts and plans', () => {
  const ledger = ready(new UsageLedger({
    tariffs: { 'deepseek-v4.1-flash-1214': { freeAllowanceCny: 0, activityDiscountRate: 0 } },
  }))
  const time = Date.parse('2026-12-28T05:00:00Z')
  ledger.addEvent('s', event(1, time, 'deepseek-v4.1-flash-1214', { inputTokens: 10_000_000, outputTokens: 0 }))
  const report = ledger.report(time + 1000)
  assert.equal(report.today.freeAllowance, 0)
  assert.equal(report.today.promotionDiscount, 0)
  assert.ok(Math.abs(report.today.amount - 10) < 1e-8)
  assert.ok(Math.abs(report.coupon.estimatedRemaining - 290) < 1e-8)
})
