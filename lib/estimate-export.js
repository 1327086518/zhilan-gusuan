/**
 * Build the aggregate snapshot sent to a paired BaiLian ledger.
 *
 * Version 2 is deliberately metering-only: the receiver prices each model and
 * Shanghai-hour bucket with its own public price book. No locally calculated
 * amount is trusted by the central estimate.
 */

export const ESTIMATE_KIND = 'zhilan-estimate'
export const ESTIMATE_SCHEMA_VERSION = 3
export const ESTIMATE_TIMEZONE = 'Asia/Shanghai'

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('estimate count is not a safe non-negative integer')
  return String(value)
}

function isoOrNull(value) {
  return Number.isFinite(value) ? new Date(value).toISOString() : null
}

/**
 * @param {object} input
 * @param {import('./ledger.js').UsageLedger} input.ledger
 * @param {number} input.now
 * @param {object} [input.meta]
 * @param {string} input.streamId locally generated opaque installation id
 * @param {number} input.revision monotonically increasing local revision
 */
export function buildEstimateEnvelope({ ledger, now, meta = {}, streamId, revision }) {
  if (typeof streamId !== 'string' || streamId.length === 0) throw new TypeError('streamId is required')
  if (!Number.isSafeInteger(revision) || revision < 1) throw new TypeError('revision must be a positive safe integer')
  if (!Number.isFinite(now)) throw new TypeError('now must be a millisecond timestamp')
  const report = ledger.report(now, meta)
  const ready = report.status === 'ready'
  const diagnostics = report.diagnostics
  const scanComplete = ready
    && diagnostics.sessionsFailed === 0
    && diagnostics.sessionsLoaded === diagnostics.sessionsTotal
  const days = ready
    ? ledger.rawDailyUsage(now).map(day => ({
      date: day.date,
      usage: day.usage.map(bucket => ({
        model: bucket.model,
        ...(bucket.provider ? { provider: bucket.provider } : {}),
        hour: bucket.hour,
        minute: bucket.minute,
        calls: count(bucket.calls),
        tokens: {
          input: count(bucket.tokens.input),
          output: count(bucket.tokens.output),
          cacheRead: count(bucket.tokens.cacheRead),
          cacheWrite: count(bucket.tokens.cacheWrite),
        },
      })),
    }))
    : []
  return {
    kind: ESTIMATE_KIND,
    schemaVersion: ESTIMATE_SCHEMA_VERSION,
    streamId,
    revision,
    generatedAt: new Date(now).toISOString(),
    status: ready ? 'ready' : report.status === 'error' ? 'error' : 'loading',
    currency: report.currency,
    timezone: ESTIMATE_TIMEZONE,
    provider: report.provider,
    configuredModelName: report.configuredModelName,
    // The public catalogue version used by the plugin's own panel. Central
    // pricing uses its independently generated copy and never the amounts.
    priceAsOf: report.priceAsOf,
    pricingProfile: ledger.pricingProfile === 'custom' ? 'custom' : 'builtin',
    coverage: {
      firstRecordedAt: isoOrNull(report.lifetime.firstRecordedAt),
      lastRecordedAt: isoOrNull(report.lifetime.lastRecordedAt),
    },
    completeness: {
      scanComplete,
      fullyPriced: report.lifetime.unpricedCalls === 0,
      sessionsLoaded: count(diagnostics.sessionsLoaded),
      sessionsTotal: count(diagnostics.sessionsTotal),
      sessionsFailed: count(diagnostics.sessionsFailed),
      invalidEventsIgnored: count(diagnostics.invalidEventsIgnored),
      trackedCalls: count(diagnostics.trackedCalls),
      unpricedCalls: count(report.lifetime.unpricedCalls),
    },
    days,
  }
}
