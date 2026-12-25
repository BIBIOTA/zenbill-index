/**
 * 卡別、行動支付種類、商家「不收的卡」的顯示文字、覆蓋規則與表單檢查（App 和 Web 共用）。
 * 詞彙見 `CONTEXT.md`「不收的卡」「卡別」「感應支付／掃碼支付」；規格見 `.scratch/merchant-card-restrictions/spec.md`。
 */
import type {
  Bank,
  CardExclusions,
  CardNetwork,
  MerchantGroup,
  RewardRecommendation,
  WalletCardExclusions,
  WalletKind,
} from '../types/index.ts'
import type { NamedRef } from './walletReward.ts'

// === 卡別 ===

/** 卡別列舉（下拉選單的順序）。 */
export const CARD_NETWORKS: readonly CardNetwork[] = ['visa', 'mastercard', 'jcb', 'amex', 'unionpay']

const CARD_NETWORK_LABELS: Readonly<Record<CardNetwork, string>> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  jcb: 'JCB',
  amex: '美國運通',
  unionpay: '銀聯',
}

/** 帳戶沒填卡別時的顯示文字。 */
export const CARD_NETWORK_UNKNOWN_LABEL = '不知道'

export function isCardNetwork(value: unknown): value is CardNetwork {
  return typeof value === 'string' && (CARD_NETWORKS as readonly string[]).includes(value)
}

/** 「Visa」「美國運通」；null 或未知值顯示「不知道」。 */
export function cardNetworkLabel(network: CardNetwork | string | null | undefined): string {
  return isCardNetwork(network) ? CARD_NETWORK_LABELS[network] : CARD_NETWORK_UNKNOWN_LABEL
}

/** 帳戶表單送出的卡別：空字串、未知值都送 null（清除）。 */
export function cardNetworkForInput(value: string | null | undefined): CardNetwork | null {
  return isCardNetwork(value) ? value : null
}

// === 行動支付種類 ===

export const WALLET_KINDS: readonly WalletKind[] = ['contactless', 'scan']

const WALLET_KIND_LABELS: Readonly<Record<WalletKind, string>> = {
  contactless: '感應支付',
  scan: '掃碼支付',
}

/** 舊回應沒有 `kind` 時視為 `scan`（和後端預設相同）。 */
export function walletKind(wallet: { kind?: WalletKind | null }): WalletKind {
  return wallet.kind === 'contactless' ? 'contactless' : 'scan'
}

/** 「感應支付」「掃碼支付」。 */
export function walletKindLabel(kind: WalletKind | null | undefined): string {
  return WALLET_KIND_LABELS[kind === 'contactless' ? 'contactless' : 'scan']
}

// === 刷卡建議提示 ===

/** 刷卡建議底部的提示「已隱藏 N 張商家不收的卡」；沒有隱藏任何卡時 null。 */
export function formatHiddenCardNote(rec: Pick<RewardRecommendation, 'hidden_card_count'>): string | null {
  const n = rec.hidden_card_count ?? 0
  return n > 0 ? `已隱藏 ${n} 張商家不收的卡` : null
}

// === 覆蓋規則 ===

/** 空的「不收的卡」：設了但全部都收。 */
export function emptyCardExclusions(): CardExclusions {
  return { bank_ids: [], card_networks: [], wallets: [] }
}

/** 三個清單都空（或沒有 `wallets` 裡任何一條有內容）= 全部都收。 */
export function isCardExclusionsEmpty(ex: CardExclusions): boolean {
  return (
    ex.bank_ids.length === 0 &&
    ex.card_networks.length === 0 &&
    ex.wallets.every((w) => w.bank_ids.length === 0 && w.card_networks.length === 0)
  )
}

function pushUnique<T>(into: T[], items: readonly T[]) {
  for (const item of items) if (!into.includes(item)) into.push(item)
}

/** 取聯集：商家層各自合併，同一個支付的限制合併成一條（依第一次出現的順序）。 */
function mergeInto(into: CardExclusions, ex: CardExclusions) {
  pushUnique(into.bank_ids, ex.bank_ids)
  pushUnique(into.card_networks, ex.card_networks)
  for (const w of ex.wallets) {
    let target = into.wallets.find((t) => t.wallet_id === w.wallet_id)
    if (!target) {
      target = { wallet_id: w.wallet_id, bank_ids: [], card_networks: [] }
      into.wallets.push(target)
    }
    pushUnique(target.bank_ids, w.bank_ids)
    pushUnique(target.card_networks, w.card_networks)
  }
}

/** 一個商家實際適用的「不收的卡」，與後端 domain `CardExclusions` 相同規則。 */
export interface CardExclusionsResolution {
  /** `merchant` 商家自己的設定；`group` 所屬群組設定的聯集；`none` 都沒設定（全部都收） */
  source: 'merchant' | 'group' | 'none'
  /** 適用的限制；`none` 時是空的 */
  exclusions: CardExclusions
}

/**
 * 商家有設定（非 null，含空物件）→ 只用商家的；否則取它所屬群組（`group_ids`）中有設定者的聯集；
 * 都沒有 → 未設定，不擋任何卡。群組表單可傳 `{ card_exclusions }` 和空群組清單。
 */
export function resolveCardExclusions(
  target: { card_exclusions?: CardExclusions | null; group_ids?: string[] },
  groups: readonly Pick<MerchantGroup, 'id' | 'card_exclusions'>[],
): CardExclusionsResolution {
  if (target.card_exclusions != null) {
    const exclusions = emptyCardExclusions()
    mergeInto(exclusions, target.card_exclusions)
    return { source: 'merchant', exclusions }
  }
  const memberOf = new Set(target.group_ids ?? [])
  const exclusions = emptyCardExclusions()
  let known = false
  for (const g of groups) {
    if (!memberOf.has(g.id) || g.card_exclusions == null) continue
    known = true
    mergeInto(exclusions, g.card_exclusions)
  }
  return { source: known ? 'group' : 'none', exclusions }
}

// === 摘要與狀態 ===

/** 銀行的顯示名稱：有簡稱用簡稱。 */
export type BankRef = Pick<Bank, 'id' | 'name'> & Partial<Pick<Bank, 'short_name'>>

export interface CardExclusionNames {
  banks?: readonly BankRef[]
  wallets?: readonly NamedRef[]
}

/** 銀行 2 家以內列名稱，超過縮成「N 家銀行」；名稱依銀行清單的順序，未知 ID 也算進家數。 */
function bankPart(ids: readonly string[], banks: readonly BankRef[] | undefined): string[] {
  if (ids.length === 0) return []
  if (ids.length > 2) return [`${ids.length} 家銀行`]
  const wanted = new Set(ids)
  const names = (banks ?? []).filter((b) => wanted.has(b.id)).map((b) => b.short_name || b.name)
  return names.length === ids.length ? names : [`${ids.length} 家銀行`]
}

/** 卡別依列舉順序。 */
function networkPart(networks: readonly CardNetwork[]): string[] {
  return CARD_NETWORKS.filter((n) => networks.includes(n)).map(cardNetworkLabel)
}

function excludedItems(ids: readonly string[], networks: readonly CardNetwork[], banks?: readonly BankRef[]) {
  return [...bankPart(ids, banks), ...networkPart(networks)].join('、')
}

/**
 * 「不收 某銀行、美國運通；LINE Pay 不收 3 家銀行」。單一支付的限制依行動支付清單的順序，
 * 不在清單裡的支付顯示「行動支付」。全部都收時「全部都收」。
 */
export function formatCardExclusionsSummary(ex: CardExclusions, names: CardExclusionNames = {}): string {
  const parts: string[] = []
  const own = excludedItems(ex.bank_ids, ex.card_networks, names.banks)
  if (own) parts.push(`不收 ${own}`)
  const order = new Map((names.wallets ?? []).map((w, i) => [w.id, i]))
  const wallets = ex.wallets
    .filter((w) => w.bank_ids.length > 0 || w.card_networks.length > 0)
    .slice()
    .sort((a, b) => (order.get(a.wallet_id) ?? Infinity) - (order.get(b.wallet_id) ?? Infinity))
  for (const w of wallets) {
    const name = names.wallets?.find((n) => n.id === w.wallet_id)?.name ?? '行動支付'
    parts.push(`${name} 不收 ${excludedItems(w.bank_ids, w.card_networks, names.banks)}`)
  }
  return parts.length ? parts.join('；') : '全部都收'
}

/**
 * 「不收的卡」狀態：「不收 …」「全部都收」「沿用群組：不收 …」「沿用群組：全部都收」「未設定（全部都收）」。
 */
export function formatCardExclusionsStatus(res: CardExclusionsResolution, names: CardExclusionNames = {}): string {
  if (res.source === 'none') return '未設定（全部都收）'
  const body = formatCardExclusionsSummary(res.exclusions, names)
  return res.source === 'group' ? `沿用群組：${body}` : body
}

// === 表單 ===

/**
 * 銀行勾選清單：`used` 是使用者帳戶用到的銀行，加上已勾選的（展開前也看得到自己勾了什麼）；
 * `others` 是其餘銀行（「展開看全部」）。兩邊都維持銀行清單的順序。
 */
export function splitBanksByUsage<B extends { id: string }>(
  banks: readonly B[],
  accounts: readonly { bank_id?: string | null }[],
  selectedIds: readonly string[] = [],
): { used: B[]; others: B[] } {
  const usedIds = new Set<string>(selectedIds)
  for (const a of accounts) if (a.bank_id) usedIds.add(a.bank_id)
  const used: B[] = []
  const others: B[] = []
  for (const b of banks) (usedIds.has(b.id) ? used : others).push(b)
  return { used, others }
}

/** 表單的檢查；回傳第一個錯誤訊息，沒問題時 null。 */
export function validateCardExclusions(ex: CardExclusions): string | null {
  const allNetworks = [...ex.card_networks, ...ex.wallets.flatMap((w) => w.card_networks)]
  if (allNetworks.some((n) => !isCardNetwork(n))) return '卡別只能選 Visa、Mastercard、JCB、美國運通或銀聯'
  const seen = new Set<string>()
  for (const w of ex.wallets) {
    if (!w.wallet_id) return '請選擇行動支付'
    if (seen.has(w.wallet_id)) return '同一個行動支付只能設定一次'
    seen.add(w.wallet_id)
  }
  return null
}

/**
 * 送出前整理：銀行、卡別去重（卡別依列舉順序），拿掉沒有任何限制的單一支付列。
 * 不做檢查，先用 `validateCardExclusions`。
 */
export function cardExclusionsForInput(ex: CardExclusions): CardExclusions {
  const clean = (w: Pick<WalletCardExclusions, 'bank_ids' | 'card_networks'>) => ({
    bank_ids: [...new Set(w.bank_ids)],
    card_networks: CARD_NETWORKS.filter((n) => w.card_networks.includes(n)),
  })
  return {
    ...clean(ex),
    wallets: ex.wallets
      .map((w) => ({ wallet_id: w.wallet_id, ...clean(w) }))
      .filter((w) => w.bank_ids.length > 0 || w.card_networks.length > 0),
  }
}
