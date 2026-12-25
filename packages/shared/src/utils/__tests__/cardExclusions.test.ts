import { describe, expect, it } from 'vitest'
import type { CardExclusions } from '../../types/index'
import {
  CARD_NETWORK_UNKNOWN_LABEL,
  cardExclusionsForInput,
  cardNetworkForInput,
  cardNetworkLabel,
  emptyCardExclusions,
  formatCardExclusionsStatus,
  formatCardExclusionsSummary,
  formatHiddenCardNote,
  isCardExclusionsEmpty,
  isCardNetwork,
  resolveCardExclusions,
  splitBanksByUsage,
  validateCardExclusions,
  walletKind,
  walletKindLabel,
} from '../cardExclusions'

const ex = (over: Partial<CardExclusions> = {}): CardExclusions => ({ ...emptyCardExclusions(), ...over })

const banks = [
  { id: 'b1', name: '甲銀行股份有限公司', short_name: '甲銀行' },
  { id: 'b2', name: '乙銀行', short_name: '' },
  { id: 'b3', name: '丙銀行', short_name: '丙銀行' },
  { id: 'b4', name: '丁銀行', short_name: '丁銀行' },
]
const wallets = [
  { id: 'w1', name: 'Apple Pay' },
  { id: 'w2', name: 'LINE Pay' },
]

describe('card network', () => {
  it('labels each network and unknown values', () => {
    expect(cardNetworkLabel('visa')).toBe('Visa')
    expect(cardNetworkLabel('mastercard')).toBe('Mastercard')
    expect(cardNetworkLabel('jcb')).toBe('JCB')
    expect(cardNetworkLabel('amex')).toBe('美國運通')
    expect(cardNetworkLabel('unionpay')).toBe('銀聯')
    expect(cardNetworkLabel(null)).toBe(CARD_NETWORK_UNKNOWN_LABEL)
    expect(cardNetworkLabel('diners')).toBe(CARD_NETWORK_UNKNOWN_LABEL)
  })
  it('only accepts the enum', () => {
    expect(isCardNetwork('amex')).toBe(true)
    expect(isCardNetwork('AMEX')).toBe(false)
    expect(isCardNetwork(undefined)).toBe(false)
  })
  it('form value: empty or unknown becomes null (clear)', () => {
    expect(cardNetworkForInput('jcb')).toBe('jcb')
    expect(cardNetworkForInput('')).toBeNull()
    expect(cardNetworkForInput('discover')).toBeNull()
    expect(cardNetworkForInput(undefined)).toBeNull()
  })
})

describe('wallet kind', () => {
  it('defaults to scan for old responses', () => {
    expect(walletKind({})).toBe('scan')
    expect(walletKind({ kind: 'contactless' })).toBe('contactless')
    expect(walletKind({ kind: 'scan' })).toBe('scan')
  })
  it('labels', () => {
    expect(walletKindLabel('contactless')).toBe('感應支付')
    expect(walletKindLabel('scan')).toBe('掃碼支付')
    expect(walletKindLabel(undefined)).toBe('掃碼支付')
  })
})

describe('formatHiddenCardNote', () => {
  it('shows the count, null when nothing is hidden (old responses too)', () => {
    expect(formatHiddenCardNote({ hidden_card_count: 2 })).toBe('已隱藏 2 張商家不收的卡')
    expect(formatHiddenCardNote({ hidden_card_count: 0 })).toBeNull()
    expect(formatHiddenCardNote({})).toBeNull()
  })
})

describe('isCardExclusionsEmpty', () => {
  it('empty object means all accepted', () => {
    expect(isCardExclusionsEmpty(ex())).toBe(true)
    expect(isCardExclusionsEmpty(ex({ wallets: [{ wallet_id: 'w2', bank_ids: [], card_networks: [] }] }))).toBe(true)
    expect(isCardExclusionsEmpty(ex({ card_networks: ['amex'] }))).toBe(false)
    expect(isCardExclusionsEmpty(ex({ wallets: [{ wallet_id: 'w2', bank_ids: ['b1'], card_networks: [] }] }))).toBe(false)
  })
})

describe('resolveCardExclusions', () => {
  const groups = [
    { id: 'g1', card_exclusions: ex({ bank_ids: ['b1'], wallets: [{ wallet_id: 'w2', bank_ids: ['b2'], card_networks: [] }] }) },
    { id: 'g2', card_exclusions: ex({ bank_ids: ['b1', 'b3'], card_networks: ['amex'], wallets: [{ wallet_id: 'w2', bank_ids: ['b3'], card_networks: [] }] }) },
    { id: 'g3', card_exclusions: null },
    { id: 'g4', card_exclusions: ex({ bank_ids: ['b4'] }) },
  ]

  it('merchant setting wins over groups, even when empty', () => {
    const res = resolveCardExclusions({ card_exclusions: ex(), group_ids: ['g1'] }, groups)
    expect(res).toEqual({ source: 'merchant', exclusions: ex() })
    const own = ex({ card_networks: ['jcb'] })
    expect(resolveCardExclusions({ card_exclusions: own, group_ids: ['g1'] }, groups).exclusions).toEqual(own)
  })

  it('unions the groups that have a setting; wallet rows merge per wallet', () => {
    const res = resolveCardExclusions({ card_exclusions: null, group_ids: ['g1', 'g2', 'g3'] }, groups)
    expect(res.source).toBe('group')
    expect(res.exclusions).toEqual({
      bank_ids: ['b1', 'b3'],
      card_networks: ['amex'],
      wallets: [{ wallet_id: 'w2', bank_ids: ['b2', 'b3'], card_networks: [] }],
    })
  })

  it('ignores groups the merchant is not in', () => {
    const res = resolveCardExclusions({ group_ids: ['g1'] }, groups)
    expect(res.exclusions.bank_ids).toEqual(['b1'])
  })

  it('a group set to "all accepted" still counts as set', () => {
    const res = resolveCardExclusions({ group_ids: ['gx'] }, [{ id: 'gx', card_exclusions: ex() }])
    expect(res).toEqual({ source: 'group', exclusions: ex() })
  })

  it('nothing set anywhere blocks nothing', () => {
    expect(resolveCardExclusions({ group_ids: ['g3'] }, groups)).toEqual({ source: 'none', exclusions: ex() })
    expect(resolveCardExclusions({}, [])).toEqual({ source: 'none', exclusions: ex() })
  })

  it('does not mutate the input', () => {
    const before = JSON.stringify(groups)
    resolveCardExclusions({ group_ids: ['g1', 'g2'] }, groups)
    expect(JSON.stringify(groups)).toBe(before)
  })
})

describe('formatCardExclusionsSummary', () => {
  it('lists banks (short name first) and networks, then per-wallet limits', () => {
    const s = formatCardExclusionsSummary(
      ex({
        bank_ids: ['b1'],
        card_networks: ['amex'],
        wallets: [{ wallet_id: 'w2', bank_ids: ['b2', 'b3', 'b4'], card_networks: [] }],
      }),
      { banks, wallets },
    )
    expect(s).toBe('不收 甲銀行、美國運通；LINE Pay 不收 3 家銀行')
  })

  it('falls back to the full name, keeps bank-list and network-enum order', () => {
    expect(formatCardExclusionsSummary(ex({ bank_ids: ['b2', 'b1'], card_networks: ['unionpay', 'jcb'] }), { banks }))
      .toBe('不收 甲銀行、乙銀行、JCB、銀聯')
  })

  it('unknown banks count as N 家銀行; unknown wallets show 行動支付', () => {
    expect(formatCardExclusionsSummary(ex({ bank_ids: ['bx'] }), { banks })).toBe('不收 1 家銀行')
    expect(formatCardExclusionsSummary(ex({ wallets: [{ wallet_id: 'wx', bank_ids: [], card_networks: ['visa'] }] })))
      .toBe('行動支付 不收 Visa')
  })

  it('wallet limits follow the wallet list order and skip empty rows', () => {
    const s = formatCardExclusionsSummary(
      ex({
        wallets: [
          { wallet_id: 'w2', bank_ids: ['b1'], card_networks: [] },
          { wallet_id: 'w1', bank_ids: [], card_networks: ['amex'] },
          { wallet_id: 'w3', bank_ids: [], card_networks: [] },
        ],
      }),
      { banks, wallets },
    )
    expect(s).toBe('Apple Pay 不收 美國運通；LINE Pay 不收 甲銀行')
  })

  it('empty means all accepted', () => {
    expect(formatCardExclusionsSummary(ex())).toBe('全部都收')
  })
})

describe('formatCardExclusionsStatus', () => {
  it('own setting, inherited from groups, and not set', () => {
    const names = { banks, wallets }
    expect(formatCardExclusionsStatus({ source: 'merchant', exclusions: ex({ card_networks: ['amex'] }) }, names))
      .toBe('不收 美國運通')
    expect(formatCardExclusionsStatus({ source: 'merchant', exclusions: ex() }, names)).toBe('全部都收')
    expect(formatCardExclusionsStatus({ source: 'group', exclusions: ex({ bank_ids: ['b1'] }) }, names))
      .toBe('沿用群組：不收 甲銀行')
    expect(formatCardExclusionsStatus({ source: 'group', exclusions: ex() }, names)).toBe('沿用群組：全部都收')
    expect(formatCardExclusionsStatus({ source: 'none', exclusions: ex() }, names)).toBe('未設定（全部都收）')
  })
})

describe('splitBanksByUsage', () => {
  it('banks used by accounts plus selected ones come first, list order kept', () => {
    const accounts = [{ bank_id: 'b3' }, { bank_id: null }, { bank_id: 'b3' }, {}]
    const { used, others } = splitBanksByUsage(banks, accounts, ['b4'])
    expect(used.map((b) => b.id)).toEqual(['b3', 'b4'])
    expect(others.map((b) => b.id)).toEqual(['b1', 'b2'])
  })
})

describe('validateCardExclusions', () => {
  it('ok for valid input', () => {
    expect(validateCardExclusions(ex({ card_networks: ['visa'], wallets: [{ wallet_id: 'w2', bank_ids: ['b1'], card_networks: ['jcb'] }] }))).toBeNull()
  })
  it('rejects networks outside the enum, also inside a wallet row', () => {
    const bad = ex({ card_networks: ['diners' as never] })
    expect(validateCardExclusions(bad)).toMatch(/卡別/)
    const badWallet = ex({ wallets: [{ wallet_id: 'w2', bank_ids: [], card_networks: ['discover' as never] }] })
    expect(validateCardExclusions(badWallet)).toMatch(/卡別/)
  })
  it('rejects the same wallet twice and a row without a wallet', () => {
    const dup = ex({
      wallets: [
        { wallet_id: 'w2', bank_ids: ['b1'], card_networks: [] },
        { wallet_id: 'w2', bank_ids: ['b2'], card_networks: [] },
      ],
    })
    expect(validateCardExclusions(dup)).toBe('同一個行動支付只能設定一次')
    expect(validateCardExclusions(ex({ wallets: [{ wallet_id: '', bank_ids: ['b1'], card_networks: [] }] })))
      .toBe('請選擇行動支付')
  })
})

describe('cardExclusionsForInput', () => {
  it('dedupes, orders networks and drops empty wallet rows', () => {
    expect(
      cardExclusionsForInput(
        ex({
          bank_ids: ['b1', 'b1', 'b2'],
          card_networks: ['amex', 'visa', 'amex'],
          wallets: [
            { wallet_id: 'w1', bank_ids: [], card_networks: [] },
            { wallet_id: 'w2', bank_ids: ['b3', 'b3'], card_networks: [] },
          ],
        }),
      ),
    ).toEqual({
      bank_ids: ['b1', 'b2'],
      card_networks: ['visa', 'amex'],
      wallets: [{ wallet_id: 'w2', bank_ids: ['b3'], card_networks: [] }],
    })
  })
})
