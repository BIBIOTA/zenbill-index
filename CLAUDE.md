# ZenBill 開發指南

**語言:** 繁體中文（zh-TW）。程式碼變數/函式名稱維持英文。

## 專案概覽

ZenBill 是以開發者為導向的自動化記帳系統，核心功能：電子發票自動同步（Playwright 爬蟲）、規則引擎（Regex 商家名稱正規化）、複式簿記（Auto-pay + Double-Entry）。

**技術棧:** Go 1.22+, PostgreSQL 16, Docker, Gin, GORM, Viper, Playwright, Tesseract OCR

> **注意:** `backend/` 是獨立的 Git Repository，有自己的 `.git/` 和 `go.mod`。

## 架構導航

| 目的 | 位置 |
|------|------|
| 查功能需求 / User Story | `SPEC.md §1-2` |
| 查技術架構 / Clean Architecture | `SPEC.md §3` |
| 查發票爬蟲實作細節 | `SPEC.md §4` |
| 查規則引擎設計 | `SPEC.md §5` |
| 查測試案例 | `SPEC.md §6` |
| 查開發進度 / TODO | `SPEC.md §7` 或使用 `check-progress` skill |
| 實作業務邏輯 | `backend/internal/usecase/` |
| 定義資料結構 | `backend/internal/domain/` |
| 實作資料存取 | `backend/internal/repository/` |
| 實作 API 端點 | `backend/internal/delivery/http/` |
| 發票爬蟲套件 | `backend/pkg/einvoice/` |

## 常用指令

所有指令在 `backend/` 目錄下執行。需先設定 CGO flags（加入 `~/.zshrc`）：

```bash
export CGO_CPPFLAGS="-I/opt/homebrew/opt/leptonica/include -I/opt/homebrew/opt/tesseract/include"
export CGO_LDFLAGS="-L/opt/homebrew/opt/leptonica/lib -L/opt/homebrew/opt/tesseract/lib"
```

```bash
# 啟動服務
go run cmd/api/main.go
go run cmd/worker/main.go

# 測試
go test ./internal/domain/... -v          # 單元測試（無需 CGO）
go test ./internal/usecase/... -v         # Usecase 測試（需 CGO）
APP_ENV=test go test ./internal/repository/... -v  # 整合測試（需 DB）
go test ./... -v                          # 全部

# 品質
golangci-lint run
go build ./...

# Docker
docker-compose up -d db pgadmin
docker-compose down

# 手動同步發票（推薦在容器內執行）
docker exec -it zenbill_api /app/manual_sync --days 30

# 打包 APK
./scripts/build-apk.sh           # 正式版
./scripts/build-apk.sh --preview # 測試版（「打包測試版」時使用）
```

## 開發規範

- **Domain layer 禁止 import GORM** 或任何外部框架
- **Regex pattern** 寫入 rule engine 前，必須用 `regex-tester` skill 驗證
- **涉及 `transactions` + `accounts` 同時寫入**，必須使用 DB transaction（ACID）
- **錯誤處理:** 顯式處理所有錯誤，usecase layer 禁止 `panic`
- **環境變數前綴:** `ZENBILL_`（使用 Viper 讀取）
- **Go Module:** `github.com/yukiota/zenbill`

## 4-Phase 開發 SOP

使用 `start-feature` skill 自動執行完整流程；若 skill 無法使用，依下方表格手動執行。

| Phase | 重點 | 硬規則 |
|-------|------|--------|
| 1 情境 | 讀 SPEC.md，建立計畫 | 實作前必須取得使用者確認 |
| 2 實作 | 遵循 Clean Architecture | 每完成一模組執行 lint |
| 3 測試 | 撰寫並執行測試 | 測試失敗不得標記功能完成 |
| 4 收尾 | 更新 TODO，同步文件 | 不可跳過 |

## App 版號規則

push master 後，`scripts/build-apk.sh` 會自動決定版號，**不要手動打 tag**。版號由上一版之後進到 App 的 commit 決定（`app/` repo 加上 root 的 `packages/shared`），所以 commit 類型必須寫對：

| commit | 升級 | 例子 |
|--------|------|------|
| `feat(x)!:` 或內文有 `BREAKING CHANGE:` | 大版號 | 1.4.2 → 2.0.0 |
| 任何一筆 `feat:` | 中版號，小版號歸零 | 1.4.2 → 1.5.0 |
| 只有 `fix`／`refactor`／`chore`／`test`… | 小版號 | 1.4.2 → 1.4.3 |

- **使用者看得到的新功能**才用 `feat`；修 bug、調文案、內部重構都不是 `feat`。
- **`!` 只用在舊版 App 會壞掉的改動**：API 不相容、要求重新登入、本機資料要搬移、大改版。標了就要在 commit 內文說明為什麼。
- commit 標題會直接成為 GitHub Release 的「新功能／修正」清單（該 repo 是 **public**），所以要寫成使用者看得懂的一句話，不能有真實金額、卡號、人名。若沒通過 public-safety 檢查，會改用通用的說明文字。
- 自動判斷不對時，push 時指定：`ZENBILL_RELEASE_BUMP=minor git push github master`（`major|minor|patch`）。
- versionCode = `大版×1,000,000 + 中版×1,000 + 小版`；1.0.x 舊線（到 v1.0.83）沿用舊算法並凍結，下一版從 1.1.0 起。規則實作在 `scripts/lib/app-version.sh`，改了要跑 `scripts/lib/app-version.test.sh`。

## 公開 repo 的資料衛生

root repo（`BIBIOTA/zenbill-index`）是 **public**，連同 git 歷史全世界可讀；而且必須維持 public，因為 APK Release 和 App 內更新都從這裡下載。`backend/`、`frontend/`、`app/` 是 private。

- 寫進 root 的內容一律用**代稱與示意值**：密碼與金鑰寫 `<db-password>`、email 寫 `owner@example.com`、手機寫 `09xxxxxxxx`、卡號寫 `1234 5678 9012 0001`、伴侶叫「Momo」、prod 記錄 ID 寫 `<account-id>`、金額用等比例示意值（保留加減關係）。涵蓋範圍：帳密與 token、手機／條碼／email／身分證／生日、卡號與末四碼、IP 與主機名稱、真實金額／持股／帳本名稱、門市分店。
- **例外：對外公開的服務網域可以寫真名**：`zenbill.bibiota.com`（web）、`zenapi.bibiota.com`（API）、`zenmcp.bibiota.com`（MCP）。這些網域早已公開（APK 內含、git 歷史有），安全靠 OAuth 和白名單，不靠藏網址；讓 agent 讀 README 就能接上比較重要。內網 IP、tailnet 名稱、dev 主機（`<dev-mcp-host>`）、家用主機名稱和 port 仍然要用代稱。
- 用 prod 資料寫的報告（debug report、驗收紀錄）：root 放去識別化版本，開頭註明；含真實數字的完整版放 `backend/docs/plans/`。範例：`openspec/changes/debug-tpass-2-green-transport-column/`。
- 截圖用假資料畫面。hook 不掃圖片，commit 前要親眼確認。
- 帳單 PDF、網頁快照、Gmail metadata 等工作產物放 scratchpad 或 `tmp/`（已 ignore）。
- pre-commit hook `scripts/check-public-safety.sh` 會擋下可疑字串（新 clone 先跑 `--install`）。個人字串清單在 `.public-safety-denylist`，內含真實值，已 gitignore。被擋時改成代稱；確定是誤判才放寬腳本裡的 `ALLOW`，並告知使用者。
- 已經推上去的外洩：先換密碼（刪檔和改寫歷史都追不回已被讀走的值），再用 `git filter-repo` 改寫歷史。force push 加 `--no-verify`，避免 pre-push hook 觸發 prod 部署和 APK 發版。

## 已知坑點

**直寫 transactions 必須同步 accounts.balance**
- `accounts.balance` 是 App 在交易寫入路徑上**逐筆維護的快取欄位**，不是查詢時即時計算
- 直接對 `transactions` 下 SQL（INSERT/UPDATE/DELETE）**不會**連動 `balance`，會造成餘額與交易不一致
- 慣例（以該帳戶為**來源**的交易）：`balance = Σ INCOME − Σ EXPENSE − Σ TRANSFER`
- **轉入款（target_account_id）也會影響餘額**：當別的帳戶對本帳戶做 TRANSFER（`target_account_id = 本帳戶`）時，本帳戶**收到**轉入款，`balance += 該 TRANSFER 金額`。這類交易**不會**出現在本帳戶的 `account_id` 列中。
  - 典型情境：信用卡繳款是「銀行帳戶 → 信用卡」的 TRANSFER，記在銀行帳戶（`account_id=銀行`、`target_account_id=信用卡`）。因此**信用卡的 `balance ≠ Σ INCOME − Σ EXPENSE − Σ TRANSFER`**（只查 `account_id=信用卡` 會少算繳款轉入，看起來「對不起來」屬正常）。
  - 完整公式：`balance = Σ(INCOME) − Σ(EXPENSE) − Σ(account_id=本帳戶 的 TRANSFER) + Σ(target_account_id=本帳戶 的 TRANSFER)`
- **正確做法（擇一）：**
  - 走 App / API 的寫入路徑（會自動更新 balance）
  - 必須直寫 DB 時，於同一 transaction 內手動補 balance 差額：新增/刪除 EXPENSE 時 `balance -= ΔEXPENSE`，INCOME 反向；金額修改取差值
- 差額調整比整個重算安全（不需確知完整公式，只靠各 type 對 balance 的係數）

**CGO 依賴**
- Tesseract OCR 需要 C 函式庫（tesseract + leptonica），必須設定 `CGO_CPPFLAGS` / `CGO_LDFLAGS`
- 未設定時 `go build` 會失敗，錯誤訊息為找不到 header file

**manual_sync 本機執行**
- `backend/configs/config.yaml` 預設 `database.host: db`（Docker 網路名稱）
- 本機直接執行需暫時改為 `localhost`，執行完記得還原

**Playwright OnResponse handler 累積**
- `page.OnResponse()` 的 handler 永遠不會自動清除，每次呼叫都會新增一個
- 舊 handler 寫入已滿的 channel 會 block Playwright event loop → deadlock
- **正確做法:** 單次攔截用 `page.ExpectResponse()`；多次攔截用 `doneChan` pattern 讓舊 handler 失效

**E-Invoice 平台 DOM（日期選擇器）**
- `dp__cell_offset`（非當月日期）是 class 在 `.dp__cell_inner`，**不是** `.dp__calendar_item`
- 正確選擇器：`.dp__cell_inner:not(.dp__cell_offset)`
- 錯誤選擇器：`.dp__calendar_item:not(.dp__cell_offset)`（無法過濾，會點到非當月日期）
- 月份/年份按鈕順序：`.dp__month_year_select` 第一個是月份，第二個是年份
