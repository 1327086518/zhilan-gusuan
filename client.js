/*
 * Browser half of dsh-zhilan-meter. This is a plain DSH client module: React
 * comes from the browser module table, and all chrome inherits the host theme.
 */
window.__ModuleLoader__.load({
  id: 'dsh-zhilan-meter',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useId, useRef, useState } = React
    const NS = 'zhilanMeter'
    const SNAPSHOT_URL = '/api/zhilan-meter/snapshot'
    const REFRESH_MS = 1500

    const ZH = {
      brand: '知澜估算',
      loading: '正在读取本机用量…',
      loadError: '用量读取失败',
      retryLater: '稍后会自动重试，请确认 DSH 仍在运行。',
      details: '知澜用量估算明细',
      eyebrow: '知澜 · 本机用量',
      title: '知澜用量估算',
      estimateBadge: '按目录原价估算',
      today: '今日',
      month: '本月',
      todaySpend: '今日花费',
      monthSpend: '本月花费',
      catalogShort: '目录用量',
      callsUnit: '次调用',
      couponTitle: '学生抵扣金',
      modelNameFallback: '用量估算',
      couponRemaining: '估算余额',
      couponUsedRecorded: '学生券已抵扣估算',
      cashEstimate: '预计自付',
      grossList: '目录原价（总花费）',
      freeAllowance: '免费额度',
      activityDiscount: '活动优惠',
      couponNote: '主数字“花费”是未扣优惠的目录原价，等于免费额度、活动优惠、学生券已抵扣与预计自付之和；仅按本机记录估算，不代表官方账单或卡券余额。',
      thirdPartyNote: '另有 M 元来自不适用该券的第三方直供模型，已计入预计自付。',
      couponExhausted: '本机记录的可抵扣消耗已超过券面额，超额部分已计入预计自付。',
      models: '模型明细',
      modelsCaption: '本月实际调用',
      colModel: '模型',
      unpriced: '未定价',
      unpricedNote: '有 N 次调用使用未定价模型，未计入金额、抵扣金或现金支出。',
      stale: '暂时无法刷新，显示的是上次结果。',
      partialScan: '部分历史会话读取失败，金额可能偏低。',
      sourceNote: '目录价快照',
      updated: '更新于',
      scopeNote: '仅统计本机 DSH 模型用量（含子代理）；不含其他软件、设备或其他账号。',
      noModels: '本月还没有知澜调用记录。',
      inputShort: '入',
      outputShort: '出',
      cacheReadShort: '缓存',
      cacheWriteShort: '缓存写',
      openAria: '打开知澜用量估算明细',
      unpricedShort: '有 N 次未定价调用未计入金额',
      couponProgress: '学生抵扣金使用进度',
    }

    const EN = {
      brand: 'Zhilan estimate',
      loading: 'Reading local usage…',
      loadError: 'Usage unavailable',
      retryLater: 'Retrying automatically. Check that DSH is still running.',
      details: 'Zhilan usage estimate details',
      eyebrow: 'Zhilan · local usage',
      title: 'Zhilan usage estimate',
      estimateBadge: 'List-price estimate',
      today: 'Today',
      month: 'This month',
      todaySpend: 'Spent today',
      monthSpend: 'Spent this month',
      catalogShort: 'Catalog usage',
      callsUnit: 'calls',
      couponTitle: 'Student credit',
      modelNameFallback: 'Usage estimate',
      couponRemaining: 'Estimated left',
      couponUsedRecorded: 'Estimated student voucher applied',
      cashEstimate: 'Estimated self-pay',
      grossList: 'List price (total spend)',
      freeAllowance: 'Free allowance',
      activityDiscount: 'Activity discount',
      couponNote: 'The main “spend” is list-price usage before discounts: free allowance + activity discount + student voucher applied + estimated self-pay. Estimated from local records only; not an official invoice or coupon balance.',
      thirdPartyNote: 'M CNY comes from vendor-direct models outside this credit’s scope and is included in estimated self-pay.',
      couponExhausted: 'Recorded eligible usage exceeds the credit. The excess is included in estimated self-pay.',
      models: 'Models',
      modelsCaption: 'Used this month',
      colModel: 'Model',
      unpriced: 'No price',
      unpricedNote: 'N calls used unpriced models and are excluded from amounts, credit and cash estimates.',
      stale: 'Refresh failed temporarily; showing the last result.',
      partialScan: 'Some historical sessions could not be read, so totals may be low.',
      sourceNote: 'Price snapshot',
      updated: 'Updated',
      scopeNote: 'Local DSH model usage only, including subagents. Other apps, devices and accounts are excluded.',
      noModels: 'No Zhilan calls recorded this month yet.',
      inputShort: 'in',
      outputShort: 'out',
      cacheReadShort: 'cache',
      cacheWriteShort: 'cache write',
      openAria: 'Open Zhilan usage estimate details',
      unpricedShort: 'N unpriced calls are excluded from amounts',
      couponProgress: 'Student credit used',
    }

    const CSS = `
.zlm-root{display:inline-flex;max-width:100%;font-family:inherit;vertical-align:middle}
.zlm-trigger{display:inline-flex;align-items:center;gap:8px;min-width:0;padding:4px 10px 4px 6px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:20px;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer;transition:border-color .15s ease,background-color .15s ease,color .15s ease}
.zlm-trigger:hover,.zlm-trigger[aria-expanded="true"]{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
.zlm-trigger:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.zlm-mark{display:inline-flex;align-items:center;justify-content:center;flex:none;width:20px;height:20px;border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent);color:var(--dsw-alias-brand-primary)}
.zlm-mark svg{display:block}
.zlm-mark-lg{width:32px;height:32px;border-radius:10px}
.zlm-brand{font-weight:600;color:var(--dsw-alias-label-primary);letter-spacing:.01em}
.zlm-trigger-sep{width:1px;height:12px;background:var(--dsw-alias-border-l2);flex:none}
.zlm-metric{display:inline-flex;align-items:baseline;gap:4px}
.zlm-metric-label{color:var(--dsw-alias-label-secondary)}
.zlm-metric-value{font-weight:600;color:var(--dsw-alias-label-primary)}
.zlm-chevron{flex:none;color:var(--dsw-alias-label-secondary);transition:transform .16s ease}
.zlm-trigger[aria-expanded="true"] .zlm-chevron{transform:rotate(180deg)}
.zlm-dot-warn{display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 48%,transparent);border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 22%,transparent);color:var(--dsw-alias-label-primary);font-size:10px;font-weight:700;line-height:1}
.zlm-error-text{color:var(--dsw-alias-label-primary)}
.zlm-spinner{width:12px;height:12px;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-brand-primary);border-radius:50%;animation:zlm-spin .9s linear infinite}
.zlm-loading-label{color:var(--dsw-alias-label-secondary)}
@keyframes zlm-spin{to{transform:rotate(360deg)}}
.zlm-panel{position:fixed;z-index:1100;box-sizing:border-box;max-height:min(72dvh,620px);overflow:auto;overscroll-behavior:contain;padding:18px;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-elevation-prominent,none);font:inherit;font-size:13px;line-height:20px;text-align:left;font-variant-numeric:tabular-nums}
.zlm-panel *{box-sizing:border-box}
.zlm-panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px}
.zlm-panel-brand{display:flex;align-items:center;gap:10px;min-width:0}
.zlm-kicker{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);letter-spacing:.02em}
.zlm-panel-title{margin-top:1px;font-size:17px;line-height:24px;font-weight:650;letter-spacing:-.015em}
.zlm-chip{flex:none;margin-top:2px;padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-brand-primary);font-size:11px;line-height:18px;font-weight:500}
.zlm-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:10px}
.zlm-stat{padding:11px 12px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 96%,var(--dsw-alias-brand-primary) 4%);min-width:0}
.zlm-stat-label{font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.zlm-stat-value{margin-top:2px;font-size:24px;line-height:32px;font-weight:650;letter-spacing:-.025em;color:var(--dsw-alias-label-primary);white-space:nowrap}
.zlm-stat-sub{margin-top:3px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.zlm-coupon{padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 96%,var(--dsw-alias-brand-primary) 4%)}
.zlm-coupon-head,.zlm-coupon-foot,.zlm-models-head,.zlm-foot-row{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.zlm-coupon-head{flex-wrap:wrap;row-gap:2px}
.zlm-coupon-name{min-width:0;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.zlm-coupon-value{flex:none;font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap}
.zlm-track{height:6px;margin:9px 0 8px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);overflow:hidden}
.zlm-fill{height:100%;min-width:0;border-radius:inherit;background:var(--dsw-alias-brand-primary);transition:width .25s ease}
.zlm-fill[data-exhausted="true"]{background:var(--dsw-alias-state-warn-primary)}
.zlm-equation{display:flex;flex-wrap:wrap;gap:3px 10px;margin:0 0 9px;padding:7px 8px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 72%,transparent);font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.zlm-equation span{white-space:nowrap}
.zlm-equation b{font-weight:600;color:var(--dsw-alias-label-primary)}
.zlm-equation .zlm-equation-total{flex-basis:100%;margin-bottom:1px}
.zlm-coupon-foot{font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.zlm-coupon-foot strong{color:var(--dsw-alias-label-primary);font-weight:600}
.zlm-note{margin:7px 0 0;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:17px}
.zlm-note-warn{color:var(--dsw-alias-label-primary);font-weight:500}
.zlm-models-head{margin:16px 2px 6px}
.zlm-models-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}
.zlm-models-caption{font-size:11px;color:var(--dsw-alias-label-secondary)}
.zlm-table{display:flex;flex-direction:column}
.zlm-tr{display:grid;grid-template-columns:minmax(0,1fr) 82px 82px;column-gap:8px;align-items:center}
.zlm-thead{padding:0 8px 5px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.zlm-th-num,.zlm-td-num{text-align:right;white-space:nowrap}
.zlm-row{padding:8px;border-radius:10px}
.zlm-row:nth-child(even){background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 76%,transparent)}
.zlm-model-cell{min-width:0}
.zlm-model-name{display:flex;align-items:center;gap:6px;min-width:0;font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary)}
.zlm-model-id{min-width:0;overflow-wrap:anywhere}
.zlm-model-dot{width:6px;height:6px;flex:none;border-radius:50%;background:var(--dsw-alias-brand-primary)}
.zlm-model-dot[data-unpriced="true"]{background:var(--dsw-alias-state-warn-primary)}
.zlm-pill-unpriced{flex:none;padding:0 5px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 42%,transparent);border-radius:4px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 18%,transparent);color:var(--dsw-alias-label-primary);font-size:10px;line-height:15px;font-weight:600}
.zlm-model-meta{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:16px;overflow-wrap:anywhere}
.zlm-td-num{font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary)}
.zlm-td-num[data-unpriced="true"]{color:var(--dsw-alias-label-secondary);font-weight:500}
.zlm-empty{padding:14px 8px;border:1px dashed var(--dsw-alias-border-l1);border-radius:10px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12px}
.zlm-banner{margin-bottom:9px;padding:7px 9px;border-left:2px solid var(--dsw-alias-state-warn-primary);border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 13%,transparent);color:var(--dsw-alias-label-primary);font-size:11px;line-height:17px}
.zlm-banner[data-kind="error"]{border-left-color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.zlm-foot{margin-top:12px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1)}
.zlm-foot-row{color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:16px}
.zlm-fine{margin:5px 0 0;color:var(--dsw-alias-label-secondary);font-size:10.5px;line-height:16px}
.zlm-panel-state{display:flex;flex-direction:column;align-items:flex-start;gap:7px;padding:6px 2px}
.zlm-state-title{font-weight:600}
.zlm-state-detail{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
@media (max-width:640px){
  .zlm-trigger{gap:6px;padding-right:8px}
  .zlm-brand{display:none}
  .zlm-trigger-sep{display:none}
  .zlm-panel{padding:14px}
  .zlm-tr{grid-template-columns:minmax(0,1fr) 72px 72px}
  .zlm-chip{display:none}
}
@media (prefers-reduced-motion:reduce){
  .zlm-spinner{animation-duration:2.4s}
  .zlm-trigger,.zlm-chevron,.zlm-fill{transition:none}
}
`

    function formatAmount(amount, unpricedCalls = 0) {
      if (!Number.isFinite(amount)) return '—'
      if (amount > 0 && amount < 0.005) return unpricedCalls > 0 ? '≥¥0.00' : '<¥0.01'
      const digits = amount.toLocaleString('zh-CN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
      return `${unpricedCalls > 0 ? '≥' : ''}¥${digits}`
    }

    function formatFace(value) {
      if (!Number.isFinite(value)) return '—'
      return `¥${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`
    }

    /**
     * Round each displayed split component to cents while keeping the visible
     * equation exact. Independent rounding can otherwise show components that
     * add up to one cent more or less than the total. The largest component
     * absorbs that display-only residue; ledger values remain untouched.
     */
    function displaySpendParts(bucket) {
      const keys = ['freeAllowance', 'promotionDiscount', 'voucherDiscount', 'estimatedPayable']
      const cents = {}
      let allocated = 0
      let largestKey = keys[0]
      let largestValue = -Infinity
      for (const key of keys) {
        const value = Number.isFinite(bucket[key]) ? bucket[key] : 0
        const rounded = Math.round(value * 100)
        cents[key] = rounded
        allocated += rounded
        if (value > largestValue) {
          largestValue = value
          largestKey = key
        }
      }
      const totalCents = Math.round(bucket.grossAmount * 100)
      cents[largestKey] += totalCents - allocated
      return {
        total: formatAmount(totalCents / 100),
        freeAllowance: formatAmount(cents.freeAllowance / 100),
        promotionDiscount: formatAmount(cents.promotionDiscount / 100),
        voucherDiscount: formatAmount(cents.voucherDiscount / 100),
        estimatedPayable: formatAmount(cents.estimatedPayable / 100),
      }
    }

    function formatTokens(value) {
      if (!Number.isFinite(value) || value <= 0) return '0'
      if (value < 1000) return String(value)
      if (value < 1_000_000) return `${(value / 1000).toFixed(value < 100_000 ? 1 : 0)}K`
      if (value < 1_000_000_000) return `${(value / 1_000_000).toFixed(2)}M`
      return `${(value / 1_000_000_000).toFixed(2)}B`
    }

    function formatTime(ms) {
      const date = new Date(ms)
      if (!Number.isFinite(date.getTime())) return '—'
      return new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(date)
    }

    function brandIcon(size) {
      return h('svg', {
        viewBox: '0 0 20 20',
        width: size,
        height: size,
        fill: 'none',
        'aria-hidden': true,
      },
      h('path', { d: 'M4.2 15.4V11', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
      h('path', { d: 'M10 15.4V7.6', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
      h('path', { d: 'M15.8 15.4V4.6', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
      h('circle', { cx: 15.8, cy: 3.3, r: 1.1, fill: 'currentColor' }))
    }

    function chevronIcon() {
      return h('svg', {
        className: 'zlm-chevron',
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        'aria-hidden': true,
      }, h('path', { d: 'M4.2 6.2 8 10l3.8-3.8', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function tokenSummary(model, t) {
      const bucket = model.month
      const parts = [`${bucket.calls} ${t('callsUnit')}`]
      if (bucket.tokens.input > 0) parts.push(`${t('inputShort')} ${formatTokens(bucket.tokens.input)}`)
      if (bucket.tokens.output > 0) parts.push(`${t('outputShort')} ${formatTokens(bucket.tokens.output)}`)
      if (bucket.tokens.cacheRead > 0) parts.push(`${t('cacheReadShort')} ${formatTokens(bucket.tokens.cacheRead)}`)
      if (bucket.tokens.cacheWrite > 0) parts.push(`${t('cacheWriteShort')} ${formatTokens(bucket.tokens.cacheWrite)}`)
      return parts.join(' · ')
    }

    function modelAmount(bucket, t) {
      if (bucket.pricedCalls === 0 && bucket.unpricedCalls > 0) return { text: t('unpriced'), unpriced: true }
      return { text: formatAmount(bucket.grossAmount, bucket.unpricedCalls), unpriced: false }
    }

    function Meter(props) {
      const t = props.t
      const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : React.Fragment
      const [data, setData] = useState(null)
      const [requestError, setRequestError] = useState(null)
      const [open, setOpen] = useState(false)
      const [view, setView] = useState('usage')
      const [position, setPosition] = useState(null)
      const triggerRef = useRef(null)
      const panelRef = useRef(null)
      const panelId = useId()

      useEffect(() => {
        let active = true
        let timer = null
        let controller = null
        const poll = async () => {
          controller = new AbortController()
          try {
            const response = await fetch(SNAPSHOT_URL, {
              method: 'GET',
              cache: 'no-store',
              credentials: 'same-origin',
              headers: { accept: 'application/json' },
              signal: controller.signal,
            })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const payload = await response.json()
            if (payload?.schemaVersion !== 1) throw new Error('Unsupported usage response')
            if (!active) return
            setData(payload)
            setRequestError(null)
          } catch (error) {
            if (!active || error?.name === 'AbortError') return
            setRequestError(error instanceof Error ? error.message : 'Network error')
          } finally {
            if (active) timer = setTimeout(poll, REFRESH_MS)
          }
        }
        void poll()
        return () => {
          active = false
          if (timer !== null) clearTimeout(timer)
          controller?.abort()
        }
      }, [])

      useEffect(() => {
        if (!open) {
          setPosition(null)
          return undefined
        }
        const update = () => {
          const rect = triggerRef.current?.getBoundingClientRect()
          if (!rect) return
          const width = view === 'api'
            ? Math.min(900, Math.max(300, window.innerWidth - 24))
            : Math.min(468, Math.max(280, window.innerWidth - 24))
          const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
          const bottom = Math.max(12, window.innerHeight - rect.top + 10)
          setPosition({ left: Math.round(left), bottom: Math.round(bottom), width: Math.round(width) })
        }
        update()
        window.addEventListener('resize', update)
        window.addEventListener('scroll', update, true)
        return () => {
          window.removeEventListener('resize', update)
          window.removeEventListener('scroll', update, true)
        }
      }, [open, view])

      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = event => {
          const target = event.target
          if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return
          setOpen(false)
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          setOpen(false)
          triggerRef.current?.focus()
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      // Keep transport state and backend replay state separate: an in-flight
      // request is not a failure, and a backend "loading" report must never
      // masquerade as a complete ¥0.00 result.
      const backendStatus = data?.status ?? (requestError ? 'fetch-error' : 'pending')
      const loading = backendStatus === 'pending' || backendStatus === 'loading'
      const failed = backendStatus === 'fetch-error' || backendStatus === 'error'
      const ready = backendStatus === 'ready'
      const warnings = []
      if (ready) {
        if (requestError) warnings.push(t('stale'))
        if (data.diagnostics.sessionsFailed > 0) warnings.push(t('partialScan'))
        if (data.lifetime.unpricedCalls > 0) {
          warnings.push(t('unpricedShort').replace('N', String(data.lifetime.unpricedCalls)))
        }
      }
      const warningText = warnings.join(' ')
      const todayText = ready ? formatAmount(data.today.amount, data.today.unpricedCalls) : '—'
      const monthText = ready ? formatAmount(data.month.amount, data.month.unpricedCalls) : '—'
      // The approved C definition labels total list-price consumption as
      // "spend". It is independent of discounts and is never capped by the
      // student voucher: free allowance + activity discount + voucher +
      // estimated self-pay always adds up to grossAmount.
      const todaySpendText = ready ? formatAmount(data.today.grossAmount, data.today.unpricedCalls) : '—'
      const monthSpendText = ready ? formatAmount(data.month.grossAmount, data.month.unpricedCalls) : '—'
      const ariaLabel = loading
        ? t('loading')
        : failed ? `${t('loadError')}. ${t('openAria')}`
          : `${t('title')}. ${t('todaySpend')} ${todaySpendText}. ${t('monthSpend')} ${monthSpendText}.${warnings.length > 0 ? ` ${warningText}` : ''} ${t('openAria')}`

      let triggerContent
      if (loading) {
        triggerContent = [
          h('span', { className: 'zlm-spinner', key: 'spinner', 'aria-hidden': true }),
          h('span', { className: 'zlm-loading-label', key: 'label' }, t('loading')),
        ]
      } else if (failed) {
        triggerContent = [
          h('span', { className: 'zlm-mark', key: 'mark' }, brandIcon(14)),
          h('span', { className: 'zlm-error-text', key: 'label' }, t('loadError')),
          chevronIcon(),
        ]
      } else {
        triggerContent = [
          h('span', { className: 'zlm-mark', key: 'mark', 'aria-hidden': true }, brandIcon(14)),
          h('span', { className: 'zlm-brand', key: 'brand' }, t('brand')),
          h('span', { className: 'zlm-trigger-sep', key: 'sep', 'aria-hidden': true }),
          h('span', { className: 'zlm-metric', key: 'today' },
            h('span', { className: 'zlm-metric-label' }, t('today')),
            h('strong', { className: 'zlm-metric-value' }, todaySpendText)),
          h('span', { className: 'zlm-metric', key: 'month' },
            h('span', { className: 'zlm-metric-label' }, t('month')),
            h('strong', { className: 'zlm-metric-value' }, monthSpendText)),
          warnings.length > 0 ? h('span', { className: 'zlm-dot-warn', key: 'warn', 'aria-hidden': true }, '!') : null,
          chevronIcon(),
        ]
      }

      function renderState(title, detail, kind) {
        return h('div', { className: 'zlm-panel-state' },
          h('div', { className: `zlm-state-title ${kind === 'error' ? 'zlm-error-text' : ''}` }, title),
          detail ? h('p', { className: 'zlm-state-detail' }, detail) : null)
      }

      function renderDetails() {
        if (!data) {
          return requestError
            ? renderState(t('loadError'), t('retryLater'), 'error')
            : renderState(t('loading'), null, 'loading')
        }
        if (data.status === 'loading') {
          return renderState(t('loading'), null, 'loading')
        }
        if (data.status === 'error') {
          return renderState(t('loadError'), t('retryLater'), 'error')
        }
        const coupon = data.coupon
        const displayModels = data.models.filter(model => model.month.calls > 0 || model.today.calls > 0)
        const usedPercent = coupon.faceValue > 0
          ? Math.max(0, Math.min(100, (coupon.covered / coupon.faceValue) * 100))
          : 0
        const exhausted = coupon.eligibleUsed > coupon.faceValue
        const unpricedCount = data.lifetime.unpricedCalls
        const spendParts = displaySpendParts(data.lifetime)
        // This is the current DSH user's own provider label, resolved from
        // their configuration on each request. Never a baked-in name.
        const modelHeading = typeof data.configuredModelName === 'string' && data.configuredModelName.length > 0
          ? data.configuredModelName
          : t('modelNameFallback')

        const summaries = h('div', { className: 'zlm-summary' },
          h('div', { className: 'zlm-stat' },
            h('div', { className: 'zlm-stat-label' }, t('todaySpend')),
            h('div', { className: 'zlm-stat-value' }, todaySpendText),
            h('div', { className: 'zlm-stat-sub' }, `${data.today.key.slice(5)} · ${t('catalogShort')} ${todayText}`)),
          h('div', { className: 'zlm-stat' },
            h('div', { className: 'zlm-stat-label' }, t('monthSpend')),
            h('div', { className: 'zlm-stat-value' }, monthSpendText),
            h('div', { className: 'zlm-stat-sub' }, `${data.month.key} · ${t('catalogShort')} ${monthText}`)))

        const couponBlock = !coupon.enabled ? null : h('section', { className: 'zlm-coupon', 'aria-label': `${modelHeading} · ${t('couponTitle')}` },
          h('div', { className: 'zlm-coupon-head' },
            h('span', { className: 'zlm-coupon-name' }, modelHeading),
            h('span', { className: 'zlm-coupon-value' }, `${t('couponRemaining')} ${formatAmount(coupon.estimatedRemaining)} / ${formatFace(coupon.faceValue)}`)),
          h('div', {
            className: 'zlm-track',
            role: 'progressbar',
            'aria-label': t('couponProgress'),
            'aria-valuemin': 0,
            'aria-valuemax': coupon.faceValue,
            'aria-valuenow': Number(Math.min(coupon.covered, coupon.faceValue).toFixed(2)),
            'aria-valuetext': `${t('couponUsedRecorded')} ${formatAmount(coupon.covered)}，${t('couponRemaining')} ${formatAmount(coupon.estimatedRemaining)} / ${formatFace(coupon.faceValue)}`,
          }, h('div', { className: 'zlm-fill', 'data-exhausted': String(exhausted), style: { width: `${usedPercent}%` } })),
          h('div', { className: 'zlm-equation' },
            h('span', { className: 'zlm-equation-total' }, `${t('grossList')} `, h('b', null, spendParts.total)),
            h('span', null, `= ${t('freeAllowance')} `, h('b', null, spendParts.freeAllowance)),
            h('span', null, `+ ${t('activityDiscount')} `, h('b', null, spendParts.promotionDiscount)),
            h('span', null, `+ ${t('couponUsedRecorded')} `, h('b', null, spendParts.voucherDiscount)),
            h('span', null, `+ ${t('cashEstimate')} `, h('b', null, spendParts.estimatedPayable))),
          h('p', { className: 'zlm-note' }, t('couponNote')),
          coupon.hasThirdPartyUsage
            ? h('p', { className: 'zlm-note zlm-note-warn' }, t('thirdPartyNote').replace('M', formatAmount(coupon.ineligibleUsed)))
            : null,
          exhausted ? h('p', { className: 'zlm-note zlm-note-warn' }, t('couponExhausted')) : null)

        const rows = displayModels.map(model => {
          const today = modelAmount(model.today, t)
          const month = modelAmount(model.month, t)
          return h('div', { className: 'zlm-tr zlm-row', role: 'row', key: model.model },
            h('div', { className: 'zlm-model-cell', role: 'cell' },
              h('div', { className: 'zlm-model-name' },
                h('span', { className: 'zlm-model-dot', 'data-unpriced': String(!model.priced), 'aria-hidden': true }),
                h('span', { className: 'zlm-model-id', title: model.displayName !== model.model ? model.displayName : undefined }, model.model),
                !model.priced ? h('span', { className: 'zlm-pill-unpriced' }, t('unpriced')) : null),
              h('div', { className: 'zlm-model-meta' }, tokenSummary(model, t))),
            h('div', { className: 'zlm-td-num', role: 'cell', 'data-unpriced': String(today.unpriced) }, today.text),
            h('div', { className: 'zlm-td-num', role: 'cell', 'data-unpriced': String(month.unpriced) }, month.text))
        })
        const table = displayModels.length === 0
          ? h('div', { className: 'zlm-empty' }, t('noModels'))
          : h('div', { className: 'zlm-table', role: 'table', 'aria-label': t('models') },
            h('div', { className: 'zlm-tr zlm-thead', role: 'row' },
              h('span', { role: 'columnheader' }, t('colModel')),
              h('span', { className: 'zlm-th-num', role: 'columnheader' }, t('today')),
              h('span', { className: 'zlm-th-num', role: 'columnheader' }, t('month'))),
            rows)

        return [
          requestError ? h('div', { className: 'zlm-banner', 'data-kind': 'error', key: 'stale', role: 'status' }, t('stale')) : null,
          data.diagnostics.sessionsFailed > 0
            ? h('div', { className: 'zlm-banner', key: 'scan', role: 'status' }, t('partialScan'))
            : null,
          summaries,
          couponBlock,
          h('div', { className: 'zlm-models-head', key: 'models-head' },
            h('span', { className: 'zlm-models-title' }, t('models')),
            h('span', { className: 'zlm-models-caption' }, t('modelsCaption'))),
          h('div', { key: 'table' }, table),
          h('div', { className: 'zlm-foot', key: 'foot' },
            unpricedCount > 0
              ? h('p', { className: 'zlm-note zlm-note-warn', style: { marginTop: 0, marginBottom: '7px' } }, t('unpricedNote').replace('N', String(unpricedCount)))
              : null,
            h('div', { className: 'zlm-foot-row' },
              h('span', null, `${t('sourceNote')} ${data.priceAsOf}`),
              h('span', null, `${t('updated')} ${formatTime(data.generatedAt)}`)),
            h('p', { className: 'zlm-fine' }, t('scopeNote'))),
        ]
      }

      const panel = open && position ? h(Portal, null,
        h('div', {
          ref: panelRef,
          id: panelId,
          className: 'zlm-panel' + (view === 'api' ? ' is-api' : ''),
          role: 'dialog',
          'aria-label': view === 'api' ? asT('title') : t('details'),
          style: { left: `${position.left}px`, bottom: `${position.bottom}px`, width: `${position.width}px` },
        },
        h('div', { className: 'zlm-panel-head' },
          h('div', { className: 'zlm-panel-brand' },
            h('span', { className: 'zlm-mark zlm-mark-lg', 'aria-hidden': true }, view === 'api' ? h(ShareIcon, { size: 18 }) : brandIcon(19)),
            h('div', null,
              h('div', { className: 'zlm-kicker' }, view === 'api' ? asT('kicker') : t('eyebrow')),
              h('div', { className: 'zlm-panel-title' }, view === 'api' ? asT('title') : t('title')))),
          view === 'usage' ? h('span', { className: 'zlm-chip' }, t('estimateBadge')) : null),
        h('div', { className: 'zlm-panel-tabs', role: 'tablist', 'aria-label': asT('title') },
          h('button', {
            type: 'button', role: 'tab', 'aria-selected': view === 'usage',
            className: 'zlm-panel-tab' + (view === 'usage' ? ' is-active' : ''),
            onClick: () => setView('usage'),
          }, asT('tabUsage')),
          h('button', {
            type: 'button', role: 'tab', 'aria-selected': view === 'api',
            className: 'zlm-panel-tab' + (view === 'api' ? ' is-active' : ''),
            onClick: () => setView('api'),
          }, asT('title'))),
        view === 'usage'
          ? renderDetails()
          : h('div', { className: 'zlm-api-scroll' },
              h(ApiShareView),
              h('div', { className: 'zlm-api-footer' }, asT('footerNote'))))) : null

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', { className: 'zlm-root' },
          h('button', {
            ref: triggerRef,
            type: 'button',
            className: 'zlm-trigger',
            'aria-label': ariaLabel,
            'aria-haspopup': 'dialog',
            'aria-expanded': String(open),
            'aria-controls': open ? panelId : undefined,
            title: warnings.length > 0 ? warningText : undefined,
            onClick: () => setOpen(value => !value),
          }, triggerContent)),
        panel)
    }


    // ===== API 共享（由 dsh-api-share 合并进来） =====
    const AS_NS = 'apiShare'

    const AS_DICT = {
      zh: {
        button: 'API 共享',
        openTitle: '打开 API 共享：A 机配置第三方模型并签发连接 Key，B 机粘贴连接 Key 即可接入',
        title: 'API 共享',
        subtitle: 'A 机配好，B 机填一个 Key 就连上',
        kicker: '知澜 · A/B 机共享',
        tabUsage: '用量估算',
        tabHost: 'A 机 · 提供 API',
        tabRemote: 'B 机 · 连接 A',
        close: '关闭',
        refresh: '刷新',
        loading: '正在读取…',
        loadFailed: '读取失败：{msg}',
        retry: '重试',
        serverSection: '中转服务',
        serverDesc: 'A 机保持 DSH 打开，B 机就能通过这里调用已配置的模型。',
        serverEnabled: '启用中转服务',
        port: '监听端口',
        lan: '允许局域网 / Tailscale 访问（监听 0.0.0.0）',
        lanHint: '关闭后仅本机 127.0.0.1 可访问。',
        publicOrigin: '对外地址（可选）',
        publicOriginHint: 'B 机连接 Key 里写入的地址。留空自动选本机第一个可用 IPv4；跨公网请填 HTTPS 反向代理地址。',
        detected: '本机可用地址：',
        saveServer: '保存并应用',
        saving: '保存中…',
        serverSaved: '服务设置已保存',
        serverRunning: '运行中',
        serverStopped: '未启动',
        serverError: '启动失败',
        serverStarting: '启动中…',
        keyOriginNote: '连接 Key 内写入的 A 机地址：{url}',
        loopbackWarn: '当前对外地址是回环地址，B 机无法访问；请填写 A 机的局域网或 Tailscale 地址。',
        providersSection: '第三方模型供应商',
        providersDesc: '只支持 OpenAI 兼容接口（Base URL 通常以 /v1 结尾）。上游 Key 只保存在 A 机，不会下发给 B。',
        addProvider: '添加供应商',
        noProviders: '还没有供应商。添加一个第三方模型接口，B 机就能用了。',
        edit: '编辑',
        delete: '删除',
        confirmDeleteProvider: '删除供应商“{name}”？B 机将无法再调用它的模型。',
        providerId: '供应商标识',
        providerIdHint: '小写字母、数字、-、_，例如 bailian、deepseek。会作为模型前缀，如 bailian/qwen4-max。',
        providerName: '显示名称',
        baseURL: '上游 Base URL',
        baseURLHint: '例如 https://dashscope.aliyuncs.com/compatible-mode/v1',
        apiKey: '上游 API Key',
        apiKeyKeep: '已保存（尾号 {tail}），留空保持不变',
        apiKeyPlaceholder: 'sk-…（只保存在 A 机）',
        modelsLabel: '模型 ID（每行一个，或用逗号分隔）',
        modelsPlaceholder: 'qwen4-max\ndeepseek-v4\nglm-5',
        vision: '这些模型支持图片输入',
        reasoning: '这些模型支持思考强度（low / medium / high）',
        fetchModels: '从上游拉取模型',
        fetching: '拉取中…',
        fetchOk: '拉取到 {count} 个模型，已填入模型列表',
        saveProvider: '保存供应商',
        cancel: '取消',
        providerSaved: '供应商“{name}”已保存',
        providerFormNew: '添加供应商',
        providerFormEdit: '编辑供应商 · {id}',
        modelsCount: '{count} 个模型',
        keySaved: 'Key ••••{tail}',
        keyMissing: '未保存 Key',
        visionBadge: '图片',
        reasoningBadge: '思考强度',
        clientsSection: '访问 Key（发给 B 机）',
        clientsDesc: '每台 B 机生成一把连接 Key；它包含 A 机地址和访问凭据，只需粘贴到 B 机插件里。',
        clientName: '设备名称',
        clientNamePlaceholder: '例如 办公室笔记本',
        createClient: '生成连接 Key',
        creating: '生成中…',
        noClients: '还没有访问 Key。先在上面填好供应商，再生成连接 Key 发给 B 机。',
        issuedFor: '给“{name}”的连接 Key',
        keyOnceHint: '请现在复制发给 B 机。完整连接 Key 只显示这一次，关闭面板后无法再次查看；丢了就点“重置 Key”。',
        copy: '复制',
        copied: '已复制',
        copyFailed: '复制失败，请手动选中复制',
        resetKey: '重置 Key',
        revoke: '吊销',
        restore: '恢复',
        revoked: '已吊销',
        active: '有效',
        createdAt: '创建于 {time}',
        lastUsed: '最近使用：{time}',
        neverUsed: '尚未使用',
        confirmResetKey: '重置“{name}”的连接 Key？旧 Key 会立刻失效，B 机需要换用新 Key。',
        confirmDeleteClient: '删除“{name}”的访问 Key？',
        remoteSection: '连接 A 机',
        remoteDesc: '不需要填写地址，也不需要改 DSH 配置。把 A 机生成的连接 Key 粘贴到下面，插件会自动识别地址、拉取模型并添加“API 共享”路由。',
        remoteConnected: '已连接到 A 机',
        remoteDisconnected: '尚未连接',
        remoteAddress: 'A 机地址',
        remoteModels: '可用模型',
        remoteModelCount: '{count} 个模型',
        connectionKey: '连接 Key',
        connectionKeyPlaceholder: 'dsapi1_…（从 A 机插件复制）',
        connect: '连接',
        connecting: '连接中…',
        connectedOk: '连接成功：已接入 {count} 个模型，路由名 apishare',
        refreshModels: '刷新模型',
        refreshing: '刷新中…',
        refreshedOk: '模型已更新：{count} 个',
        disconnect: '断开连接',
        confirmDisconnect: '断开与 A 机的连接？将移除“API 共享”模型路由并清除本机保存的连接 Key。',
        setDefault: '设为默认',
        settingDefault: '设置中…',
        defaultOk: '已把“{model}”设为默认模型；新建对话会使用它',
        defaultHint: '连接后，在下方把常用模型设为默认，或直接在聊天输入框的模型选择器里选“API 共享”。',
        lastConnection: '上次连接地址：{url}',
        footerNote: 'A 机需要保持 DSH 打开。仅支持 OpenAI 兼容的第三方模型接口。连接 Key 含访问凭据，请只发给你信任的 B 机。',
        step1: '1. 在 A 机插件里配置第三方供应商并启用中转服务。',
        step2: '2. 在 A 机生成连接 Key，复制发给 B 机。',
        step3: '3. 在 B 机这里粘贴连接 Key，点“连接”。',
      },
      en: {
        button: 'API Share',
        openTitle: 'Open API Share: configure providers and issue a connection key on computer A; paste it on B to connect',
        title: 'API Share',
        subtitle: 'Set up once on A, connect on B with one key',
        kicker: 'Zhilan · API sharing',
        tabUsage: 'Usage estimate',
        tabHost: 'Computer A · Provide API',
        tabRemote: 'Computer B · Connect to A',
        close: 'Close',
        refresh: 'Refresh',
        loading: 'Loading…',
        loadFailed: 'Could not load: {msg}',
        retry: 'Retry',
        serverSection: 'Relay service',
        serverDesc: 'Keep DSH open on computer A so computer B can call the configured models through it.',
        serverEnabled: 'Enable relay service',
        port: 'Listen port',
        lan: 'Allow LAN / Tailscale access (listen on 0.0.0.0)',
        lanHint: 'When off, only 127.0.0.1 on this computer can connect.',
        publicOrigin: 'Advertised address (optional)',
        publicOriginHint: 'The address written into connection keys. Leave blank to use this computer’s first IPv4 address; for the public internet, enter an HTTPS reverse-proxy address.',
        detected: 'This computer’s addresses:',
        saveServer: 'Save and apply',
        saving: 'Saving…',
        serverSaved: 'Service settings saved',
        serverRunning: 'Running',
        serverStopped: 'Stopped',
        serverError: 'Failed to start',
        serverStarting: 'Starting…',
        keyOriginNote: 'Address written into connection keys: {url}',
        loopbackWarn: 'The advertised address is a loopback address, so computer B cannot reach it. Enter computer A’s LAN or Tailscale address.',
        providersSection: 'Third-party model providers',
        providersDesc: 'OpenAI-compatible endpoints only (the base URL usually ends in /v1). Upstream keys stay on computer A and are never sent to B.',
        addProvider: 'Add provider',
        noProviders: 'No providers yet. Add a third-party model endpoint and computer B can use it.',
        edit: 'Edit',
        delete: 'Delete',
        confirmDeleteProvider: 'Delete provider “{name}”? Computer B will no longer be able to call its models.',
        providerId: 'Provider id',
        providerIdHint: 'Lowercase letters, digits, - and _, e.g. bailian or deepseek. It prefixes model ids like bailian/qwen4-max.',
        providerName: 'Display name',
        baseURL: 'Upstream base URL',
        baseURLHint: 'For example https://dashscope.aliyuncs.com/compatible-mode/v1',
        apiKey: 'Upstream API key',
        apiKeyKeep: 'Saved (ends with {tail}); leave blank to keep it',
        apiKeyPlaceholder: 'sk-… (stored only on computer A)',
        modelsLabel: 'Model ids (one per line or comma-separated)',
        modelsPlaceholder: 'qwen4-max\ndeepseek-v4\nglm-5',
        vision: 'These models accept image input',
        reasoning: 'These models support reasoning effort (low / medium / high)',
        fetchModels: 'Fetch models from upstream',
        fetching: 'Fetching…',
        fetchOk: 'Fetched {count} models and filled the list',
        saveProvider: 'Save provider',
        cancel: 'Cancel',
        providerSaved: 'Provider “{name}” saved',
        providerFormNew: 'Add provider',
        providerFormEdit: 'Edit provider · {id}',
        modelsCount: '{count} models',
        keySaved: 'Key ••••{tail}',
        keyMissing: 'No key saved',
        visionBadge: 'Images',
        reasoningBadge: 'Reasoning',
        clientsSection: 'Access keys (send to computer B)',
        clientsDesc: 'Generate one connection key per B computer. It bundles A’s address and access credential; paste it into the plugin on B.',
        clientName: 'Device name',
        clientNamePlaceholder: 'e.g. Office laptop',
        createClient: 'Generate connection key',
        creating: 'Generating…',
        noClients: 'No access keys yet. Configure a provider above, then generate a connection key for computer B.',
        issuedFor: 'Connection key for “{name}”',
        keyOnceHint: 'Copy it to computer B now. The full connection key is shown only this once and cannot be recovered after closing the panel; use “Reset key” if it is lost.',
        copy: 'Copy',
        copied: 'Copied',
        copyFailed: 'Copy failed; select and copy manually',
        resetKey: 'Reset key',
        revoke: 'Revoke',
        restore: 'Restore',
        revoked: 'Revoked',
        active: 'Active',
        createdAt: 'Created {time}',
        lastUsed: 'Last used: {time}',
        neverUsed: 'Never used',
        confirmResetKey: 'Reset the connection key for “{name}”? The old key stops working immediately and computer B needs the new one.',
        confirmDeleteClient: 'Delete the access key for “{name}”?',
        remoteSection: 'Connect to computer A',
        remoteDesc: 'No address or DSH config editing needed. Paste the connection key generated on A; the plugin discovers the address, fetches models and adds the “API Share” route automatically.',
        remoteConnected: 'Connected to computer A',
        remoteDisconnected: 'Not connected',
        remoteAddress: 'Computer A address',
        remoteModels: 'Available models',
        remoteModelCount: '{count} models',
        connectionKey: 'Connection key',
        connectionKeyPlaceholder: 'dsapi1_… (copy from the plugin on computer A)',
        connect: 'Connect',
        connecting: 'Connecting…',
        connectedOk: 'Connected: {count} models added under route apishare',
        refreshModels: 'Refresh models',
        refreshing: 'Refreshing…',
        refreshedOk: 'Models updated: {count}',
        disconnect: 'Disconnect',
        confirmDisconnect: 'Disconnect from computer A? This removes the “API Share” model route and clears the saved connection key.',
        setDefault: 'Set default',
        settingDefault: 'Setting…',
        defaultOk: '“{model}” is now the default model; new conversations will use it',
        defaultHint: 'After connecting, set a model as default below, or pick “API Share” directly in the chat model selector.',
        lastConnection: 'Last connected address: {url}',
        footerNote: 'DSH must stay open on computer A. Only OpenAI-compatible third-party model endpoints are supported. A connection key contains an access credential; share it only with computers you trust.',
        step1: '1. On computer A, configure third-party providers and enable the relay service.',
        step2: '2. On computer A, generate a connection key and copy it to computer B.',
        step3: '3. On computer B, paste the connection key here and click “Connect”.',
      },
    }



    function activeLang() {
      try {
        const snapshot = localeApi && typeof localeApi.getLocale === 'function' ? localeApi.getLocale() : null
        const id = String((snapshot && (snapshot.active || snapshot.id)) || 'zh')
        return id.toLowerCase().startsWith('zh') ? 'zh' : 'en'
      } catch {
        return 'zh'
      }
    }

    function asT(key, vars) {
      const dict = AS_DICT[activeLang()] || AS_DICT.zh
      let text = dict[key] !== undefined ? dict[key] : (AS_DICT.zh[key] !== undefined ? AS_DICT.zh[key] : key)
      if (vars) {
        for (const name of Object.keys(vars)) text = text.split('{' + name + '}').join(String(vars[name]))
      }
      return text
    }

    function useLocaleTick() {
      const [, setTick] = useState(0)
      useEffect(() => {
        if (!localeApi || typeof localeApi.subscribe !== 'function') return undefined
        return localeApi.subscribe(() => setTick(value => value + 1))
      }, [])
    }

    function errorText(error) {
      return error && error.message ? String(error.message) : String(error)
    }

    function fmtTime(value) {
      if (!value) return '—'
      try {
        return new Date(value).toLocaleString(activeLang() === 'zh' ? 'zh-CN' : 'en-US', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      } catch {
        return String(value)
      }
    }

    // ----- shared UI store (button and overlay live in different slots) -----
    const asUi = { tab: 'host', listeners: new Set() }
    function setAsUi(patch) {
      Object.assign(asUi, patch)
      for (const listener of [...asUi.listeners]) listener()
    }
    function useAsUi() {
      const [, force] = useState(0)
      useEffect(() => {
        const listener = () => force(value => value + 1)
        asUi.listeners.add(listener)
        return () => asUi.listeners.delete(listener)
      }, [])
      return asUi
    }

    // ----- HTTP helpers -----
    async function requestJson(url, options) {
      let res
      try {
        res = await fetch(url, { credentials: 'same-origin', ...options })
      } catch (error) {
        throw new Error('无法连接本机 DSH 服务：' + errorText(error))
      }
      let data = null
      try { data = await res.json() } catch { /* non-JSON */ }
      if (!res.ok || !data || data.ok === false) {
        throw new Error((data && data.error) || ('HTTP ' + res.status))
      }
      return data
    }
    function asGetState() {
      return requestJson('/api-share/state', { method: 'GET', headers: { accept: 'application/json' } })
    }
    function asAct(action, payload) {
      return requestJson('/api-share/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ action, ...(payload || {}) }),
      })
    }
    async function copyText(text) {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch { /* fall through */ }
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        area.remove()
        return ok
      } catch {
        return false
      }
    }

    // ----- small presentational helpers -----
    function ShareIcon({ size = 18 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true', style: { display: 'block', flex: 'none' } },
        h('rect', { x: 3.2, y: 3.2, width: 17.6, height: 17.6, rx: 5, stroke: 'currentColor', strokeWidth: 1.7, opacity: 0.9 }),
        h('circle', { cx: 9, cy: 9.2, r: 2.2, stroke: 'currentColor', strokeWidth: 1.7 }),
        h('path', { d: 'M10.7 10.8 15.6 15.7M13.4 13.5l1.5-1.5M15 15.1l1.5-1.5', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }),
        h('circle', { cx: 17.2, cy: 6.8, r: 1.15, fill: 'currentColor', opacity: 0.85 }),
      )
    }

    function Btn({ variant, children, ...props }) {
      return h('button', { type: 'button', className: 'dsh-apis-btn' + (variant ? ' is-' + variant : ''), ...props }, children)
    }

    function Tag({ tone, children }) {
      return h('span', { className: 'dsh-apis-tag' + (tone ? ' is-' + tone : '') }, children)
    }

    function Notice({ kind, children }) {
      return h('div', { className: 'dsh-apis-notice' + (kind === 'ok' ? ' is-ok' : ' is-error'), role: kind === 'ok' ? 'status' : 'alert' }, children)
    }

    function Spinner() {
      return h('span', { className: 'dsh-apis-spinner', 'aria-hidden': 'true' })
    }

    // ----- data hook -----
    function useShareData(open) {
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(false)
      const [error, setError] = useState('')
      const alive = useRef(true)
      useEffect(() => () => { alive.current = false }, [])
      const refresh = useCallback(async () => {
        try {
          const next = await asGetState()
          if (!alive.current) return
          setData(next)
          setError('')
        } catch (failure) {
          if (alive.current) setError(errorText(failure))
        } finally {
          if (alive.current) setLoading(false)
        }
      }, [])
      useEffect(() => {
        if (!open) return undefined
        alive.current = true
        setLoading(true)
        refresh()
        const timer = setInterval(() => { refresh() }, 3000)
        return () => clearInterval(timer)
      }, [open, refresh])
      return { data, setData, loading, error, setError, refresh }
    }

    // ----- A side: server form -----
    function ServerSection({ data, setData, refresh }) {
      const [form, setForm] = useState(null)
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      useEffect(() => {
        if (!form && data && data.server) {
          setForm({ enabled: data.server.enabled, port: String(data.server.port), publicOrigin: data.server.publicOrigin || '', lan: data.server.lan !== false })
        }
      }, [data, form])

      const server = data.server
      const status = server.status || {}
      const running = status.running === true
      const statusTone = running ? 'is-ok' : server.enabled ? (status.error ? 'is-error' : 'is-warn') : ''
      const statusText = running ? asT('serverRunning') : server.enabled ? (status.error ? asT('serverError') : asT('serverStarting')) : asT('serverStopped')

      async function save() {
        if (!form || busy) return
        setBusy(true)
        setNotice(null)
        try {
          const res = await asAct('saveServer', {
            enabled: form.enabled === true,
            port: Number(form.port),
            publicOrigin: form.publicOrigin,
            lan: form.lan !== false,
          })
          if (res.state) setData(res.state)
          else refresh()
          if (res.state && res.state.server) {
            setForm({ enabled: res.state.server.enabled, port: String(res.state.server.port), publicOrigin: res.state.server.publicOrigin || '', lan: res.state.server.lan !== false })
          }
          setNotice({ kind: 'ok', text: asT('serverSaved') })
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy(false)
        }
      }

      return h('section', { className: 'dsh-apis-section' },
        h('div', { className: 'dsh-apis-section-head' },
          h('h3', { className: 'dsh-apis-section-title' }, asT('serverSection')),
          h('span', { className: 'dsh-apis-pill ' + statusTone },
            h('span', { className: 'dsh-apis-pill-dot' }),
            statusText,
          ),
        ),
        h('p', { className: 'dsh-apis-desc' }, asT('serverDesc')),
        running ? h('div', { className: 'dsh-apis-statusline' },
          h('span', { className: 'dsh-apis-label' }, asT('keyOriginNote', { url: server.effectiveOrigin + '/v1' })),
        ) : null,
        status.error ? h(Notice, { kind: 'error' }, status.error) : null,
        !form ? h('div', { className: 'dsh-apis-row' }, h(Spinner), h('span', { className: 'dsh-apis-hint' }, asT('loading'))) : h(React.Fragment, null,
          h('div', { className: 'dsh-apis-form' },
            h('label', { className: 'dsh-apis-check' },
              h('input', { type: 'checkbox', checked: form.enabled, onChange: (event) => setForm({ ...form, enabled: event.target.checked }) }),
              h('span', {}, asT('serverEnabled')),
            ),
            h('div', { className: 'dsh-apis-grid2' },
              h('label', { className: 'dsh-apis-field' },
                h('span', { className: 'dsh-apis-label' }, asT('port')),
                h('input', {
                  className: 'dsh-apis-input', type: 'number', min: 1, max: 65535, value: form.port,
                  onChange: (event) => setForm({ ...form, port: event.target.value }),
                }),
              ),
              h('label', { className: 'dsh-apis-field' },
                h('span', { className: 'dsh-apis-label' }, asT('publicOrigin')),
                h('input', {
                  className: 'dsh-apis-input', type: 'text', value: form.publicOrigin,
                  placeholder: (server.addresses && server.addresses[0] && server.addresses[0].origin) || ('http://127.0.0.1:' + form.port),
                  onChange: (event) => setForm({ ...form, publicOrigin: event.target.value }),
                }),
              ),
            ),
            h('p', { className: 'dsh-apis-hint' }, asT('publicOriginHint')),
            h('label', { className: 'dsh-apis-check' },
              h('input', { type: 'checkbox', checked: form.lan, onChange: (event) => setForm({ ...form, lan: event.target.checked }) }),
              h('span', {}, asT('lan')),
            ),
            h('p', { className: 'dsh-apis-hint' }, asT('lanHint')),
            server.addresses && server.addresses.length ? h('div', { className: 'dsh-apis-chips' },
              h('span', { className: 'dsh-apis-chips-label' }, asT('detected')),
              ...server.addresses.map(item => h('button', {
                key: item.address, type: 'button', className: 'dsh-apis-addr-chip', title: item.name,
                onClick: () => setForm({ ...form, publicOrigin: item.origin }),
              }, item.address)),
            ) : null,
            server.loopbackOnly ? h('div', { className: 'dsh-apis-warn' }, asT('loopbackWarn')) : null,
            h('div', { className: 'dsh-apis-row' },
              h(Btn, { variant: 'primary', disabled: busy, onClick: save }, busy ? asT('saving') : asT('saveServer')),
            ),
          ),
        ),
        notice ? h(Notice, { kind: notice.kind }, notice.text) : null,
      )
    }

    // ----- A side: providers -----
    const EMPTY_PROVIDER = { editingId: null, id: '', name: '', baseURL: '', apiKey: '', models: '', vision: false, reasoning: false }

    function ProvidersSection({ data, setData, refresh }) {
      const [form, setForm] = useState(null)
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)
      const providers = data.providers || []

      const apply = (res) => { if (res && res.state) setData(res.state); else refresh() }
      const update = (patch) => setForm(current => current ? { ...current, ...patch } : current)

      function openNew() { setNotice(null); setForm({ ...EMPTY_PROVIDER }) }
      function openEdit(item) {
        setNotice(null)
        setForm({ editingId: item.id, id: item.id, name: item.name, baseURL: item.baseURL, apiKey: '', models: item.models.join('\n'), vision: item.vision === true, reasoning: item.reasoning === true })
      }

      async function fetchModels() {
        if (!form || busy) return
        setBusy('fetch')
        setNotice(null)
        try {
          const res = await asAct('fetchModels', { providerId: form.editingId || form.id || undefined, baseURL: form.baseURL, apiKey: form.apiKey })
          const models = Array.isArray(res.models) ? res.models : []
          update({ models: models.join('\n') })
          setNotice({ kind: 'ok', text: asT('fetchOk', { count: models.length }) })
          apply(res)
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      async function save() {
        if (!form || busy) return
        setBusy('save')
        setNotice(null)
        try {
          const res = await asAct('saveProvider', {
            providerId: form.editingId || form.id,
            name: form.name,
            baseURL: form.baseURL,
            apiKey: form.apiKey,
            models: form.models,
            vision: form.vision === true,
            reasoning: form.reasoning === true,
          })
          apply(res)
          setNotice({ kind: 'ok', text: asT('providerSaved', { name: form.name.trim() || form.id.trim() }) })
          setForm(null)
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      async function remove(item) {
        if (busy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(asT('confirmDeleteProvider', { name: item.name }))) return
        setBusy('delete:' + item.id)
        setNotice(null)
        try {
          const res = await asAct('deleteProvider', { providerId: item.id })
          apply(res)
          if (form && form.editingId === item.id) setForm(null)
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      return h('section', { className: 'dsh-apis-section' },
        h('div', { className: 'dsh-apis-section-head' },
          h('h3', { className: 'dsh-apis-section-title' }, asT('providersSection'), ' ', h('span', { className: 'dsh-apis-count' }, String(providers.length))),
          h(Btn, { variant: 'primary', onClick: openNew, disabled: !!busy || (form && !form.editingId) }, asT('addProvider')),
        ),
        h('p', { className: 'dsh-apis-desc' }, asT('providersDesc')),
        notice ? h(Notice, { kind: notice.kind }, notice.text) : null,
        providers.length === 0 ? h('div', { className: 'dsh-apis-empty' }, asT('noProviders')) : h('div', { className: 'dsh-apis-list' },
          ...providers.map(item => h('div', { className: 'dsh-apis-item', key: item.id },
            h('div', { className: 'dsh-apis-item-main' },
              h('div', { className: 'dsh-apis-item-title' },
                h('span', {}, item.name),
                h(Tag, { tone: 'brand' }, item.id),
              ),
              h('div', { className: 'dsh-apis-item-sub' }, item.baseURL),
              h('div', { className: 'dsh-apis-item-meta' },
                h('span', {}, asT('modelsCount', { count: item.models.length })),
                h('span', {}, item.hasKey ? asT('keySaved', { tail: item.keyTail }) : asT('keyMissing')),
                item.vision ? h(Tag, {}, asT('visionBadge')) : null,
                item.reasoning ? h(Tag, {}, asT('reasoningBadge')) : null,
              ),
            ),
            h('div', { className: 'dsh-apis-item-actions' },
              h(Btn, { onClick: () => openEdit(item), disabled: !!busy }, asT('edit')),
              h(Btn, { variant: 'danger', onClick: () => remove(item), disabled: !!busy }, asT('delete')),
            ),
          )),
        ),
        form ? h('div', { className: 'dsh-apis-form dsh-apis-form-card' },
          h('div', { className: 'dsh-apis-form-title' }, form.editingId ? asT('providerFormEdit', { id: form.editingId }) : asT('providerFormNew')),
          h('div', { className: 'dsh-apis-grid2' },
            h('label', { className: 'dsh-apis-field' },
              h('span', { className: 'dsh-apis-label' }, asT('providerId')),
              h('input', {
                className: 'dsh-apis-input', type: 'text', value: form.id, disabled: !!form.editingId,
                placeholder: 'bailian', spellCheck: false, autoCapitalize: 'none',
                onChange: (event) => update({ id: event.target.value }),
              }),
              h('span', { className: 'dsh-apis-hint' }, asT('providerIdHint')),
            ),
            h('label', { className: 'dsh-apis-field' },
              h('span', { className: 'dsh-apis-label' }, asT('providerName')),
              h('input', {
                className: 'dsh-apis-input', type: 'text', value: form.name, placeholder: '阿里云百炼',
                onChange: (event) => update({ name: event.target.value }),
              }),
            ),
          ),
          h('label', { className: 'dsh-apis-field' },
            h('span', { className: 'dsh-apis-label' }, asT('baseURL')),
            h('input', {
              className: 'dsh-apis-input', type: 'url', value: form.baseURL, spellCheck: false,
              placeholder: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
              onChange: (event) => update({ baseURL: event.target.value }),
            }),
            h('span', { className: 'dsh-apis-hint' }, asT('baseURLHint')),
          ),
          h('label', { className: 'dsh-apis-field' },
            h('span', { className: 'dsh-apis-label' }, asT('apiKey')),
            h('input', {
              className: 'dsh-apis-input', type: 'password', value: form.apiKey, autoComplete: 'new-password', spellCheck: false,
              placeholder: form.editingId ? asT('apiKeyKeep', { tail: (providers.find(item => item.id === form.editingId) || {}).keyTail || '••••' }) : asT('apiKeyPlaceholder'),
              onChange: (event) => update({ apiKey: event.target.value }),
            }),
          ),
          h('label', { className: 'dsh-apis-field' },
            h('span', { className: 'dsh-apis-label' }, asT('modelsLabel')),
            h('textarea', {
              className: 'dsh-apis-textarea', rows: 4, value: form.models, spellCheck: false,
              placeholder: asT('modelsPlaceholder'),
              onChange: (event) => update({ models: event.target.value }),
            }),
          ),
          h('div', { className: 'dsh-apis-checks' },
            h('label', { className: 'dsh-apis-check' },
              h('input', { type: 'checkbox', checked: form.vision, onChange: (event) => update({ vision: event.target.checked }) }),
              h('span', {}, asT('vision')),
            ),
            h('label', { className: 'dsh-apis-check' },
              h('input', { type: 'checkbox', checked: form.reasoning, onChange: (event) => update({ reasoning: event.target.checked }) }),
              h('span', {}, asT('reasoning')),
            ),
          ),
          h('div', { className: 'dsh-apis-row' },
            h(Btn, { onClick: fetchModels, disabled: !!busy || !form.baseURL.trim() }, busy === 'fetch' ? h(React.Fragment, null, h(Spinner), asT('fetching')) : asT('fetchModels')),
            h(Btn, { variant: 'primary', onClick: save, disabled: !!busy }, busy === 'save' ? asT('saving') : asT('saveProvider')),
            h(Btn, { onClick: () => { setForm(null); setNotice(null) }, disabled: !!busy }, asT('cancel')),
          ),
        ) : null,
      )
    }

    // ----- A side: clients -----
    function ClientsSection({ data, setData, refresh }) {
      const [name, setName] = useState('')
      const [busy, setBusy] = useState('')
      const [issued, setIssued] = useState(null)
      const [notice, setNotice] = useState(null)
      const clients = data.clients || []
      const apply = (res) => { if (res && res.state) setData(res.state); else refresh() }

      async function create() {
        if (busy) return
        setBusy('create')
        setNotice(null)
        try {
          const res = await asAct('createClient', { name: name.trim() })
          apply(res)
          setIssued({ name: (res.client && res.client.name) || name.trim() || '未命名设备', key: res.connectionKey })
          setName('')
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      async function rotate(client) {
        if (busy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(asT('confirmResetKey', { name: client.name }))) return
        setBusy('rotate:' + client.id)
        setNotice(null)
        try {
          const res = await asAct('rotateClient', { id: client.id })
          apply(res)
          setIssued({ name: client.name, key: res.connectionKey })
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      async function toggleRevoked(client) {
        if (busy) return
        setBusy('revoke:' + client.id)
        setNotice(null)
        try {
          const res = await asAct('setClientRevoked', { id: client.id, revoked: !client.revoked })
          apply(res)
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      async function remove(client) {
        if (busy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(asT('confirmDeleteClient', { name: client.name }))) return
        setBusy('delete:' + client.id)
        setNotice(null)
        try {
          const res = await asAct('deleteClient', { id: client.id })
          apply(res)
          if (issued && issued.name === client.name) setIssued(null)
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      async function copy() {
        if (!issued) return
        const ok = await copyText(issued.key)
        setNotice({ kind: ok ? 'ok' : 'error', text: ok ? asT('copied') : asT('copyFailed') })
      }

      return h('section', { className: 'dsh-apis-section' },
        h('div', { className: 'dsh-apis-section-head' },
          h('h3', { className: 'dsh-apis-section-title' }, asT('clientsSection'), ' ', h('span', { className: 'dsh-apis-count' }, String(clients.length))),
        ),
        h('p', { className: 'dsh-apis-desc' }, asT('clientsDesc')),
        h('div', { className: 'dsh-apis-row dsh-apis-inline-form' },
          h('input', {
            className: 'dsh-apis-input dsh-apis-grow', type: 'text', value: name,
            placeholder: asT('clientNamePlaceholder'), maxLength: 80,
            onChange: (event) => setName(event.target.value),
            onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); create() } },
          }),
          h(Btn, { variant: 'primary', onClick: create, disabled: !!busy }, busy === 'create' ? asT('creating') : asT('createClient')),
        ),
        issued ? h('div', { className: 'dsh-apis-secret' },
          h('div', { className: 'dsh-apis-secret-head' },
            h('span', { className: 'dsh-apis-secret-title' }, asT('issuedFor', { name: issued.name })),
            h(Btn, { onClick: copy }, asT('copy')),
          ),
          h('code', { className: 'dsh-apis-secret-key' }, issued.key),
          h('div', { className: 'dsh-apis-hint' }, asT('keyOnceHint')),
        ) : null,
        notice ? h(Notice, { kind: notice.kind }, notice.text) : null,
        clients.length === 0 ? h('div', { className: 'dsh-apis-empty' }, asT('noClients')) : h('div', { className: 'dsh-apis-list' },
          ...clients.map(client => h('div', { className: 'dsh-apis-item', key: client.id },
            h('div', { className: 'dsh-apis-item-main' },
              h('div', { className: 'dsh-apis-item-title' },
                h('span', {}, client.name),
                h(Tag, { tone: client.revoked ? 'danger' : 'ok' }, client.revoked ? asT('revoked') : asT('active')),
              ),
              h('div', { className: 'dsh-apis-item-sub dsh-apis-mono' }, client.keyPrefix + '…' + client.keyTail),
              h('div', { className: 'dsh-apis-item-meta' },
                h('span', {}, asT('createdAt', { time: fmtTime(client.createdAt) })),
                h('span', {}, client.lastUsedAt ? asT('lastUsed', { time: fmtTime(client.lastUsedAt) }) : asT('neverUsed')),
              ),
            ),
            h('div', { className: 'dsh-apis-item-actions' },
              h(Btn, { onClick: () => rotate(client), disabled: !!busy }, asT('resetKey')),
              h(Btn, { onClick: () => toggleRevoked(client), disabled: !!busy }, client.revoked ? asT('restore') : asT('revoke')),
              h(Btn, { variant: 'danger', onClick: () => remove(client), disabled: !!busy }, asT('delete')),
            ),
          )),
        ),
      )
    }

    function HostTab({ data, setData, refresh }) {
      return h(React.Fragment, null,
        h(ServerSection, { data, setData, refresh }),
        h(ProvidersSection, { data, setData, refresh }),
        h(ClientsSection, { data, setData, refresh }),
      )
    }

    // ----- B side -----
    function RemoteTab({ data, setData, refresh }) {
      const remote = data.remote || { connected: false }
      const [input, setInput] = useState('')
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)
      const apply = (res) => { if (res && res.state) setData(res.state); else refresh() }

      async function connect() {
        const raw = input.trim()
        if (!raw || busy) return
        setBusy('connect')
        setNotice(null)
        try {
          const res = await asAct('connectRemote', { connectionKey: raw })
          apply(res)
          setInput('')
          setNotice({ kind: 'ok', text: asT('connectedOk', { count: res.count || 0 }) })
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      async function refreshModels() {
        if (busy) return
        setBusy('refresh')
        setNotice(null)
        try {
          const res = await asAct('refreshRemote', {})
          apply(res)
          setNotice({ kind: 'ok', text: asT('refreshedOk', { count: res.count || 0 }) })
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      async function disconnect() {
        if (busy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(asT('confirmDisconnect'))) return
        setBusy('disconnect')
        setNotice(null)
        try {
          const res = await asAct('disconnectRemote', {})
          apply(res)
          setNotice(null)
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      async function setDefault(modelId, modelName) {
        if (busy) return
        setBusy('default:' + modelId)
        setNotice(null)
        try {
          const res = await asAct('setDefaultModel', { model: modelId })
          apply(res)
          setNotice({ kind: 'ok', text: asT('defaultOk', { model: modelName || modelId }) })
        } catch (failure) {
          setNotice({ kind: 'error', text: errorText(failure) })
        } finally {
          setBusy('')
        }
      }

      if (!remote.connected) {
        return h('section', { className: 'dsh-apis-section' },
          h('div', { className: 'dsh-apis-section-head' },
            h('h3', { className: 'dsh-apis-section-title' }, asT('remoteSection')),
            h('span', { className: 'dsh-apis-pill' }, h('span', { className: 'dsh-apis-pill-dot' }), asT('remoteDisconnected')),
          ),
          h('p', { className: 'dsh-apis-desc' }, asT('remoteDesc')),
          h('div', { className: 'dsh-apis-steps' },
            h('div', {}, asT('step1')),
            h('div', {}, asT('step2')),
            h('div', {}, asT('step3')),
          ),
          h('label', { className: 'dsh-apis-field' },
            h('span', { className: 'dsh-apis-label' }, asT('connectionKey')),
            h('textarea', {
              className: 'dsh-apis-textarea dsh-apis-keyarea', rows: 3, value: input, spellCheck: false, autoCapitalize: 'none',
              placeholder: asT('connectionKeyPlaceholder'),
              onChange: (event) => setInput(event.target.value),
            }),
          ),
          remote.lastUrl ? h('p', { className: 'dsh-apis-hint' }, asT('lastConnection', { url: remote.lastUrl })) : null,
          h('div', { className: 'dsh-apis-row' },
            h(Btn, { variant: 'primary', onClick: connect, disabled: !!busy || !input.trim() }, busy === 'connect' ? h(React.Fragment, null, h(Spinner), asT('connecting')) : asT('connect')),
          ),
          notice ? h(Notice, { kind: notice.kind }, notice.text) : null,
        )
      }

      const models = Array.isArray(remote.models) ? remote.models : []
      return h('section', { className: 'dsh-apis-section' },
        h('div', { className: 'dsh-apis-section-head' },
          h('h3', { className: 'dsh-apis-section-title' }, asT('remoteSection')),
          h('span', { className: 'dsh-apis-pill is-ok' }, h('span', { className: 'dsh-apis-pill-dot' }), asT('remoteConnected')),
        ),
        h('p', { className: 'dsh-apis-desc' }, asT('defaultHint')),
        h('div', { className: 'dsh-apis-remote-meta' },
          h('div', { className: 'dsh-apis-remote-meta-row' },
            h('span', { className: 'dsh-apis-label' }, asT('remoteAddress')),
            h('code', { className: 'dsh-apis-code' }, remote.url || '—'),
          ),
          h('div', { className: 'dsh-apis-remote-meta-row' },
            h('span', { className: 'dsh-apis-label' }, asT('remoteModels')),
            h('span', { className: 'dsh-apis-meta-strong' }, asT('remoteModelCount', { count: models.length })),
            h(Tag, { tone: 'brand' }, remote.route || 'apishare'),
          ),
        ),
        h('div', { className: 'dsh-apis-row' },
          h(Btn, { onClick: refreshModels, disabled: !!busy }, busy === 'refresh' ? h(React.Fragment, null, h(Spinner), asT('refreshing')) : asT('refreshModels')),
          h(Btn, { variant: 'danger', onClick: disconnect, disabled: !!busy }, asT('disconnect')),
        ),
        notice ? h(Notice, { kind: notice.kind }, notice.text) : null,
        models.length === 0 ? h('div', { className: 'dsh-apis-empty' }, asT('noModels', {})) : h('div', { className: 'dsh-apis-model-list' },
          ...models.map(model => h('div', { className: 'dsh-apis-model', key: model.id },
            h('div', { className: 'dsh-apis-model-main' },
              h('div', { className: 'dsh-apis-model-name' }, model.name || model.id),
              model.name && model.name !== model.id ? h('div', { className: 'dsh-apis-model-id' }, model.id) : null,
            ),
            h(Btn, { onClick: () => setDefault(model.id, model.name), disabled: !!busy }, busy === 'default:' + model.id ? asT('settingDefault') : asT('setDefault')),
          )),
        ),
      )
    }

    // ----- embedded API Share view (shown as a tab inside the single Zhilan panel) -----
    function ApiShareView() {
      useLocaleTick()
      const state = useAsUi()
      const { data, setData, loading, error, setError, refresh } = useShareData(true)
      const tab = state.tab === 'remote' ? 'remote' : 'host'

      return h(React.Fragment, null,
        h('div', { className: 'dsh-apis-tabs', role: 'tablist' },
          h('button', {
            type: 'button', role: 'tab', 'aria-selected': tab === 'host',
            className: 'dsh-apis-tab' + (tab === 'host' ? ' is-active' : ''),
            onClick: () => setAsUi({ tab: 'host' }),
          }, asT('tabHost')),
          h('button', {
            type: 'button', role: 'tab', 'aria-selected': tab === 'remote',
            className: 'dsh-apis-tab' + (tab === 'remote' ? ' is-active' : ''),
            onClick: () => setAsUi({ tab: 'remote' }),
          }, asT('tabRemote')),
        ),
        loading && !data ? h('div', { className: 'dsh-apis-center' }, h(Spinner), h('span', { className: 'dsh-apis-hint' }, asT('loading'))) : null,
        !data && error ? h('div', { className: 'dsh-apis-center' },
          h(Notice, { kind: 'error' }, asT('loadFailed', { msg: error })),
          h(Btn, { onClick: () => { setError(''); refresh() } }, asT('retry')),
        ) : null,
        data ? h(React.Fragment, null,
          error ? h(Notice, { kind: 'error' }, asT('loadFailed', { msg: error })) : null,
          ...(data.warnings && data.warnings.length ? [h('div', { key: 'warnings', className: 'dsh-apis-warn' }, data.warnings.join('；'))] : []),
          tab === 'host'
            ? h(HostTab, { data, setData, refresh })
            : h(RemoteTab, { data, setData, refresh }),
        ) : null,
      )
    }

    const AS_CSS = `
.dsh-apis-chip{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 10px;border:1px solid transparent;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);color:var(--dsw-alias-brand-primary);font-family:inherit;font-size:13px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer;transition:background-color .12s ease,border-color .12s ease,color .12s ease}
.dsh-apis-chip:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 12%,transparent)}
.dsh-apis-chip.is-active{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 15%,var(--dsw-alias-bg-layer-1));border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)}
.dsh-apis-chip:focus-visible,.dsh-apis-btn:focus-visible,.dsh-apis-close:focus-visible,.dsh-apis-tab:focus-visible,.dsh-apis-addr-chip:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
@container (max-width: 560px){.dsh-apis-chip-label{display:none}.dsh-apis-chip{padding:0 8px}}
.dsh-apis-overlay{position:fixed;inset:0;z-index:1100;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:color-mix(in srgb,var(--dsw-alias-bg-base) 46%,transparent);backdrop-filter:blur(3px);overflow:auto}
.dsh-apis-panel{display:flex;flex-direction:column;width:min(800px,100%);max-height:calc(100vh - 32px);box-sizing:border-box;background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:16px;box-shadow:0 24px 70px color-mix(in srgb,var(--dsw-alias-label-primary) 24%,transparent);overflow:hidden;animation:dsh-apis-in .16s ease-out}
@keyframes dsh-apis-in{from{opacity:0;transform:translateY(8px) scale(.99)}to{opacity:1;transform:none}}
.dsh-apis-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.dsh-apis-brand{display:flex;align-items:center;gap:10px;min-width:0}
.dsh-apis-brand-mark{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;flex:none;color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 24%,transparent)}
.dsh-apis-title{font-size:16px;line-height:22px;font-weight:650;letter-spacing:.01em}
.dsh-apis-subtitle{margin-top:1px;font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.dsh-apis-close{width:30px;height:30px;display:grid;place-items:center;padding:0;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;flex:none}
.dsh-apis-close:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-primary)}
.dsh-apis-tabs{display:flex;gap:4px;padding:7px 14px 0;border-bottom:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 60%,transparent);flex:none}
.dsh-apis-tab{position:relative;padding:8px 12px 9px;border:none;border-radius:8px 8px 0 0;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:13px;font-weight:550;line-height:19px;cursor:pointer;white-space:nowrap}
.dsh-apis-tab:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent)}
.dsh-apis-tab.is-active{color:var(--dsw-alias-brand-primary);font-weight:650}
.dsh-apis-tab.is-active::after{content:'';position:absolute;left:10px;right:10px;bottom:-1px;height:2px;border-radius:2px 2px 0 0;background:var(--dsw-alias-brand-primary)}
.dsh-apis-body{flex:1;min-height:160px;overflow-y:auto;padding:14px 16px 18px;display:flex;flex-direction:column;gap:14px}
.dsh-apis-section{display:flex;flex-direction:column;gap:9px;padding:13px 14px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);min-width:0}
.dsh-apis-section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.dsh-apis-section-title{margin:0;display:flex;align-items:center;gap:7px;font-size:14px;line-height:20px;font-weight:650;color:var(--dsw-alias-label-primary)}
.dsh-apis-count{display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:18px;padding:0 6px;box-sizing:border-box;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;font-weight:600}
.dsh-apis-desc{margin:0;font-size:12.5px;line-height:19px;color:var(--dsw-alias-label-secondary)}
.dsh-apis-hint{margin:0;font-size:11.5px;line-height:18px;color:var(--dsw-alias-label-secondary);opacity:.86}
.dsh-apis-pill{display:inline-flex;align-items:center;gap:5px;height:23px;padding:0 8px;border-radius:999px;font-size:11px;line-height:16px;font-weight:600;color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent);white-space:nowrap}
.dsh-apis-pill-dot{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.7;flex:none}
.dsh-apis-pill.is-ok{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 11%,transparent)}
.dsh-apis-pill.is-error{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}
.dsh-apis-pill.is-warn{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 11%,transparent)}
.dsh-apis-statusline{font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dsh-apis-form{display:flex;flex-direction:column;gap:10px;min-width:0}
.dsh-apis-form-card{padding:12px;border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 30%,var(--dsw-alias-border-l1));border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 55%,transparent)}
.dsh-apis-form-title{font-size:12.5px;line-height:18px;font-weight:650;color:var(--dsw-alias-label-primary)}
.dsh-apis-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
@media (max-width: 600px){.dsh-apis-grid2{grid-template-columns:1fr}.dsh-apis-panel{max-height:calc(100vh - 16px)}.dsh-apis-overlay{padding:8px}}
.dsh-apis-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.dsh-apis-label{display:block;font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary);letter-spacing:.01em}
.dsh-apis-input,.dsh-apis-textarea{width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:20px;outline:none;display:block}
.dsh-apis-input{height:34px}
.dsh-apis-textarea{min-height:74px;resize:vertical}
.dsh-apis-input::placeholder,.dsh-apis-textarea::placeholder{color:var(--dsw-alias-label-secondary);opacity:.62}
.dsh-apis-input:focus,.dsh-apis-textarea:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary) 18%,transparent)}
.dsh-apis-input:disabled{opacity:.65;cursor:not-allowed}
.dsh-apis-keyarea{min-height:76px;font-family:ui-monospace,SFMono-Regular,Consolas,'Liberation Mono',monospace;font-size:12px;line-height:18px;word-break:break-all}
.dsh-apis-checks{display:flex;flex-direction:column;gap:6px}
.dsh-apis-check{display:flex;align-items:flex-start;gap:7px;font-size:12.5px;line-height:18px;color:var(--dsw-alias-label-primary);cursor:pointer}
.dsh-apis-check input{margin:2px 0 0;accent-color:var(--dsw-alias-brand-primary);flex:none}
.dsh-apis-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:29px;padding:0 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12.5px;font-weight:550;line-height:18px;cursor:pointer;white-space:nowrap;flex:none}
.dsh-apis-btn:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent)}
.dsh-apis-btn:disabled{opacity:.5;cursor:default}
.dsh-apis-btn.is-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-layer-1);font-weight:650}
.dsh-apis-btn.is-primary:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-brand-primary) 86%,var(--dsw-alias-label-primary));border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 86%,var(--dsw-alias-label-primary))}
.dsh-apis-btn.is-danger{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 28%,var(--dsw-alias-border-l1))}
.dsh-apis-btn.is-danger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,transparent)}
.dsh-apis-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsh-apis-inline-form{flex-wrap:nowrap}
.dsh-apis-grow{flex:1;min-width:0}
.dsh-apis-list{display:flex;flex-direction:column;gap:7px}
.dsh-apis-item{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:9px 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 58%,transparent);min-width:0}
.dsh-apis-item-main{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}
.dsh-apis-item-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:13.5px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.dsh-apis-item-sub{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dsh-apis-item-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.dsh-apis-item-actions{display:flex;align-items:center;justify-content:flex-end;gap:4px;flex-wrap:wrap;flex:none}
.dsh-apis-tag{display:inline-flex;align-items:center;height:19px;padding:0 7px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;font-weight:600;white-space:nowrap}
.dsh-apis-tag.is-brand{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-brand-primary)}
.dsh-apis-tag.is-ok{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-state-success-primary)}
.dsh-apis-tag.is-danger{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 11%,transparent);color:var(--dsw-alias-state-error-primary)}
.dsh-apis-empty{padding:13px 12px;border:1px dashed var(--dsw-alias-border-l2);border-radius:11px;color:var(--dsw-alias-label-secondary);font-size:12.5px;line-height:19px;text-align:center}
.dsh-apis-notice{padding:8px 10px;border-radius:8px;border:1px solid transparent;font-size:12.5px;line-height:18px;overflow-wrap:anywhere}
.dsh-apis-notice.is-error{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent);color:var(--dsw-alias-state-error-primary)}
.dsh-apis-notice.is-ok{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 8%,transparent);color:var(--dsw-alias-state-success-primary)}
.dsh-apis-warn{padding:8px 10px;border-radius:8px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary) 34%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,transparent);color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px}
.dsh-apis-secret{padding:10px 11px 11px;border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 36%,var(--dsw-alias-border-l1));border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,transparent);display:flex;flex-direction:column;gap:6px}
.dsh-apis-secret-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.dsh-apis-secret-title{font-size:12.5px;line-height:18px;font-weight:650;color:var(--dsw-alias-label-primary)}
.dsh-apis-secret-key{display:block;max-height:110px;overflow:auto;padding:8px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:ui-monospace,SFMono-Regular,Consolas,'Liberation Mono',monospace;font-size:12px;line-height:18px;word-break:break-all;user-select:all}
.dsh-apis-chips{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.dsh-apis-chips-label{font-size:11.5px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.dsh-apis-addr-chip{height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:transparent;color:var(--dsw-alias-label-primary);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;line-height:16px;cursor:pointer}
.dsh-apis-addr-chip:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,transparent)}
.dsh-apis-steps{display:flex;flex-direction:column;gap:5px;padding:9px 11px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);font-size:12.5px;line-height:19px;color:var(--dsw-alias-label-secondary)}
.dsh-apis-remote-meta{display:flex;flex-direction:column;gap:6px;padding:9px 11px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 58%,transparent)}
.dsh-apis-remote-meta-row{display:flex;align-items:center;flex-wrap:wrap;gap:7px;font-size:12.5px;line-height:18px;min-width:0}
.dsh-apis-meta-strong{font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-apis-code{display:inline-block;max-width:100%;padding:1px 6px;border-radius:6px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.dsh-apis-model-list{display:flex;flex-direction:column;gap:6px;max-height:280px;overflow-y:auto;padding-right:2px}
.dsh-apis-model{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 58%,transparent);min-width:0}
.dsh-apis-model-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.dsh-apis-model-name{font-size:13px;line-height:19px;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.dsh-apis-model-id{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}
.dsh-apis-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.dsh-apis-center{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:28px 12px;text-align:center}
.dsh-apis-spinner{display:inline-block;width:14px;height:14px;box-sizing:border-box;border-radius:50%;border:2px solid color-mix(in srgb,var(--dsw-alias-label-primary) 15%,transparent);border-top-color:var(--dsw-alias-brand-primary);animation:dsh-apis-spin .8s linear infinite;flex:none}
@keyframes dsh-apis-spin{to{transform:rotate(360deg)}}
.dsh-apis-footer{flex:none;padding:9px 18px 10px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:17px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 55%,transparent)}
@media (prefers-reduced-motion: reduce){.dsh-apis-panel{animation:none}.dsh-apis-spinner{animation:none}}
.zlm-panel-tabs{display:flex;gap:4px;margin:0 0 12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.zlm-panel-tab{position:relative;padding:6px 10px 8px;border:none;border-radius:8px 8px 0 0;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:13px;line-height:19px;font-weight:550;cursor:pointer;white-space:nowrap}
.zlm-panel-tab:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 6%,transparent)}
.zlm-panel-tab.is-active{color:var(--dsw-alias-brand-primary);font-weight:650}
.zlm-panel-tab.is-active::after{content:'';position:absolute;left:8px;right:8px;bottom:-1px;height:2px;border-radius:2px 2px 0 0;background:var(--dsw-alias-brand-primary)}
.zlm-panel-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.zlm-panel.is-api{padding:0;overflow:hidden;max-height:min(88dvh,880px);display:flex;flex-direction:column}
.zlm-panel.is-api .zlm-panel-head{padding:16px 18px 0;margin-bottom:10px;flex:none}
.zlm-panel.is-api .zlm-panel-tabs{margin:0 18px;flex:none}
.zlm-api-scroll{flex:1;min-height:0;overflow-y:auto;padding:14px 18px 0;display:flex;flex-direction:column;gap:14px}
.zlm-api-scroll .dsh-apis-tabs{padding:0;margin:0;background:transparent;flex:none}
.zlm-api-footer{flex:none;margin:0 -18px;padding:9px 18px 10px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:17px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 55%,transparent)}
`

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }))
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'zhilan-meter',
          order: 2,
        }, props => h(Meter, { ...props, t })))

        // API 共享作为同一个知澜估算面板里的第二个页签，不再单独注册 dock 按钮。
        localeApi = ctx.locale || null
        ctx.effect(() => {
          try {
            if (localeApi && typeof localeApi.register === 'function') {
              const dispose = localeApi.register(AS_NS, { zh: AS_DICT.zh, en: AS_DICT.en })
              return typeof dispose === 'function' ? dispose : () => {}
            }
          } catch { /* labels are bundled in AS_DICT */ }
          return () => {}
        }, 'zhilan-api-share: dictionaries')
        ctx.effect(() => {
          const style = document.createElement('style')
          style.id = 'zhilan-api-share-style'
          style.textContent = AS_CSS
          document.head.appendChild(style)
          return () => {
            if (style.parentNode) style.parentNode.removeChild(style)
          }
        }, 'zhilan-api-share: styles')
      },
    }
  },
})
