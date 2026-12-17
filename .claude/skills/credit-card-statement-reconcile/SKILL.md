---
name: credit-card-statement-reconcile
description: Use when reconciling a bank credit card statement line by line against ZenBill transactions — triggers on "對帳", "核對帳單", "比對帳單", "帳單對帳", "statement reconcile", or requests to find missing/incorrect credit card transactions, or to record card cashback/回饋 into ZenBill. Saving only the statement's 應繳總額 (匯入帳單/存帳單) is credit-card-statement-import.
---

# Credit Card Statement Reconciliation

對帳指定銀行、指定月份的信用卡電子帳單與 ZenBill 中該卡的交易紀錄，找出 ZenBill **缺漏**或**金額不符**的帳務，並協助記錄信用卡**回饋**。

## When to Use

- 「幫我對一下這個月永豐幣倍卡的帳單」
- 「核對 X 銀行 N 月信用卡帳單跟 ZenBill 有沒有對上」
- 使用者想知道哪些刷卡 ZenBill 漏記或記錯
- 帳單有現金/點數回饋，要記進 ZenBill

## Overview

核心是「以銀行帳單為真實來源 (source of truth)，找出 ZenBill 的差異」。流程：
信件找帳單 PDF → 由信件內容判定密碼規則 → 問使用者密碼 → 解密並抽取帳單明細 → 查 ZenBill 該卡同期交易 → 比對差異（含行動支付）→ 回饋另外處理 → 問要不要把這期帳單存起來。

## Prerequisites

- `gws` CLI（Gmail 查詢）— 詳見 `yuki-toolkit:gws-reference`
- `pdftotext`（poppler，已安裝）；PDF 解密/抽取也可用 `pdf` skill
- **ZenBill MCP**：讀寫 ZenBill 一律走 MCP 工具，餘額、發票、共同支出的連動都由後端處理，和 App 一樣。開始前確認授權含這三個權限：`transaction:read`（查看交易）、`transaction:reconcile`（改刪你記的交易）、`statement:write`（存／刪信用卡帳單）。工具不在、回 401 或 `insufficient_scope` 就停下來，告訴使用者重新授權 ZenBill 並勾選這幾項：Claude Code 用 `/mcp`，OpenClaw 用 `openclaw mcp login zenbill`。授權好之前不要繼續。

## Workflow

```
1. 確認銀行 + 卡別 + 對帳月份（向使用者問清楚）
2. gws 搜信箱 → 找到該銀行該月帳單信件（確認是「信用卡帳單」而非「銀行帳單」）
3. 讀信件內文 → 判定 PDF 密碼規則（信件通常會寫明）
4. 向使用者詢問密碼（或構成密碼所需資料），切勿自行猜測
5. 下載 + 解密 PDF → pdftotext 抽出帳單明細（日期/金額/商家）
6. 查 ZenBill：該卡這一期的交易（list_transactions）
7. 比對：列出「ZenBill 缺漏」「金額/日期不符」的項目，以及行動支付要修正／可能不被認列加碼的項目
8. 若帳單有回饋 → 詢問使用者要如何記入 ZenBill，再記錄
9. 問使用者要不要把這期帳單存起來（save_statements）
```

### Step 1 — 鎖定卡片

ZenBill 一張卡 = 一個 `CREDIT` 帳戶；多幣別的卡（幣倍卡、熊本熊卡）每個幣別各一個帳戶。用 `list_accounts` 找出卡名相符、幣別相符的那一列，記下 `account_id` 和結帳日（`closes day N`）。完成條件：鎖定唯一一個 `account_id`；有多個候選就問使用者。

### Step 2–5 — 取得帳單文字

照 [`fetch-statement.md`](fetch-statement.md) 的 A–D 做：找信（**先確認是信用卡帳單，不是銀行帳單**）→ 從信件讀密碼規則 → **向使用者要密碼，絕不猜** → `pdftotext -upw … -layout` 抽文字。完成條件寫在該檔開頭。
抽出後整理成結構化清單：`{date, amount, merchant, wallet}`。`wallet` 是明細上看得出的支付名稱（見 Step 7「行動支付」），看不出就留空。

### Step 6 — 查 ZenBill 同期交易

`list_transactions(account_id, cycle_end)`：`cycle_end` 是這期的結帳日（`closes day N` 那天）。列出的就是 App 帳戶頁的「本期」，已經處理好「延到下期」。每筆標了行動支付（`via …`）、`[發票]`、`[共同支出〈帳本〉]`、`[延到下期]`，最後有各類型的合計。需要某一筆的完整資料（權益判定、共同支出是否結清）時用 `get_transaction`。

> 帳單明細對的是 `EXPENSE`（和回饋 `INCOME`）。`TRANSFER 轉入` 是繳款，不在帳單明細裡，比對時排除。

### Step 7 — 比對與輸出

以帳單為基準逐筆比對 ZenBill：

| 狀況 | 判定 |
|------|------|
| 帳單有、ZenBill 無 | **缺漏**（ZenBill 漏記） |
| 兩邊都有、金額不符 | **金額錯誤**（列出兩邊數字） |
| 兩邊都有、日期差 1~2 天 | 多半是交易日 vs 入帳日，視為相符（標註即可） |
| ZenBill 有、帳單無 | 提醒使用者（可能是其他卡 / 重複記 / 退刷 / 全額點數折抵，例如台新 Pay+ 用台新 Point 付清，帳單不會出現） |

比對用「金額 + 日期相近 + 商家相似」做模糊配對，不要只靠完全相等。輸出一份清單讓使用者一眼看出要補哪幾筆。

#### 行動支付

配對成功的每一筆，再比一次行動支付。帳單上的支付名稱是銀行實際認定的付款方式，以它為準。

**辨識支付名稱**（依銀行而異，遇到新寫法就補進這張表）：

| 帳單明細寫法 | 行動支付 |
|------|------|
| 含 `Apple Pay`（永豐等） | Apple Pay |
| 含 `Samsung Pay`（永豐等） | Samsung Pay |
| 含 `Google Pay`，或商家名稱前綴 `G-` | Google Pay |
| 含 `Garmin Pay` | Garmin Pay |
| 含 `ＴＳ＊台新ＰＡＹ`（台新，全形，如 `全家－ＴＳ＊台新ＰＡＹ`） | 台新 Pay+ |
| `台新電子支付TAIPEI`（台新；海外用台新 Pay+ 掃 PayPay 時，明細不印店名、只印這串） | 台新 Pay+（ZenBill 多半記成組合項目「台新 Pay+・PayPay」，視為相符，不用改） |
| 商家名稱前綴 `S-`（永豐，如 `S- ＰＣＨＯＭＥ１`） | Samsung Pay |
| 前綴 `MF-`（永豐） | **不是**行動支付，不處理 |
| 前綴 `連加＊`（玉山、永豐等，如 `連加＊拉亞漢堡`、`連加＊ＬＩＮＥＰＡＹ＊…`） | LINE Pay |
| 前綴 `全支付—`（玉山，如 `全支付—全聯`） | 全支付 |
| 商家名稱**後綴**單一字母（中信，如 `統一時代百貨台北店Ｓ`）：A＝Apple Pay、G＝Google Pay、H＝Hami Pay、S＝Samsung Pay、T＝台灣行動支付、M＝Garmin Pay、F＝Google Pay SE、Q＝中信錢包（帳單附註有代號表） | 依代號 |
| `愛金卡－統一超商實體門`（中信 Uniopen） | icash Pay（推斷；中信代號表沒有 icash Pay） |

**判定**：

| 狀況 | 處理 |
|------|------|
| 明細有支付名稱，ZenBill 的行動支付是空的或不同 | 列入「行動支付修正」清單，確認後**填上或改成**帳單上的那一個 |
| 明細沒有支付名稱，ZenBill 交易填的行動支付是**加碼用的**（見下方） | 提醒使用者：「**銀行可能不認這筆加碼**」。行動支付保持原樣，清不清由使用者決定 |
| 明細沒有支付名稱，ZenBill 填的行動支付不在任何加碼方案裡 | 不處理 |

> 第二列只在**這家銀行的帳單會印支付名稱**時才有意義（本期至少有一筆看得出支付名稱，或使用者確認過這家會印）。銀行本來就不印的話，每筆都會沒有名稱，不要整批提醒。

「加碼用的行動支付」= `list_reward_plans` 裡套用這張卡的方案所指定的行動支付。

#### 修正寫入

先把要改的項目列成清單給使用者確認，再逐項寫：

| 要修正的 | 工具 |
|---|---|
| ZenBill 漏記 | `create_expense` |
| 金額、日期、商家、分類、行動支付不符 | `update_transaction`（只帶要改的欄位；行動支付 id 從 `list_wallets` 用名稱找，找不到就停下來問） |
| 消費日在結帳日前、銀行算到下一期（或反過來） | `set_billing_deferred` |
| 重複記帳或不該在這張卡的 | `delete_transaction` |

- **改日期**：`update_transaction` 不會清「延到下期」；回覆提醒這筆仍是延到下期時，看要不要用 `set_billing_deferred(false)` 清掉。
- **改共同支出那筆的金額**：分帳金額不會跟著變，寫之前告訴使用者。
- **刪除**：有連帶影響時（刪掉共同支出並通知對方、發票不再對應交易等），第一次呼叫不會寫入，回 `confirmation_required` 和影響清單。把每一項原樣轉述給使用者，使用者明確同意後才帶 `confirm: <impact_hash>` 再呼叫一次。刪重複交易時，留下有連到發票或共同支出的那筆。
- 類型、轉帳對方帳戶、綁定發票改不了（403），請使用者到 App 改。

### Step 8 — 信用卡回饋處理

帳單若列出當期「現金回饋 / 點數折抵 / 紅利」：**不要自動記帳**，先問使用者要怎麼記。常見選項提供給使用者選：
- 記為該卡的一筆 `INCOME`（收入）
- 折抵在當期某筆消費上（降低該筆金額）
- 不記（僅追蹤點數，不入帳）

依使用者選擇：記成收入用 `create_card_income`（分類用 `list_categories(include_income: true)` 裡的收入分類，例如「信用卡回饋」）；折抵在某筆消費上用 `update_transaction` 改那筆金額。寫之前覆述金額、日期、帳戶給使用者確認。

### Step 9 — 存成帳單

對帳結束後問使用者：「要不要把這期帳單存起來？」（存了之後，總覽和帳戶頁的應繳就會以帳單為準。）
同意 → 用手上已解密的帳單文字，照 `.claude/skills/credit-card-statement-import/SKILL.md` 的 Step 3–7 做（抽欄位 → 算 `cycle_end` → 列表確認 → `save_statements` → 看差額），不必重新找信或問密碼。
不同意 → 結束。

## Quick Reference

| 需求 | 指令 |
|------|------|
| 找信用卡帳戶 | `list_accounts` |
| 搜帳單信件 | `gws gmail ... messages list -q "..."` |
| 找信／密碼／解密 | [`fetch-statement.md`](fetch-statement.md) |
| 查同期交易 | `list_transactions(account_id, cycle_end)` |
| 加碼用的行動支付 | `list_reward_plans` |
| 修正交易 | Step 7「修正寫入」 |

## Common Mistakes

- **自己猜密碼** → 一律讀信件規則 + 問使用者。
- **把繳款當成消費比對** → 只比 `EXPENSE`，排除 `TRANSFER 轉入`。
- **用日期完全相等比對** → 交易日 ≠ 入帳日，會誤判缺漏；用 ±2 天容差。
- **自動記錄回饋** → 必須先問使用者記法。
- **使用者沒同意就帶 `confirm` 重送刪除** → 影響清單一定先給使用者看。
- **密碼寫進檔案/log** → 只在當下指令使用，不落地。
- **帳單沒印支付名稱就清空行動支付** → 只提醒「銀行可能不認這筆加碼」，清不清由使用者決定。
- **把 PayPay 當成行動支付** → PayPay 是商家端的收款工具；用哪個錢包掃的才是行動支付（「全支付・PayPay」等組合項目）。
- **跨卡混淆** → 一定先鎖定唯一 `account_id`（卡名＋幣別）再查交易。
- **把銀行帳單當信用卡帳單** → 銀行寄的「電子對帳單」可能是存款帳戶對帳單；先確認主旨／PDF 內容是信用卡明細（交易日／入帳日／應繳金額），再對到 `CREDIT` 帳戶。整合型 PDF 還要先抓出信用卡區塊。
