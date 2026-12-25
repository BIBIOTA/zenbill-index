/**
 * Plain-text rendering and update merging for reward plans, 權益組, 切換紀錄,
 * 通路群組 and 刷卡建議.
 *
 * Kept free of the MCP SDK so it can be tested on its own. Wording mirrors
 * `@zenbill/shared` (utils/rewardBenefit.ts, utils/rewardRecommendation.ts),
 * which a Node ESM build cannot import (see the note on wire shapes in
 * client.ts). Keep the two in step.
 */

import type {
  BenefitResolution,
  BenefitSet,
  BenefitSetBody,
  BenefitSwitch,
  MerchantGroup,
  Recommendation,
  RecommendationCombo,
  RecommendationPlan,
  RewardDayCondition,
  RewardPlan,
  RewardPlanBody,
  RewardPointType,
} from './client.js'
import { formatCardExclusions, type CardExclusionNames } from './cardExclusionFormat.js'

/** id → display name, for turning UUID lists into something readable. */
export type Names = Map<string, string>

export const BENEFIT_NOT_SET_NOTE = '尚未設定目前權益'
export const BENEFIT_MONTH_END_NOTE = '切換會影響整個月'
export const HOLIDAY_CALENDAR_MISSING_NOTE = '假日資料未匯入'
export const RECOMMENDATION_OVERSEAS_NOTE = '海外交易可能另收國外交易服務費，未計入排名。'
export const WALLET_REWARD_LABEL = '支付回饋'

const RESOLUTION_LABELS: Record<BenefitResolution, string> = {
  transaction_date: '依消費當天',
  month_end: '依月底',
}

const DAY_CONDITION_LABELS: Record<RewardDayCondition, string> = { any: '不限', weekday: '平日', holiday: '假日' }

const PERIOD_LABELS: Record<string, string> = {
  billing_cycle: '帳單週期',
  calendar_month: '自然月',
  calendar_quarter: '自然季',
  whole_validity: '整個有效期間',
}

/** 0.03 → "3%", 0.005 → "0.5%", 0.0125 → "1.25%". */
export function formatRate(rate: number): string {
  return `${Math.round(rate * 10000) / 100}%`
}

/** Rounds a money figure for display without inventing decimals. */
function amount(n: number): string {
  return String(Math.round(n * 100) / 100)
}

function named(ids: string[], names: Names): string {
  return ids.map((id) => (names.has(id) ? `${names.get(id)} (${id})` : id)).join(', ')
}

/** 「1 點 = 0.5 TWD」; up to 6 decimals, since a point is often worth a fraction. */
export function formatPointValue(pt: Pick<RewardPointType, 'value' | 'currency'>): string {
  return `1 點 = ${Number(pt.value.toFixed(6))} ${pt.currency}`
}

/** One 點數種類, as list_point_types and its write tools show it. */
export function formatPointType(pt: RewardPointType): string {
  return `${pt.id}  ${pt.name}  ${formatPointValue(pt)}`
}

function benefitNameOf(benefitId: string, sets: BenefitSet[]): string | undefined {
  for (const set of sets) {
    const b = set.benefits.find((x) => x.id === benefitId)
    if (b) return `${set.name}／${b.name}`
  }
  return undefined
}

/** One reward plan, as list_reward_plans and the write tools show it. */
export function formatRewardPlan(
  p: RewardPlan,
  ctx: {
    accounts?: Names
    merchants?: Names
    groups?: Names
    wallets?: Names
    sets?: BenefitSet[]
    pointTypes?: RewardPointType[]
  } = {},
): string {
  const cap = p.cap_amount != null ? `, cap ${amount(p.cap_amount)} ${p.unit_label}` : ', no cap'
  const validity =
    p.starts_on || p.ends_on ? `, valid ${p.starts_on ?? '…'}~${p.ends_on ?? '…'}` : ''
  const lines = [
    `${p.id}  ${p.name}  ${formatRate(p.rate)} ${p.currency}${cap}, per ${PERIOD_LABELS[p.period_type] ?? p.period_type}` +
      `${validity}, ${p.inclusion_mode === 'manual' ? '手動計入' : '自動計入'}`,
  ]
  if (p.owner_type === 'wallet') {
    const bound = p.bound_account_ids ?? []
    lines.push(
      `  ${WALLET_REWARD_LABEL}: ${named(p.owner_wallet_ids ?? [], ctx.wallets ?? new Map())}・` +
        (bound.length ? `限 ${named(bound, ctx.accounts ?? new Map())}` : '不限綁定卡'),
    )
  } else {
    lines.push(`  accounts: ${named(p.account_ids, ctx.accounts ?? new Map())}`)
  }
  if (p.point_type_id) {
    const pt = ctx.pointTypes?.find((x) => x.id === p.point_type_id)
    lines.push(`  點數種類: ${pt ? `${pt.name}（${formatPointValue(pt)}）` : p.point_type_id}`)
  }
  if (p.benefit_id) {
    lines.push(`  所屬權益: ${benefitNameOf(p.benefit_id, ctx.sets ?? []) ?? p.benefit_id}`)
  }
  const conditions = [
    p.day_condition !== 'any' ? `日期 ${DAY_CONDITION_LABELS[p.day_condition] ?? p.day_condition}` : '',
    p.location_type === 'countries'
      ? `countries ${p.countries.join('/')}`
      : p.location_type !== 'any'
        ? p.location_type
        : '',
    p.min_single_amount != null ? `單筆滿 ${amount(p.min_single_amount)}` : '',
  ].filter(Boolean)
  if (conditions.length) lines.push(`  conditions: ${conditions.join('; ')}`)
  const lists: [string, string[], Names | undefined][] = [
    ['指定商家', p.merchant_ids, ctx.merchants],
    ['指定通路群組', p.merchant_group_ids, ctx.groups],
    ['指定行動支付', p.wallet_ids, ctx.wallets],
    ['排除商家', p.excluded_merchant_ids, ctx.merchants],
    ['排除通路群組', p.excluded_merchant_group_ids, ctx.groups],
    ['排除行動支付', p.excluded_wallet_ids, ctx.wallets],
  ]
  for (const [label, ids, names] of lists) {
    if (ids.length) lines.push(`  ${label}: ${named(ids, names ?? new Map())}`)
  }
  const merchantSide = p.merchant_ids.length > 0 || (p.merchant_group_ids ?? []).length > 0
  if (p.designation_mode === 'all' && merchantSide && p.wallet_ids.length > 0) {
    lines.push('  指定條件: 全部符合（指定商家／群組 且 指定行動支付）')
  }
  if (p.holiday_calendar_missing) lines.push(`  note: ${HOLIDAY_CALENDAR_MISSING_NOTE}（暫以週末判斷）`)
  if (p.note) lines.push(`  備註: ${p.note}`)
  return lines.join('\n')
}

/** The request keys of a plan: what PUT needs to keep everything as it is. */
export function planBodyOf(p: RewardPlan): RewardPlanBody {
  return {
    name: p.name,
    rate: p.rate,
    cap_amount: p.cap_amount,
    unit_label: p.unit_label,
    currency: p.currency,
    period_type: p.period_type,
    starts_on: p.starts_on,
    ends_on: p.ends_on,
    location_type: p.location_type,
    countries: [...p.countries],
    min_single_amount: p.min_single_amount,
    inclusion_mode: p.inclusion_mode,
    note: p.note ?? null,
    account_ids: [...p.account_ids],
    merchant_ids: [...p.merchant_ids],
    excluded_merchant_ids: [...p.excluded_merchant_ids],
    wallet_ids: [...p.wallet_ids],
    excluded_wallet_ids: [...p.excluded_wallet_ids],
    benefit_id: p.benefit_id ?? null,
    day_condition: p.day_condition ?? 'any',
    merchant_group_ids: [...(p.merchant_group_ids ?? [])],
    excluded_merchant_group_ids: [...(p.excluded_merchant_group_ids ?? [])],
    owner_type: p.owner_type ?? 'account',
    owner_wallet_ids: [...(p.owner_wallet_ids ?? [])],
    bound_account_ids: [...(p.bound_account_ids ?? [])],
    designation_mode: p.designation_mode ?? 'any',
    point_type_id: p.point_type_id ?? null,
  }
}

/**
 * Merges the fields the caller gave over the plan as it stands. PUT replaces
 * the whole plan, so sending only the changed keys would clear the rest;
 * undefined means "keep", null clears a nullable field.
 */
export function mergePlanUpdate(current: RewardPlan, patch: Partial<RewardPlanBody>): RewardPlanBody {
  const body = planBodyOf(current)
  for (const [key, value] of Object.entries(patch) as [keyof RewardPlanBody, unknown][]) {
    if (value !== undefined) (body as unknown as Record<string, unknown>)[key] = value
  }
  return body
}

/** One 通路群組 with its members by name. */
export function formatMerchantGroup(
  g: MerchantGroup,
  merchants: Names = new Map(),
  plans: Names = new Map(),
  cardNames: CardExclusionNames = {},
): string {
  const members = g.merchant_ids.map((id) => merchants.get(id) ?? id)
  const lines = [`${g.id}  ${g.name}  (${g.merchant_ids.length} merchant${g.merchant_ids.length === 1 ? '' : 's'})`]
  if (members.length) lines.push(`  members: ${members.join('、')}`)
  if (g.plan_ids.length) lines.push(`  used by plans: ${g.plan_ids.map((id) => plans.get(id) ?? id).join('、')}`)
  // Absent on servers that predate 不收的卡: say nothing rather than 未設定.
  if (g.card_exclusions !== undefined) {
    const cards = g.card_exclusions === null ? '未設定（全部都收）' : formatCardExclusions(g.card_exclusions, cardNames)
    lines.push(`  不收的卡：${cards}`)
  }
  return lines.join('\n')
}

/**
 * New member list for update_merchant_group: merchant_ids replaces outright;
 * otherwise add/remove apply to the current members, keeping their order.
 */
export function mergeGroupMembers(
  current: string[],
  change: { merchant_ids?: string[]; add_merchant_ids?: string[]; remove_merchant_ids?: string[] },
): string[] {
  if (change.merchant_ids) return [...new Set(change.merchant_ids)]
  const remove = new Set(change.remove_merchant_ids ?? [])
  const out = current.filter((id) => !remove.has(id))
  for (const id of change.add_merchant_ids ?? []) {
    if (!out.includes(id) && !remove.has(id)) out.push(id)
  }
  return out
}

/** The current 權益 name of a set, or null when nothing was switched yet. */
export function currentBenefitName(set: BenefitSet): string | null {
  if (!set.current_benefit_id) return null
  return set.benefits.find((b) => b.id === set.current_benefit_id)?.name ?? null
}

/** 切換紀錄 line; the recorder is named only when an agent recorded it. */
export function formatBenefitSwitch(sw: BenefitSwitch): string {
  const by =
    sw.created_by_actor === 'agent' ? `  [${sw.created_by_agent_name?.trim() || 'Agent'}記錄]` : '  [本人記錄]'
  return `${sw.id}  ${sw.effective_on} → ${sw.benefit_name}${by}`
}

/** One 權益組 with its 權益 and the 目前權益. */
export function formatBenefitSet(set: BenefitSet, accounts: Names = new Map(), switches?: BenefitSwitch[]): string {
  const current = currentBenefitName(set)
  const lines = [
    `${set.id}  ${set.name}  (${RESOLUTION_LABELS[set.resolution] ?? set.resolution})`,
    `  accounts: ${named(set.account_ids, accounts)}`,
    `  目前權益: ${current ? `${current}（since ${set.current_effective_on}）` : BENEFIT_NOT_SET_NOTE}`,
    '  權益:',
    ...set.benefits.map((b) => `    ${b.id}  ${b.name}${b.id === set.current_benefit_id ? '  ← 目前' : ''}`),
  ]
  if (set.resolution === 'month_end') lines.push(`  note: ${BENEFIT_MONTH_END_NOTE}（整月取月底那天的權益）`)
  if (switches) {
    lines.push(switches.length ? '  切換紀錄 (newest first):' : '  切換紀錄: none')
    switches.forEach((sw) => lines.push(`    ${formatBenefitSwitch(sw)}`))
  }
  return lines.join('\n')
}

/** Finds a 權益 in a set by id or by name (exact, then case-insensitive). */
export function findBenefit(set: BenefitSet, idOrName: string) {
  const needle = idOrName.trim()
  return (
    set.benefits.find((b) => b.id === needle) ??
    set.benefits.find((b) => b.name === needle) ??
    set.benefits.find((b) => b.name.toLowerCase() === needle.toLowerCase())
  )
}

export interface BenefitSetChange {
  name?: string
  resolution?: BenefitResolution
  account_ids?: string[]
  add_benefits?: string[]
  rename_benefits?: { benefit: string; new_name: string }[]
  remove_benefits?: string[]
}

/**
 * Full PUT body for update_benefit_set. The server deletes any existing 權益
 * missing from `benefits`, so every untouched one is carried over by id;
 * renamed ones keep their id; new ones go last. Throws on an unknown 權益.
 */
export function mergeBenefitSetUpdate(set: BenefitSet, change: BenefitSetChange): BenefitSetBody {
  const byId = (ref: string) => {
    const b = findBenefit(set, ref)
    if (!b) throw new Error(`權益「${ref}」is not in ${set.name}; its 權益 are: ${set.benefits.map((x) => x.name).join('、')}`)
    return b.id
  }
  const remove = new Set((change.remove_benefits ?? []).map(byId))
  const rename = new Map((change.rename_benefits ?? []).map((r) => [byId(r.benefit), r.new_name]))
  const benefits: { id?: string; name: string }[] = [...set.benefits]
    .sort((a, b) => a.sort_order - b.sort_order)
    .filter((b) => !remove.has(b.id))
    .map((b) => ({ id: b.id, name: rename.get(b.id) ?? b.name }))
  for (const name of change.add_benefits ?? []) benefits.push({ name })
  return {
    name: change.name ?? set.name,
    resolution: change.resolution ?? set.resolution,
    account_ids: change.account_ids ?? [...set.account_ids],
    benefits,
  }
}

function planReward(p: RecommendationPlan): string {
  if (p.reward == null) return formatRate(p.status === 'capped' ? 0 : p.rate)
  return `${amount(p.reward)} ${p.unit_label === '點' ? '點' : p.currency}`
}

/**
 * 「≈ 20 TWD」: the reward in the query currency. Always for a 點 plan; for
 * cash only when the plan counts in another currency. Null without
 * reward_value (older API). Without an amount, 「≈ 1.5%」 from value_rate
 * for a point plan.
 */
function planValue(p: RecommendationPlan, currency: string | null): string | null {
  if (p.reward == null) {
    return p.value_rate != null && p.status !== 'capped' ? `≈ ${formatRate(p.value_rate)}` : null
  }
  if (p.reward_value == null || !currency) return null
  if (p.unit_label !== '點' && p.currency.toUpperCase() === currency.toUpperCase()) return null
  return `≈ ${amount(p.reward_value)} ${currency}`
}

/** 「- [支付回饋] X 支付 2%：40 點（≈ 20 TWD；部分封頂）」 */
function planLine(p: RecommendationPlan, currency: string | null): string {
  const label = p.source === 'wallet' ? `[${WALLET_REWARD_LABEL}] ` : ''
  const value = planValue(p, currency)
  const notes = planNotes(p).join('、')
  const extra = [value, notes].filter(Boolean).join('；')
  return `   - ${label}${p.name}：${planReward(p)}${extra ? `（${extra}）` : ''}`
}

function planNotes(p: RecommendationPlan): string[] {
  const notes: string[] = []
  if (p.status === 'capped') notes.push('已封頂')
  if (p.status === 'partially_capped') notes.push('部分封頂')
  if (p.needs_manual_mark) notes.push('需手動計入')
  if (p.min_single_amount_note != null) notes.push(`需單筆滿 ${amount(p.min_single_amount_note)} ${p.currency}`)
  if (p.remaining_spend != null && p.status !== 'capped') {
    notes.push(`剩餘可刷 ${amount(p.remaining_spend)} ${p.currency}`)
  }
  return notes
}

/** 「切到樂饗購（目前：玩數位）」/「樂饗購（目前權益）」; null for a card without a 權益組. */
export function formatComboBenefit(c: RecommendationCombo): string | null {
  const b = c.benefit
  if (!b) return null
  if (!b.needs_switch) return `${b.best_benefit_name}（目前權益）`
  const current = b.current_benefit_name ? `目前：${b.current_benefit_name}` : BENEFIT_NOT_SET_NOTE
  return `需切換權益：切到${b.best_benefit_name}（${current}）`
}

function comboTitle(c: RecommendationCombo): string {
  return `${c.card_label} × ${c.wallet?.name ?? '實體卡'}`
}

function comboReward(c: RecommendationCombo, currency: string | null): string {
  const rate = formatRate(c.reward_rate)
  if (c.reward_amount == null || !currency) return rate
  const q = currency.toUpperCase()
  const approx = c.plans.some(
    (p) => p.currency.toUpperCase() !== q || (p.point_type != null && p.point_type.currency.toUpperCase() !== q),
  )
    ? '≈'
    : ''
  return `${approx}${amount(c.reward_amount)} ${currency}・${rate}`
}

/**
 * 刷卡建議 as a ranked list a chat can show as is: rank, card × 行動支付,
 * reward, whether the 權益 must be switched, which plans need a manual mark,
 * 支付回饋 plans and the ≈ value of points, how many cards the merchant's
 * 不收的卡 and how many combos its 收款支付／不收的卡 hid, and the foreign-fee reminder abroad. Combos earning nothing
 * are folded into one line.
 */
export function formatRecommendation(r: Recommendation, opts: { place?: string; limit?: number } = {}): string {
  const where = `${r.country}${r.overseas ? ' 海外' : ' 國內'}`
  const money = r.amount != null && r.currency ? `・${amount(r.amount)} ${r.currency}` : '・未填金額（只比回饋率）'
  const lines = [`刷卡建議：${opts.place ?? '不限商家'}（${where}）${money}`]
  const isZero = (c: RecommendationCombo) => (c.reward_amount ?? c.reward_rate) <= 0
  const earning = r.combos.filter((c) => !isZero(c))
  const zero = r.combos.filter(isZero)
  if (earning.length === 0) lines.push('沒有任何付款組合有回饋。')

  const max = opts.limit ?? 5
  earning.slice(0, max).forEach((c, i) => {
    const benefit = formatComboBenefit(c)
    lines.push(`${i + 1}. ${comboTitle(c)} — ${comboReward(c, r.currency)}${benefit ? `  【${benefit}】` : ''}`)
    if (c.benefit?.needs_switch) {
      const monthEnd = c.benefit.resolution === 'month_end' ? `；${BENEFIT_MONTH_END_NOTE}` : ''
      lines.push(
        `   切換：record_benefit_switch benefit_set_id=${c.benefit.benefit_set_id} ` +
          `benefit_id=${c.benefit.best_benefit_id}${monthEnd}`,
      )
    }
    if (c.equivalent_wallets.length) lines.push(`   等同：${c.equivalent_wallets.map((w) => w.name).join('、')}`)
    for (const p of c.plans) lines.push(planLine(p, r.currency))
    const manual = c.plans.filter((p) => p.needs_manual_mark).map((p) => p.name)
    if (manual.length) lines.push(`   ⚠ 需手動計入：${manual.join('、')}（記帳時把交易標記計入）`)
    if (c.benefit_alternatives.length > 1) {
      const alts = c.benefit_alternatives.map(
        (a) =>
          `${a.benefit_name} ${a.reward_amount != null && r.currency ? `${amount(a.reward_amount)} ${r.currency}・` : ''}` +
          formatRate(a.reward_rate),
      )
      lines.push(`   各權益：${alts.join('；')}`)
    }
  })
  if (earning.length > max) lines.push(`… 另有 ${earning.length - max} 個有回饋的組合`)
  if (zero.length) lines.push(`回饋為 0：${zero.map(comboTitle).join('、')}`)
  if ((r.hidden_card_count ?? 0) > 0) lines.push(`已隱藏 ${r.hidden_card_count} 張商家不收的卡`)
  if ((r.hidden_wallet_count ?? 0) > 0) lines.push(`已隱藏 ${r.hidden_wallet_count} 個這家不能用的支付`)
  if (r.overseas) lines.push(`⚠ ${RECOMMENDATION_OVERSEAS_NOTE}`)
  lines.push('只是建議，不會寫入任何交易。')
  return lines.join('\n')
}
