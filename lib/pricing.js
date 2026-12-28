import { BUILTIN_TARIFFS, SHANGHAI_HOLIDAYS } from './catalog.js'

const TIME_ZONE = 'Asia/Shanghai'
const CLOCK_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const WEEKDAY_NUMBER = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

/** Calendar fields in the user's requested billing timezone. */
export function getShanghaiClock(ms) {
  const fields = Object.fromEntries(
    CLOCK_FORMAT.formatToParts(new Date(ms))
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, part.value]),
  )
  const dateKey = `${fields.year}-${fields.month}-${fields.day}`
  return {
    dateKey,
    monthKey: `${fields.year}-${fields.month}`,
    year: Number(fields.year),
    month: Number(fields.month),
    day: Number(fields.day),
    weekday: WEEKDAY_NUMBER[fields.weekday],
    hour: Number(fields.hour),
    minute: Number(fields.minute),
    minuteOfDay: Number(fields.hour) * 60 + Number(fields.minute),
  }
}

/** DeepSeek V4.1 Flash busy-time rule, in Asia/Shanghai. */
export function isPeakTime(ms, holidays = SHANGHAI_HOLIDAYS) {
  const clock = getShanghaiClock(ms)
  if (clock.weekday === 0 || clock.weekday === 6) return false
  if (holidays?.has?.(clock.dateKey)) return false
  return (clock.minuteOfDay >= 9 * 60 && clock.minuteOfDay < 12 * 60)
    || (clock.minuteOfDay >= 14 * 60 && clock.minuteOfDay < 18 * 60)
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0
}

/** Validate and normalize the token fields DSH persists for a model attempt. */
export function normalizeUsage(usage) {
  if (usage === null || typeof usage !== 'object') return null
  const inputTokens = usage.inputTokens
  const outputTokens = usage.outputTokens
  const cacheReadTokens = usage.cacheReadTokens ?? 0
  const cacheWriteTokens = usage.cacheWriteTokens ?? 0
  if (!count(inputTokens) || !count(outputTokens)
    || !count(cacheReadTokens) || !count(cacheWriteTokens)) return null
  // DSH's TokenUsage.inputTokens is uncached input. Cache buckets are separate.
  return { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens }
}

function validRate(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function validRates(rates) {
  return rates
    && validRate(rates.input)
    && validRate(rates.output)
    && validRate(rates.cacheRead ?? 0)
    && validRate(rates.cacheWrite ?? rates.input)
}

/**
 * Price one provider-reported usage record.
 * @returns {{ amount: number, period: string, rates: object } | null}
 */
export function priceUsage(tariff, usage, atMs, holidays = SHANGHAI_HOLIDAYS) {
  const normalized = normalizeUsage(usage)
  if (tariff === null || tariff === undefined || normalized === null) return null
  let rates = tariff.rates
  let period = 'standard'
  if (tariff.peakSchedule) {
    const peak = isPeakTime(atMs, holidays)
    period = peak ? 'peak' : 'offPeak'
    rates = peak ? tariff.peak : tariff.offPeak
  }
  if (!validRates(rates)) return null
  const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = normalized
  const amount = (
    inputTokens * rates.input
    + outputTokens * rates.output
    + cacheReadTokens * (rates.cacheRead ?? 0)
    + cacheWriteTokens * (rates.cacheWrite ?? rates.input)
  ) / 1_000_000
  if (!Number.isFinite(amount) || amount < 0) return null
  return { amount, period, rates }
}

function mergeKnown(base, override) {
  if (!override || typeof override !== 'object') return base
  return { ...base, ...override }
}

/**
 * Add user price overrides without mutating the frozen built-in catalog.
 * Overrides use the same shape as one BUILTIN_TARIFFS value. A flat model can
 * override `rates`; a peak-priced model can override `peak` and `offPeak`.
 */
export function buildTariffs(overrides = {}) {
  const tariffs = { ...BUILTIN_TARIFFS }
  if (overrides === null || typeof overrides !== 'object' || Array.isArray(overrides)) return tariffs
  for (const [model, value] of Object.entries(overrides)) {
    if (model.length === 0 || value === null || typeof value !== 'object' || Array.isArray(value)) continue
    const base = tariffs[model] ?? {}
    tariffs[model] = {
      ...base,
      ...value,
      rates: value.rates === undefined ? base.rates : mergeKnown(base.rates ?? {}, value.rates),
      peak: value.peak === undefined ? base.peak : mergeKnown(base.peak ?? {}, value.peak),
      offPeak: value.offPeak === undefined ? base.offPeak : mergeKnown(base.offPeak ?? {}, value.offPeak),
    }
  }
  return tariffs
}
