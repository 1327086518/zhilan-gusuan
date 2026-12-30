import {
  COUPON_RULES,
  DEFAULT_PROVIDER,
  PRICE_AS_OF,
  SHANGHAI_HOLIDAYS,
} from './catalog.js'
import {
  buildTariffs,
  getShanghaiClock,
  normalizeUsage,
  priceUsage,
} from './pricing.js'

const round = value => Math.round((value + Number.EPSILON) * 1e8) / 1e8

function emptyBucket() {
  return {
    // Primary amount: estimated official-style catalog usage total, after
    // free-allowance deduction and before activity discounts/vouchers.
    amount: 0,
    grossAmount: 0,
    freeAllowance: 0,
    promotionDiscount: 0,
    netAmount: 0,
    voucherDiscount: 0,
    estimatedPayable: 0,
    calls: 0,
    pricedCalls: 0,
    unpricedCalls: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  }
}

function addTokens(bucket, usage) {
  bucket.tokens.input += usage.inputTokens
  bucket.tokens.output += usage.outputTokens
  bucket.tokens.cacheRead += usage.cacheReadTokens
  bucket.tokens.cacheWrite += usage.cacheWriteTokens
}

function publicBucket(bucket) {
  return {
    amount: round(bucket.amount),
    grossAmount: round(bucket.grossAmount),
    freeAllowance: round(bucket.freeAllowance),
    promotionDiscount: round(bucket.promotionDiscount),
    netAmount: round(bucket.netAmount),
    voucherDiscount: round(bucket.voucherDiscount),
    estimatedPayable: round(bucket.estimatedPayable),
    calls: bucket.calls,
    pricedCalls: bucket.pricedCalls,
    unpricedCalls: bucket.unpricedCalls,
    tokens: { ...bucket.tokens },
  }
}

/**
 * In-memory, replayable fold of billable usage found in DSH's own session logs.
 * Keys are sessionId + event seq so the startup replay and live append feed
 * can overlap without ever counting one attempt twice.
 */
export class UsageLedger {
  constructor(options = {}) {
    this.provider = typeof options.provider === 'string' && options.provider.length > 0
      ? options.provider
      : DEFAULT_PROVIDER
    this.providers = new Set([this.provider])
    if (Array.isArray(options.providers)) {
      for (const provider of options.providers) {
        if (typeof provider === 'string' && provider.trim()) this.providers.add(provider.trim())
      }
    }
    this.routeTrackingSince = Number.isFinite(options.routeTrackingSince) && options.routeTrackingSince >= 0
      ? options.routeTrackingSince
      : null
    this.tariffs = buildTariffs(options.tariffs)
    this.remoteProviders = new Set(
      Array.isArray(options.remoteProviders)
        ? options.remoteProviders.filter(provider => typeof provider === 'string' && provider.trim()).map(provider => provider.trim())
        : [],
    )
    this.pricingProfile = options.tariffs && typeof options.tariffs === 'object'
      && !Array.isArray(options.tariffs) && Object.keys(options.tariffs).length > 0
      ? 'custom'
      : 'builtin'
    this.holidays = options.holidays instanceof Set ? options.holidays : SHANGHAI_HOLIDAYS
    const coupon = options.coupon && typeof options.coupon === 'object' ? options.coupon : {}
    this.coupon = {
      enabled: coupon.enabled !== false,
      faceValue: typeof coupon.faceValue === 'number' && Number.isFinite(coupon.faceValue) && coupon.faceValue >= 0
        ? coupon.faceValue
        : COUPON_RULES.faceValue,
      thirdPartyEligible: coupon.thirdPartyEligible === true,
    }
    this.entries = new Map()
    this.status = 'loading'
    this.scan = { loaded: 0, total: 0, failed: 0 }
    this.invalidEventsIgnored = 0
    this.lastError = null
  }

  /**
   * A machine's catalog exposes `<providerId>/<upstreamModelId>`. The B-side
   * DSH persists that namespaced id as the assistant message's model, while
   * the built-in tariffs are keyed by the bare upstream id. Only remote routes
   * get prefix-stripped, and an exact tariff for the full id wins first so
   * custom overrides still work.
   */
  resolveTariffModel(provider, model) {
    if (!this.remoteProviders.has(provider)) return model
    if (Object.hasOwn(this.tariffs, model)) return model
    const slash = model.indexOf('/')
    if (slash <= 0 || slash === model.length - 1) return model
    const upstreamModel = model.slice(slash + 1)
    return Object.hasOwn(this.tariffs, upstreamModel) ? upstreamModel : model
  }

  markScanProgress(loaded, total) {
    this.scan.loaded = loaded
    this.scan.total = total
  }

  finishScan() {
    this.status = 'ready'
    this.lastError = null
  }

  failScan(error) {
    this.status = 'error'
    this.lastError = error instanceof Error ? error.message : String(error)
  }

  /**
   * Fold one durable event. Returns true only when a new billable usage record
   * entered the ledger.
   */
  addEvent(sessionId, event, inheritedEventCount = 0) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) return false
    if (!event || event.type !== 'assistant/message') return false
    if (!Number.isSafeInteger(event.seq) || event.seq < 0) return false
    if (Number.isFinite(inheritedEventCount) && event.seq < inheritedEventCount) return false
    const data = event.data
    if (!data || typeof data !== 'object') return false
    const source = data.message?.source
    if (!source || source.kind !== 'model') return false
    if (!this.providers.has(source.provider)) return false
    if (typeof source.model !== 'string' || source.model.length === 0) return false
    if (data.usage === undefined) return false
    const usage = normalizeUsage(data.usage)
    if (usage === null) {
      this.invalidEventsIgnored += 1
      return false
    }
    if (!Number.isFinite(event.time) || event.time <= 0) {
      this.invalidEventsIgnored += 1
      return false
    }
    const key = `${sessionId}\0${event.seq}`
    if (this.entries.has(key)) return false
    const model = this.resolveTariffModel(source.provider, source.model)
    this.entries.set(key, {
      sessionId,
      seq: event.seq,
      time: event.time,
      provider: source.provider,
      model,
      usage,
    })
    return true
  }

  /** Fold an official sessionQuery.readSession() snapshot. */
  addSnapshot(snapshot) {
    const sessionId = snapshot?.session?.id
    const inheritedEventCount = Number(snapshot?.inheritedEventCount ?? 0)
    let added = 0
    for (const event of snapshot?.events ?? []) {
      if (this.addEvent(sessionId, event, inheritedEventCount)) added += 1
    }
    return added
  }

  /**
   * Raw metering for central repricing: model, Shanghai hour and the four
   * provider-reported token buckets. No prices or amounts are attached.
   */
  rawDailyUsage(now = Date.now()) {
    const days = new Map()
    for (const entry of this.entries.values()) {
      if (entry.time > now) continue
      const clock = getShanghaiClock(entry.time)
      let day = days.get(clock.dateKey)
      if (!day) {
        day = { date: clock.dateKey, usage: new Map() }
        days.set(clock.dateKey, day)
      }
      const routed = this.routeTrackingSince !== null && entry.time >= this.routeTrackingSince && typeof entry.provider === 'string' && entry.provider.length > 0
      const key = `${entry.model}\u0000${clock.hour}\u0000${clock.minute}\u0000${routed ? entry.provider : ''}`
      let bucket = day.usage.get(key)
      if (!bucket) {
        bucket = {
          model: entry.model,
          ...(routed ? { provider: entry.provider } : {}),
          hour: clock.hour,
          minute: clock.minute,
          calls: 0,
          tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        }
        day.usage.set(key, bucket)
      }
      bucket.calls += 1
      bucket.tokens.input += entry.usage.inputTokens
      bucket.tokens.output += entry.usage.outputTokens
      bucket.tokens.cacheRead += entry.usage.cacheReadTokens
      bucket.tokens.cacheWrite += entry.usage.cacheWriteTokens
    }
    return [...days.values()]
      .sort((left, right) => left.date.localeCompare(right.date))
      .map(day => ({
        date: day.date,
        usage: [...day.usage.values()].sort((left, right) => left.model.localeCompare(right.model) || left.hour - right.hour || left.minute - right.minute),
      }))
  }

  couponEligibility(tariff) {
    if (!tariff) return false
    if (tariff.couponEligible === true) return true
    return tariff.couponEligible === 'third-party' && this.coupon.thirdPartyEligible
  }

  /**
   * Build a serializable snapshot for the dock and its detail panel.
   * `meta.modelName` is optional presentation data read from the current DSH
   * provider configuration; it never affects billing arithmetic.
   */
  report(now = Date.now(), meta = {}, options = {}) {
    const todayKey = getShanghaiClock(now).dateKey
    const monthKey = todayKey.slice(0, 7)
    const today = emptyBucket()
    const month = emptyBucket()
    const lifetime = emptyBucket()
    const models = new Map()
    const days = options.includeDays === true ? new Map() : null
    let firstRecordedAt = null
    let lastRecordedAt = null
    let eligibleNetUsed = 0
    let ineligibleNetUsed = 0
    let voucherApplied = 0

    // Allowances and vouchers are consumed chronologically, not per calendar
    // bucket. Sorting makes today's/month's share stable when the report is
    // rebuilt at midnight or after a restart.
    const ordered = [...this.entries.values()].sort((left, right) => left.time - right.time
      || left.sessionId.localeCompare(right.sessionId)
      || left.seq - right.seq)
    const freeRemaining = new Map()
    const couponEnabled = this.coupon.enabled
    const faceValue = this.coupon.faceValue
    let voucherRemaining = couponEnabled ? faceValue : 0

    for (const entry of ordered) {
      if (entry.time > now) break
      const tariff = this.tariffs[entry.model]
      const priced = tariff ? priceUsage(tariff, entry.usage, entry.time, this.holidays) : null
      const clock = getShanghaiClock(entry.time)
      const eligible = this.couponEligibility(tariff)
      const inToday = clock.dateKey === todayKey
      const inMonth = clock.monthKey === monthKey
      let gross = 0
      let freeAllowance = 0
      let promotionDiscount = 0
      let catalogAmount = 0
      let netAmount = 0
      let voucherDiscount = 0
      let payable = 0

      if (priced) {
        gross = priced.amount
        if (!freeRemaining.has(entry.model)) {
          const configured = tariff.freeAllowanceCny
          freeRemaining.set(entry.model, typeof configured === 'number' && Number.isFinite(configured) && configured > 0
            ? configured
            : 0)
        }
        freeAllowance = Math.min(gross, freeRemaining.get(entry.model))
        freeRemaining.set(entry.model, freeRemaining.get(entry.model) - freeAllowance)

        // Official "目录用量总价": raw list-price usage less new-user free
        // allowance, before limited-time activity discounts and vouchers.
        catalogAmount = gross - freeAllowance
        const configuredRate = tariff.activityDiscountRate
        const rate = typeof configuredRate === 'number' && Number.isFinite(configuredRate)
          ? Math.min(1, Math.max(0, configuredRate))
          : 0
        promotionDiscount = catalogAmount * rate
        netAmount = catalogAmount - promotionDiscount

        if (couponEnabled && eligible) {
          voucherDiscount = Math.min(netAmount, voucherRemaining)
          voucherRemaining -= voucherDiscount
          voucherApplied += voucherDiscount
          eligibleNetUsed += netAmount
          payable = netAmount - voucherDiscount
        } else {
          payable = netAmount
          if (couponEnabled) ineligibleNetUsed += netAmount
        }
      }

      let day = null
      let dayModel = null
      if (days) {
        const date = clock.dateKey
        day = days.get(date)
        if (!day) {
          day = { date, bucket: emptyBucket(), models: new Map() }
          days.set(date, day)
        }
        dayModel = day.models.get(entry.model)
        if (!dayModel) {
          dayModel = { model: entry.model, priced: priced !== null, bucket: emptyBucket() }
          day.models.set(entry.model, dayModel)
        }
        if (priced === null) dayModel.priced = false
      }

      let model = models.get(entry.model)
      if (!model) {
        model = {
          model: entry.model,
          displayName: tariff?.displayName ?? entry.model,
          priced: priced !== null,
          couponEligible: eligible,
          today: emptyBucket(),
          month: emptyBucket(),
          lifetime: emptyBucket(),
        }
        models.set(entry.model, model)
      }
      if (priced === null) model.priced = false
      if (firstRecordedAt === null || entry.time < firstRecordedAt) firstRecordedAt = entry.time
      if (lastRecordedAt === null || entry.time > lastRecordedAt) lastRecordedAt = entry.time

      for (const bucket of [lifetime, inMonth ? month : null, inToday ? today : null, day?.bucket ?? null]) {
        if (!bucket) continue
        bucket.calls += 1
        if (priced) {
          bucket.amount += catalogAmount
          bucket.grossAmount += gross
          bucket.freeAllowance += freeAllowance
          bucket.promotionDiscount += promotionDiscount
          bucket.netAmount += netAmount
          bucket.voucherDiscount += voucherDiscount
          bucket.estimatedPayable += payable
          bucket.pricedCalls += 1
        } else {
          bucket.unpricedCalls += 1
        }
        addTokens(bucket, entry.usage)
      }
      for (const bucket of [model.lifetime, inMonth ? model.month : null, inToday ? model.today : null, dayModel?.bucket ?? null]) {
        if (!bucket) continue
        bucket.calls += 1
        if (priced) {
          bucket.amount += catalogAmount
          bucket.grossAmount += gross
          bucket.freeAllowance += freeAllowance
          bucket.promotionDiscount += promotionDiscount
          bucket.netAmount += netAmount
          bucket.voucherDiscount += voucherDiscount
          bucket.estimatedPayable += payable
          bucket.pricedCalls += 1
        } else {
          bucket.unpricedCalls += 1
        }
        addTokens(bucket, entry.usage)
      }
    }

    const totalNet = lifetime.netAmount
    const remaining = couponEnabled ? Math.max(0, faceValue - voucherApplied) : 0

    const daily = days
      ? [...days.values()]
        .sort((left, right) => left.date.localeCompare(right.date))
        .map(day => ({
          date: day.date,
          ...publicBucket(day.bucket),
          models: [...day.models.values()]
            .map(model => ({ model: model.model, priced: model.priced, ...publicBucket(model.bucket) }))
            .sort((left, right) => left.model.localeCompare(right.model)),
        }))
      : null

    return {
      schemaVersion: 1,
      status: this.status,
      generatedAt: now,
      priceAsOf: PRICE_AS_OF,
      currency: 'CNY',
      timezone: 'Asia/Shanghai',
      provider: this.provider,
      configuredModelName: typeof meta.modelName === 'string' && meta.modelName.length > 0
        ? meta.modelName
        : null,
      today: { key: todayKey, ...publicBucket(today) },
      month: { key: monthKey, ...publicBucket(month) },
      lifetime: {
        ...publicBucket(lifetime),
        firstRecordedAt,
        lastRecordedAt,
      },
      coupon: {
        enabled: couponEnabled,
        faceValue,
        eligibleUsed: round(couponEnabled ? eligibleNetUsed : 0),
        ineligibleUsed: round(couponEnabled ? ineligibleNetUsed : totalNet),
        covered: round(couponEnabled ? voucherApplied : 0),
        estimatedRemaining: round(remaining),
        estimatedSelfPay: round(lifetime.estimatedPayable),
        thirdPartyEligible: this.coupon.thirdPartyEligible,
        hasThirdPartyUsage: ineligibleNetUsed > 0,
      },
      models: [...models.values()]
        .map(model => ({
          model: model.model,
          displayName: model.displayName,
          priced: model.lifetime.unpricedCalls === 0,
          couponEligible: model.couponEligible,
          today: publicBucket(model.today),
          month: publicBucket(model.month),
          lifetime: publicBucket(model.lifetime),
        }))
        .sort((left, right) => right.month.amount - left.month.amount
          || right.month.calls - left.month.calls
          || left.model.localeCompare(right.model)),
      diagnostics: {
        trackedCalls: this.entries.size,
        sessionsLoaded: this.scan.loaded,
        sessionsTotal: this.scan.total,
        sessionsFailed: this.scan.failed,
        invalidEventsIgnored: this.invalidEventsIgnored,
        lastError: this.lastError,
      },
      ...(daily ? { days: daily } : {}),
    }
  }
}
