---
name: zenbill-receipt-import
description: Record receipts into ZenBill as expenses and report card reward-cap progress. Use when the user sends a receipt photo, payment-app screenshot, or a text like "唐吉訶德 3,200 日圓 熊本熊", says 記帳 / 收據 / 幫我記一筆, or asks how much a card or reward plan can still be spent before it caps (還能刷多少、哪些快封頂).
---

# ZenBill Receipt Import

Turn receipts into ZenBill expenses through the `zenbill__*` tools, with a confirmation step before every write. The token can only create expenses and can only change, delete, or mark expenses it created itself; anything else returns 403 — report that to the user instead of looking for another route (no browser login, no database access).

## Progress questions only

If the user only asks about reward progress, skip to "Reporting progress" — nothing is written.

## 1. Read the receipt

For each receipt, screenshot, or text line, extract: date, store name, total paid, currency, and a short item summary (for the note). One receipt is one expense; do not split items.

- Use the total actually charged (after tax-free deduction, coupons, points).
- If the date is missing, use today in Asia/Taipei and say so in the confirmation table.
- If total or currency is unreadable, ask. Never guess an amount.

## 2. Resolve the account and 行動支付 from the payment method

The user names how they paid ("熊本熊", "CUBE", "全盈"). Call `zenbill__list_accounts` once per conversation and match by account name; never invent an `account_id`.

The payment method also decides the 行動支付 (`wallet_id`): the app or tap-to-pay the money went through. Call `zenbill__list_wallets` once per conversation and match by exact name; never invent a `wallet_id`. ZenBill does not fill it from the account's default, so decide it for every row.

| User says | Account to use | Amount fields |
|---|---|---|
| 熊本熊 | Receipt in JPY → `玉山熊本熊卡 （日幣）`; otherwise `玉山熊本熊卡 （台幣）` | JPY account: `amount` = yen |
| 幣倍 | Receipt in JPY → `永豐幣倍卡 （日圓）`; otherwise `永豐幣倍卡` | JPY account: `amount` = yen |
| uniopen | `中國信託Uniopen聯名卡` | see foreign rule below |
| CUBE | `國泰cube信用卡` | see foreign rule below |
| J卡 / J Point | `富邦J Point卡` | see foreign rule below |
| DAWHO / 大戶 | `永豐大戶信用卡` | see foreign rule below |
| 全盈+PAY | `國泰世華銀行` | TWD from the app screenshot |
| 全支付 | `國泰世華銀行` | TWD from the app screenshot |
| 台新 Pay+ | `台新gogo信用卡` | TWD from the app screenshot |
| 玉山 Wallet | `玉山熊本熊卡 （台幣）` | TWD from the app screenshot |
| Anything not listed | Ask which account was debited | — |

Foreign rule (a TWD account paying a foreign-currency receipt): `amount` must be TWD. Use the TWD figure from a card-app notification or screenshot if the user gave one. Otherwise estimate it from the current rate, set `original_amount` and `original_currency` to the receipt's figures, and mark the row "≈ 估算" in the confirmation table — the bank's final amount will differ slightly.

行動支付 rule:

| How it was paid | `wallet_id` |
|---|---|
| A PayPay code scanned with 全支付 / 全盈+PAY / 台新 Pay+ / 玉山 Wallet (PayPay screenshot, or the user says PayPay) | The combined entry `〇〇・PayPay`: `全支付・PayPay`, `全盈+PAY・PayPay`, `台新 Pay+・PayPay`, `玉山 Wallet・PayPay` |
| The same app on its own QR code (not PayPay) | The app itself: `全支付`, `全盈+PAY`, `台新 Pay+`, `玉山 Wallet` |
| The user says Apple Pay / Google Pay / Samsung Pay / Garmin Pay / LINE Pay … | That entry |
| Physical card (swipe, insert, contactless card), cash, or nothing said | Leave `wallet_id` out |

PayPay is the store's way of collecting, not a 行動支付: a `〇〇・PayPay` entry and the app on its own (`全支付・PayPay` vs `全支付`) are different entries because their rewards differ. The merchant is always the real store from the receipt or screenshot — do not use a stand-in merchant such as `PayPay（玉山 Wallet）`. If the screenshot does not show which app scanned it, ask. If the matching entry is missing from `list_wallets`, ask instead of leaving it out.

The 行動支付 is what decides the scan-pay rewards: `玉山 Wallet・PayPay` counts toward the 玉山 Wallet plan and is kept out of the 熊本熊 2.5% and 6% plans; `全支付・PayPay`, `全盈+PAY・PayPay` and `台新 Pay+・PayPay` count toward the 全支付, 全盈+PAY and 台新 Pay+ plans. These plans count automatically from `wallet_id`, so do not pass `reward_plan_ids` for them.

Scan-pay rule (全盈+PAY, 台新 Pay+, 全支付): set `original_amount`/`original_currency` when the receipt is foreign, and `country_override` (e.g. `JP`) because a TWD bank account would otherwise be treated as domestic.

If a name matches two accounts or none, ask. Do not pick.

## 3. Resolve merchant and category

- `zenbill__list_merchants query=<store name>` (try the Japanese name, then a romanised or Chinese form). Reuse an existing merchant when it is clearly the same store; a designated-store reward plan only counts expenses whose merchant is on its list, so prefer the existing entry over creating a near-duplicate.
- No match → mark the row "新建商家" and create it with `zenbill__create_merchant` only after the user confirms. For an overseas store, set `default_country`.
- Category: use the merchant's default category when it has one; otherwise propose one from `zenbill__list_categories` and show it in the table.

## 4. Check for duplicates

Call `zenbill__find_similar_transactions` with the account, date, and amount (the original foreign amount also works). Rows marked `[by person — read-only]` or `[by agent]` on the same day and amount are probable duplicates: flag the row "可能重複" and default it to not being written.

## 5. Preview reward impact

`zenbill__list_reward_progress account_id=<account>` gives each plan's remaining spend in the plan currency. For each plan the expense would count toward, show remaining spend after this expense = current remaining − this expense converted to the plan currency (minimum 0). For a batch, subtract cumulatively in table order. Label the figures "預估"; they do not deduct refunds.

A plan counts an expense automatically only if its conditions match (location, designated merchants or designated 行動支付 — either one is enough when a plan has both — excluded merchants and excluded 行動支付, minimum single amount). If you cannot tell whether it will count, say "記入後確認" rather than asserting it.

## 6. Confirm, then write

Show one table for the whole batch and wait for the user's reply before any write:

| # | 日期 | 商家 | 金額 | 帳戶 | 行動支付 | 分類 | 計入方案 → 記入後剩餘可刷 | 備註 |
|---|---|---|---|---|---|---|---|---|

Show 行動支付 as「—」when `wallet_id` is left out. Flag in 備註: 新建商家, ≈ 估算, 可能重複, 日期為今天, 手動計入. The user may confirm all, some rows by number, or correct fields; re-show the table after corrections that change amounts or accounts.

After confirmation, for each approved row call `zenbill__create_merchant` if needed, then `zenbill__create_expense` with `date`, `amount`, `account_id`, `merchant_id`, `category_id`, `wallet_id` (when step 2 set one), `note` (item summary), and the foreign or scan-pay fields from step 2.

- Write rows one at a time, in order. A row that fails must not stop the others; collect failures.
- If `create_expense` reports a reward mark FAILED, the expense itself was recorded. Report the failed plan; do not create the expense again.
- Never retry a create after a timeout without first checking `zenbill__find_similar_transactions`.

## 7. Report the result

Reply with: rows written (count and total per account), rows skipped or failed with the reason, and the updated progress of every affected plan as returned by `create_expense` — remaining spend first, then estimated reward against the cap. Call out any plan now at or above 80% and any that is capped (已封頂，超出 X).

To fix a mistake in an expense this agent created, use `zenbill__update_agent_expense` or `zenbill__delete_agent_expense`. A wrong 行動支付 is fixed with `update_agent_expense wallet_id=<id>`; `wallet_id=null` clears it (it was a physical card or cash). Expenses the user entered in the app cannot be changed here; tell the user to edit those in ZenBill.

## Reporting progress

- "哪些快封頂了" / overall → `zenbill__list_reward_progress` with no arguments.
- A specific card → resolve the account as in step 2, then `zenbill__list_reward_progress account_id=<id>`.
- "計入了哪些" / why a number looks wrong → `zenbill__get_reward_plan_progress plan_id=<id> transactions=all`.
- Last period (to compare with a statement) → add `offset=-1`.
- "這幾天/這期回饋率多少" / total reward rate of a card → resolve the account, then `zenbill__get_reward_summary account_id=<id>` (current period by default; `period=previous`, or `from`+`to` for a trip like 2026-11-20～2026-11-26; `scope=overseas` for overseas spending only). Report gross and net rate (net deducts 國外交易服務費) and each plan's contribution.

Lead with remaining spend per plan (剩餘可刷), then estimated reward / cap and the period. Mention "≈" when amounts were currency-converted and note when a plan reports transactions with an undetermined country, since those are not counted until the user sets the country in ZenBill.
