/**
 * Host half of the Zhilan usage meter.
 *
 * It replays the official DSH logical session corpus once, then folds the
 * post-commit session/event feed. Only aggregated numbers and token counts
 * leave the Host; message text is never copied into the ledger or the route.
 */

import { UsageLedger } from './lib/ledger.js'
import { resolveConfiguredModelName } from './lib/provider-name.js'
import { EstimateSyncAgent, syncOptions } from './lib/sync-agent.js'
import { applyRemoteShare } from './lib/api-share-client.js'
import { REMOTE_ROUTE } from './lib/remote.js'

export const name = 'dsh-zhilan-meter'
export const inject = ['sessionQuery', 'webServer']
export const SNAPSHOT_PATH = '/api/zhilan-meter/snapshot'

/**
 * Providers whose assistant messages belong in the local estimate.
 *
 * Besides the configured direct routes, always include the route written by
 * the B-side "connect A machine" flow. Remote usage is still persisted in this
 * machine's DSH sessions under `apishare`; without it a connected client would
 * ignore every proxied call and keep showing zero.
 */
export function meteredProviders(config = {}) {
  const providers = []
  if (Array.isArray(config?.providers)) {
    for (const provider of config.providers) {
      if (typeof provider === 'string' && provider.trim()) providers.push(provider.trim())
    }
  }
  providers.push(REMOTE_ROUTE)
  return providers
}

/**
 * Read the label the current DSH user gave to the metered provider route.
 * Only provider id and display name are inspected; keys and endpoints stay in
 * DSH's own configuration and are never copied into the report.
 */
export function currentModelName(ctx, providerId) {
  try {
    const llm = ctx?.get?.('llm') ?? ctx?.llm
    if (!llm || typeof llm.listProviders !== 'function') return ''
    return resolveConfiguredModelName(llm.listProviders(), providerId)
  } catch (error) {
    console.warn(`[dsh-zhilan-meter] Could not read provider display name: ${error?.message ?? error}`)
    return ''
  }
}

function json(resource, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

export function apply(ctx, config = {}) {
  const ledger = new UsageLedger({
    provider: config?.provider,
    providers: meteredProviders(config),
    remoteProviders: [REMOTE_ROUTE],
    tariffs: config?.tariffs,
    coupon: config?.coupon,
  })
  let disposed = false
  let retryTimer = null
  let syncAgent = null
  const syncConfig = syncOptions(config)
  if (syncConfig) {
    try {
      syncAgent = new EstimateSyncAgent({
        ledger,
        url: syncConfig.url,
        token: syncConfig.token,
        statePath: syncConfig.statePath,
        debounceMs: syncConfig.debounceMs,
        heartbeatMs: syncConfig.heartbeatMs,
        requestTimeoutMs: syncConfig.requestTimeoutMs,
        retryBaseMs: syncConfig.retryBaseMs,
        retryMaxMs: syncConfig.retryMaxMs,
        trackRoute: syncConfig.trackRoute === true,
        getMeta: () => ({ modelName: currentModelName(ctx, ledger.provider) }),
      })
    } catch (error) {
      console.warn(`[dsh-zhilan-meter] Sync is disabled: ${error?.message ?? error}`)
    }
  }

  const initialize = async () => {
    ledger.status = 'loading'
    ledger.lastError = null
    try {
      const records = await ctx.sessionQuery.listSessions()
      if (disposed) return
      ledger.scan.total = records.length
      ledger.scan.loaded = 0
      ledger.scan.failed = 0
      for (const record of records) {
        if (disposed) return
        const id = record?.header?.id
        try {
          const snapshot = await ctx.sessionQuery.readSession(id)
          if (disposed) return
          ledger.addSnapshot(snapshot)
        } catch (error) {
          ledger.scan.failed += 1
          console.warn(`[dsh-zhilan-meter] Could not read session ${String(id)}: ${error?.message ?? error}`)
        }
        ledger.scan.loaded += 1
      }
      if (!disposed) {
        ledger.finishScan()
        syncAgent?.notify()
      }
    } catch (error) {
      if (disposed) return
      ledger.scan.failed += 1
      ledger.failScan(error)
      console.warn(`[dsh-zhilan-meter] Could not list sessions: ${error?.message ?? error}`)
      retryTimer = setTimeout(() => {
        retryTimer = null
        if (!disposed) void initialize()
      }, 5000)
    }
  }

  ctx.effect(() => {
    const off = ctx.on('session/event', (session, event) => {
      if (event?.type !== 'assistant/message') return
      const sessionId = session?.header?.id ?? session?.id
      if (ledger.addEvent(sessionId, event, session?.inheritedEventCount ?? 0)) syncAgent?.notify()
    })
    void initialize()
    if (syncAgent) {
      void syncAgent.start().catch(error => {
        console.warn(`[dsh-zhilan-meter] Sync did not start: ${error?.name ?? 'error'}`)
      })
    }
    return () => {
      disposed = true
      syncAgent?.stop()
      if (retryTimer !== null) {
        clearTimeout(retryTimer)
        retryTimer = null
      }
      if (typeof off === 'function') off()
    }
  })

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: SNAPSHOT_PATH,
    // Default web-server policy: a live, authenticated DSH peer is required.
    resource: async () => {
      try {
        const modelName = currentModelName(ctx, ledger.provider)
        return json(null, 200, ledger.report(Date.now(), { modelName }))
      } catch (error) {
        console.warn(`[dsh-zhilan-meter] Could not build usage report: ${error?.message ?? error}`)
        return json(null, 500, { error: 'usage_report_failed' })
      }
    },
  }))

  // 知澜估算只保留 B 机连接：A 机的供应商、Key、管理员密码、网关与中转已
  // 拆到独立软件 api-share-ops；这里只读连接 Key 并写入远端模型供应商行。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['configEditor', 'credentials'], (child) => {
      void applyRemoteShare(child).catch(error => {
        console.warn(`[dsh-zhilan-meter] B 机连接未启用：${error?.message ?? error}`)
      })
    })
  }
}
