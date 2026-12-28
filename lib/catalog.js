/**
 * Built-in public list prices used by the local estimator.
 *
 * All rates are CNY per one million tokens. These are public pay-as-you-go
 * list prices, not an invoice. Free trial allowances, promotions, savings
 * plans and account-specific discounts are intentionally not guessed.
 */

export const PRICE_AS_OF = '2026-12-28'
export const DEFAULT_PROVIDER = 'aliyun'

const SOURCES = {
  deepseekFlash: 'https://help.aliyun.com/zh/model-studio/deepseek-v4-1-flash',
  deepseekPro: 'https://help.aliyun.com/zh/model-studio/deepseek-v4-pro',
  glm54: 'https://help.aliyun.com/zh/model-studio/glm-5-4',
  glm53: 'https://help.aliyun.com/zh/model-studio/glm-5-3',
  kimi: 'https://help.aliyun.com/zh/model-studio/kimi-k3-1-pro',
  minimax: 'https://help.aliyun.com/zh/model-studio/minimax-m4',
  qwen4: 'https://help.aliyun.com/zh/model-studio/qwen4-max',
  cacheQwen4: 'https://help.aliyun.com/zh/model-studio/explicit-cache-qwen4',
  coupon: 'https://help.aliyun.com/zh/model-studio/introduction-to-yungongkaiwu',
}

const flashPeak = { input: 2, output: 8, cacheRead: 0.04, cacheWrite: 2 }
const flashOffPeak = { input: 1, output: 4, cacheRead: 0.02, cacheWrite: 1 }

function tariff(value) {
  return Object.freeze({
    ...value,
    rates: value.rates ? Object.freeze(value.rates) : undefined,
    peak: value.peak ? Object.freeze(value.peak) : undefined,
    offPeak: value.offPeak ? Object.freeze(value.offPeak) : undefined,
  })
}

const flash = tariff({
  displayName: 'DeepSeek V4.1 Flash',
  peakSchedule: true,
  peak: flashPeak,
  offPeak: flashOffPeak,
  // The original pricing page states the snapshots and unversioned alias share prices.
  couponEligible: true,
  // Calibrated against the itemized official bill for this model:
  //   raw list price 10.65227832
  //   - new-user allowance (1M tokens)            1.00000000
  //   = catalog usage total                        9.65227832
  //   - activity discount (1.1% of catalog total)  0.10617506
  //   = amount before student voucher              9.54610326
  // Both adjustments are configurable/overridable per installation.
  freeAllowanceCny: 1,
  activityDiscountRate: 0.011,
  source: SOURCES.deepseekFlash,
  note: '工作日 09:00–12:00、14:00–18:00（北京时间）为忙时，其余时段及法定节假日为闲时。',
})

/** @type {Record<string, ReturnType<typeof tariff>>} */
export const BUILTIN_TARIFFS = Object.freeze({
  'deepseek-v4.1-flash-1214': flash,
  'deepseek-v4.1-flash-1017': flash,
  'deepseek-v4.1-flash': flash,

  'deepseek-v4-pro': tariff({
    displayName: 'DeepSeek V4 Pro',
    rates: { input: 12, output: 24, cacheRead: 1, cacheWrite: 12 },
    couponEligible: true,
    source: SOURCES.deepseekPro,
  }),

  'glm-5.4': tariff({
    displayName: 'GLM-5.4',
    rates: { input: 8, output: 28, cacheRead: 2, cacheWrite: 8 },
    couponEligible: true,
    source: SOURCES.glm54,
  }),

  'glm-5.3': tariff({
    displayName: 'GLM-5.3',
    rates: { input: 8, output: 28, cacheRead: 2, cacheWrite: 8 },
    couponEligible: true,
    source: SOURCES.glm53,
  }),

  'kimi-k3.1-pro': tariff({
    displayName: 'Kimi K3.1 Pro',
    rates: { input: 13, output: 68, cacheRead: 1.3, cacheWrite: 13 },
    couponEligible: true,
    source: SOURCES.kimi,
    note: '缓存写入按 5 分钟显式缓存的目录价估算；1 小时缓存创建价未单独计入。',
  }),

  'MiniMax/MiniMax-M4': tariff({
    displayName: 'MiniMax M4',
    rates: { input: 5, output: 20, cacheRead: 0.3, cacheWrite: 5 },
    couponEligible: 'third-party',
    source: SOURCES.minimax,
    note: '原始价目页标注为 MiniMax（稀宇科技）直供。2026-07-14 后领取的学生抵扣金按公开规则不覆盖三方直供后付费费用。',
  }),

  'qwen4-max': tariff({
    displayName: 'Qwen4 Max',
    rates: { input: 10, output: 30, cacheRead: 2, cacheWrite: 12.5 },
    couponEligible: true,
    source: SOURCES.qwen4,
    note: '缓存命中按隐式缓存通常为输入价 20% 估算；显式缓存创建按 125% 估算。',
  }),
})

// Official 2026 and 2027 public-holiday dates (mainland China). Make-up work
// weekends remain off-peak because the DeepSeek V4.1 Flash pricing rule treats
// weekends as off-peak regardless of adjusted working days.
const HOLIDAY_RANGES = [
  ['2026-01-01', '2026-01-03'],
  ['2026-02-15', '2026-02-23'],
  ['2026-04-04', '2026-04-06'],
  ['2026-05-01', '2026-05-05'],
  ['2026-06-19', '2026-06-21'],
  ['2026-09-25', '2026-09-27'],
  ['2026-10-01', '2026-10-07'],
  ['2027-01-01', '2027-01-03'],
  ['2027-02-05', '2027-02-13'],
  ['2027-04-03', '2027-04-05'],
  ['2027-05-01', '2027-05-05'],
  ['2027-06-09', '2027-06-09'],
  ['2027-09-15', '2027-09-15'],
  ['2027-10-01', '2027-10-07'],
]

function expandHolidayRanges(ranges) {
  const days = []
  for (const [from, to] of ranges) {
    const cursor = new Date(`${from}T00:00:00Z`)
    const end = new Date(`${to}T00:00:00Z`)
    while (cursor <= end) {
      days.push(cursor.toISOString().slice(0, 10))
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
  }
  return days
}

export const SHANGHAI_HOLIDAYS = Object.freeze(new Set(expandHolidayRanges(HOLIDAY_RANGES)))

export const COUPON_RULES = Object.freeze({
  faceValue: 300,
  currency: 'CNY',
  publicSource: SOURCES.coupon,
  /**
   * The official page says coupons claimed after 2026-07-14 cannot offset
   * vendor-direct ("云市场三方") postpaid bills. The user's claim date is not
   * available locally, so third-party eligibility is an explicit, conservative
   * default that can be changed in plugin config.
   */
  thirdPartyEligibleByDefault: false,
  validity: '自领取之日起一年内有效；本插件无法从本机得知实际领取日或到期日。',
})
