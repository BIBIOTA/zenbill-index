# Security

`@zenbill/mcp-server` 的程式碼是公開的。這份文件說明它的安全模型、它對 token 做什麼和不做什麼，以及怎麼回報問題。

## 原則：安全性不依賴程式碼保密

這個 package 假設攻擊者讀得到每一行程式碼，也可能自己架一份改過的版本。因此：

- **所有閘門都在 private 的 ZenBill backend。** OAuth Authorization Server、token 驗證（是否有效、是否過期、audience 是否等於這個 MCP 的 resource）、scope 判斷（`AgentScopePolicy`）、永遠不開放給 agent 的路由黑名單、「agent 只能新增支出、只能改刪自己建的交易」等規則，全部由 backend 強制執行。
- 這個 server 少給哪些工具、哪些參數，只是縱深防禦。即使有人繞過它、直接拿 token 打 API，能做的事也完全一樣。
- 這裡沒有簽章金鑰、client secret、資料庫連線或任何共用憑證。access token 是 opaque 字串，這個 server 無法也不會自己驗證它。

## 這個 server 對 token 做什麼

**會：**

- 從每個 HTTP 請求的 `Authorization: Bearer <token>` 取出 token，只用在**同一個請求**的 API 呼叫上。每個請求各自建立 MCP server、transport 和 API client，請求結束就丟掉。
- 把 token 原樣轉給 ZenBill API。這是 MCP 規格允許的形狀：token 本來就是發給這個 MCP resource（audience），API 和 MCP 屬於同一個信任域，backend 會驗 audience。
- backend 拒絕 token（401）時，回 HTTP 401 和 `WWW-Authenticate`，讓 client 重新授權。

**不會：**

- 不把 token 寫進 log、檔案、資料庫、快取或環境變數；錯誤 log 會先把 token 替換成 `[redacted]`。
- 不在請求之間共用 token，也沒有 session。
- 不把 token 送到 `ZENBILL_API_URL` 以外的地方。
- 不接受 query string 或 body 裡的 token（`bearer_methods_supported` 只有 `header`）。
- 不自己判斷 scope：scope 不足時轉述 backend 的 `missing required scope`，標成 `insufficient_scope`。

## 威脅模型

| 威脅 | 對策（在哪裡） |
|---|---|
| **Token 外洩**（log、設定檔、第三方 proxy） | access token 1 小時過期；refresh token 每用一次就換新，舊的被重用時整個授權作廢並通知使用者；使用者可在 web／App 隨時撤銷（backend）。這個 server 不落地、不寫 log（本 package）。只走 HTTPS（部署）。 |
| **Consent 釣魚**（誘騙使用者授權惡意 client） | consent 頁每次都要求重新登入、大字顯示 redirect 網域、陌生 client 警示、寫入權限二次確認、可逐項取消 scope；授權成功後推播通知並附撤銷連結；登入限 email 白名單（backend + web）。 |
| **DCR 濫用**（大量註冊 client、冒用名稱） | 註冊本身拿不到任何權限；註冊有 rate limit；30 天沒有授權的 client 會被清掉；只接受 public client + PKCE S256；`redirect_uri` 只接受 https 或 loopback，且授權時必須完全相符（backend）。 |
| **SSRF via client metadata**（Client ID Metadata Document 的 URL 指向內網） | 抓 metadata 有 timeout 與大小上限、不跟 redirect 到私有 IP，metadata 裡的 `client_id` 必須等於該 URL（backend）。這個 server 本身不抓任何 client 提供的 URL。 |
| **Token 被拿去打別的服務**（confused deputy） | backend 只接受 audience 等於 MCP resource 的 OAuth token，且只放行 agent 白名單路由（backend）。 |
| **瀏覽器跨站／DNS rebinding 打 `/mcp`** | 不在允許清單的 `Origin` 一律 403；dev 預設只綁 `127.0.0.1`（本 package）。 |

## 回報安全問題

請在這個 repository 開一則 **private GitHub security advisory**（Security → Advisories → Report a vulnerability），不要開公開 issue。請附上重現步驟與影響範圍；不要在回報裡貼真實的 token 或個人資料。
