/**
 * 不收的卡、卡別、行動支付種類 as text for the read tools. Mirrors the
 * labels and the 商家優先、群組取聯集 rule of `@zenbill/shared`
 * (`utils/cardExclusions.ts`), which this Node build cannot import (see
 * client.ts). Agents only read these; they are set in the app.
 */
import type { Account, CardExclusions, CardNetwork, Merchant, MerchantGroup, WalletKind } from './client.js'
import type { Names } from './rewardFormat.js'

/** Said by every tool that could otherwise look like it sets these. */
export const CARD_SETTINGS_APP_ONLY =
  '不收的卡（商家／群組不收哪些銀行或卡別）、帳戶卡別、行動支付種類（感應／掃碼）只能在 ZenBill App／Web 設定。' +
  '不收的卡, an account\'s 卡別 and a wallet\'s kind are set in the app only; this tool never sends them.'

const CARD_NETWORKS: readonly CardNetwork[] = ['visa', 'mastercard', 'jcb', 'amex', 'unionpay']

const CARD_NETWORK_LABELS: Readonly<Record<CardNetwork, string>> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  jcb: 'JCB',
  amex: '美國運通',
  unionpay: '銀聯',
}

/** 「Visa」「美國運通」; null or an unknown value is 「不知道」. */
export function cardNetworkLabel(network: CardNetwork | string | null | undefined): string {
  return network && network in CARD_NETWORK_LABELS ? CARD_NETWORK_LABELS[network as CardNetwork] : '不知道'
}

/** 「感應支付」「掃碼支付」; a wallet without kind (older server) is scan. */
export function walletKindLabel(kind: WalletKind | null | undefined): string {
  return kind === 'contactless' ? '感應支付' : '掃碼支付'
}

/**
 * Bank names by id, taken from the banks preloaded on the user's accounts
 * (GET /banks is not open to agents). Short name first.
 */
export function bankNamesFromAccounts(accounts: readonly Account[] | undefined): Names {
  const names: Names = new Map()
  for (const a of accounts ?? []) {
    const id = a.bank?.id ?? a.bank_id
    const name = a.bank?.short_name || a.bank?.name
    if (id && name && !names.has(id)) names.set(id, name)
  }
  return names
}

export interface CardExclusionNames {
  banks?: Names
  wallets?: Names
}

/** Where a merchant's 不收的卡 comes from: its own, the union of its groups', or nothing set. */
export interface CardExclusionsResolution {
  source: 'merchant' | 'group' | 'none'
  exclusions: CardExclusions
}

const empty = (): CardExclusions => ({ bank_ids: [], card_networks: [], wallets: [] })

function pushUnique<T>(into: T[], items: readonly T[] | undefined) {
  for (const item of items ?? []) if (!into.includes(item)) into.push(item)
}

function mergeInto(into: CardExclusions, ex: CardExclusions) {
  pushUnique(into.bank_ids, ex.bank_ids)
  pushUnique(into.card_networks, ex.card_networks)
  for (const w of ex.wallets ?? []) {
    let target = into.wallets.find((t) => t.wallet_id === w.wallet_id)
    if (!target) {
      target = { wallet_id: w.wallet_id, bank_ids: [], card_networks: [] }
      into.wallets.push(target)
    }
    pushUnique(target.bank_ids, w.bank_ids)
    pushUnique(target.card_networks, w.card_networks)
  }
}

/**
 * Same rule as the backend: a merchant's own setting (even empty) wins;
 * otherwise the union of the groups it belongs to that have one; otherwise
 * none (every card is taken).
 */
export function resolveCardExclusions(
  merchant: Pick<Merchant, 'id' | 'card_exclusions'>,
  groups: readonly Pick<MerchantGroup, 'merchant_ids' | 'card_exclusions'>[],
): CardExclusionsResolution {
  const exclusions = empty()
  if (merchant.card_exclusions != null) {
    mergeInto(exclusions, merchant.card_exclusions)
    return { source: 'merchant', exclusions }
  }
  let known = false
  for (const g of groups) {
    if (g.card_exclusions == null || !g.merchant_ids.includes(merchant.id)) continue
    known = true
    mergeInto(exclusions, g.card_exclusions)
  }
  return { source: known ? 'group' : 'none', exclusions }
}

/** Banks by name in the given order; banks no account uses are counted, not named. */
function excludedItems(bankIds: readonly string[], networks: readonly CardNetwork[], banks: Names = new Map()): string {
  const named = bankIds.filter((id) => banks.has(id)).map((id) => banks.get(id) as string)
  const unknown = bankIds.length - named.length
  if (unknown > 0) named.push(`${named.length ? '另 ' : ''}${unknown} 家你沒有帳戶的銀行`)
  return [...named, ...CARD_NETWORKS.filter((n) => networks.includes(n)).map(cardNetworkLabel)].join('、')
}

/**
 * 「不收 甲銀行、美國運通；X 支付 不收 JCB」, or 「全部都收」 when set but
 * empty. A wallet missing from the names is shown by its id.
 */
export function formatCardExclusions(ex: CardExclusions, names: CardExclusionNames = {}): string {
  const parts: string[] = []
  const own = excludedItems(ex.bank_ids, ex.card_networks, names.banks)
  if (own) parts.push(`不收 ${own}`)
  for (const w of ex.wallets ?? []) {
    const items = excludedItems(w.bank_ids, w.card_networks, names.banks)
    if (items) parts.push(`${names.wallets?.get(w.wallet_id) ?? `行動支付 ${w.wallet_id}`} 不收 ${items}`)
  }
  return parts.length ? parts.join('；') : '全部都收'
}

/** 「不收 …」「全部都收」「沿用群組：…」「未設定（全部都收）」. */
export function formatCardExclusionsStatus(res: CardExclusionsResolution, names: CardExclusionNames = {}): string {
  if (res.source === 'none') return '未設定（全部都收）'
  const body = formatCardExclusions(res.exclusions, names)
  return res.source === 'group' ? `沿用群組：${body}` : body
}

/**
 * The 不收的卡 note list_merchants appends, or null when nothing is set (the
 * list's footer says what no note means). groups is undefined when they could
 * not be read (no reward:read): a merchant's own setting still shows.
 */
export function merchantCardExclusionsNote(
  m: Merchant,
  groups: readonly MerchantGroup[] | undefined,
  names: CardExclusionNames = {},
): string | null {
  const res = resolveCardExclusions(m, groups ?? [])
  return res.source === 'none' ? null : `不收的卡：${formatCardExclusionsStatus(res, names)}`
}

/** 「卡別 Visa」 for a card, or '' when the account is not a card and has none. */
export function accountCardNetwork(a: Account): string {
  if (a.card_network) return `卡別 ${cardNetworkLabel(a.card_network)}`
  return a.type === 'CREDIT' ? '卡別 不知道' : ''
}
