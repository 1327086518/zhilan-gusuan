/*
 * Browser half of dsh-zhilan-meter. This is a plain DSH client module: React
 * comes from the browser module table, and all chrome inherits the host theme.
 */
window.__ModuleLoader__.load({
  id: 'dsh-zhilan-meter',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useId, useRef, useState } = React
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
          const width = Math.min(468, Math.max(280, window.innerWidth - 24))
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
      }, [open])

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
          className: 'zlm-panel',
          role: 'dialog',
          'aria-label': t('details'),
          style: { left: `${position.left}px`, bottom: `${position.bottom}px`, width: `${position.width}px` },
        },
        h('div', { className: 'zlm-panel-head' },
          h('div', { className: 'zlm-panel-brand' },
            h('span', { className: 'zlm-mark zlm-mark-lg', 'aria-hidden': true }, brandIcon(19)),
            h('div', null,
              h('div', { className: 'zlm-kicker' }, t('eyebrow')),
              h('div', { className: 'zlm-panel-title' }, t('title')))),
          h('span', { className: 'zlm-chip' }, t('estimateBadge'))),
        renderDetails())) : null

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
      },
    }
  },
})
