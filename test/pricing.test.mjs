import test from 'node:test'
import assert from 'node:assert/strict'

import { BUILTIN_TARIFFS, SHANGHAI_HOLIDAYS } from '../lib/catalog.js'
import {
  buildTariffs,
  getShanghaiClock,
  isPeakTime,
  normalizeUsage,
  priceUsage,
} from '../lib/pricing.js'

const MILLION = 1_000_000
const usage = (inputTokens, outputTokens, cacheReadTokens = 0, cacheWriteTokens = 0) => ({
  inputTokens,
  outputTokens,
  cacheReadTokens,
  cacheWriteTokens,
})

test('Shanghai calendar fields cross UTC date boundaries correctly', () => {
  assert.equal(getShanghaiClock(Date.parse('2026-12-28T15:59:59Z')).dateKey, '2026-12-28')
  assert.equal(getShanghaiClock(Date.parse('2026-12-28T16:00:00Z')).dateKey, '2026-12-29')
  assert.equal(getShanghaiClock(Date.parse('2026-11-30T16:00:00Z')).monthKey, '2026-12')
  assert.equal(getShanghaiClock(Date.parse('2026-11-30T15:59:59Z')).monthKey, '2026-11')
})

test('DeepSeek V4.1 Flash busy hours use half-open Asia/Shanghai windows', () => {
  assert.equal(isPeakTime(Date.parse('2026-12-28T01:00:00Z')), true)   // Mon 09:00
  assert.equal(isPeakTime(Date.parse('2026-12-28T04:00:00Z')), false)  // Mon 12:00
  assert.equal(isPeakTime(Date.parse('2026-12-28T06:00:00Z')), true)   // Mon 14:00
  assert.equal(isPeakTime(Date.parse('2026-12-28T10:00:00Z')), false)  // Mon 18:00
  assert.equal(isPeakTime(Date.parse('2026-12-28T03:59:59Z')), true)
  assert.equal(isPeakTime(Date.parse('2026-12-28T09:59:59Z')), true)
})

test('weekends, statutory holidays and make-up work weekends are off-peak', () => {
  assert.equal(isPeakTime(Date.parse('2026-12-26T02:00:00Z')), false) // Saturday
  assert.equal(isPeakTime(Date.parse('2026-10-01T02:00:00Z')), false) // National Day
  assert.equal(isPeakTime(Date.parse('2027-02-08T02:00:00Z')), false) // Spring Festival
  // 2026-10-10 is an adjusted working Saturday; weekends stay off-peak.
  assert.equal(isPeakTime(Date.parse('2026-10-10T02:00:00Z')), false)
  assert.ok(SHANGHAI_HOLIDAYS.has('2026-10-01'))
})

test('DeepSeek Flash prices uncached input, output and cache reads separately', () => {
  const flash = BUILTIN_TARIFFS['deepseek-v4.1-flash-1214']
  const u = usage(MILLION, MILLION, MILLION)
  const peak = priceUsage(flash, u, Date.parse('2026-12-28T02:00:00Z'))
  const offPeak = priceUsage(flash, u, Date.parse('2026-12-28T05:00:00Z'))
  assert.equal(peak.period, 'peak')
  assert.ok(Math.abs(peak.amount - 10.04) < 1e-12)
  assert.equal(offPeak.period, 'offPeak')
  assert.ok(Math.abs(offPeak.amount - 5.02) < 1e-12)
})

test('all screenshot models have explicit list-price tariffs', () => {
  const at = Date.parse('2026-12-28T02:00:00Z')
  const u = usage(MILLION, MILLION, MILLION)
  const expected = new Map([
    ['deepseek-v4.1-flash-1214', 10.04],
    ['MiniMax/MiniMax-M4', 25.3],
    ['glm-5.4', 38],
    ['qwen4-max', 42],
    ['kimi-k3.1-pro', 82.3],
    ['glm-5.3', 38],
    ['deepseek-v4-pro', 37],
  ])
  for (const [model, total] of expected) {
    const result = priceUsage(BUILTIN_TARIFFS[model], u, at)
    assert.ok(result, model)
    assert.ok(Math.abs(result.amount - total) < 1e-10, `${model}: ${result.amount}`)
  }
  assert.equal(BUILTIN_TARIFFS['MiniMax/MiniMax-M4'].couponEligible, 'third-party')
  assert.equal(BUILTIN_TARIFFS['qwen4-max'].couponEligible, true)
})

test('malformed or incomplete usage is refused instead of guessed', () => {
  assert.equal(normalizeUsage(null), null)
  assert.equal(normalizeUsage({ inputTokens: 1 }), null)
  assert.equal(normalizeUsage({ inputTokens: -1, outputTokens: 2 }), null)
  assert.equal(normalizeUsage({ inputTokens: 1.5, outputTokens: 2 }), null)
  assert.equal(normalizeUsage({ inputTokens: 1, outputTokens: 2, cacheReadTokens: Number.NaN }), null)
  assert.deepEqual(normalizeUsage({ inputTokens: 1, outputTokens: 2 }), {
    inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0,
  })
})

test('config overrides can add an unpriced model without mutating the built-ins', () => {
  const extra = { input: 3, output: 9, cacheRead: 0.5 }
  const tariffs = buildTariffs({ 'new-zhilan-model': { rates: extra, couponEligible: true } })
  const result = priceUsage(tariffs['new-zhilan-model'], usage(MILLION, MILLION, MILLION), Date.now())
  assert.ok(Math.abs(result.amount - 12.5) < 1e-12)
  assert.equal(Object.hasOwn(BUILTIN_TARIFFS, 'new-zhilan-model'), false)
  assert.equal(tariffs['new-zhilan-model'].rates.input, 3)
})
