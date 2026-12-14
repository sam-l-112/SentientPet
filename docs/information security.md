# 資訊安全修補架構說明（PT-01～PT-09）

本文件依你提供的原始稽核報告整理 PT-01～PT-09，並以目前專案程式碼核對實作。

> 原始報告是 `reverify_2026-12-12/report_after_fix.md` 的修補後結果。
> 報告中的「修補後」代表稽核時的部署結果；本文件另外標示目前 repository 是否有對應設定。

## 1. 修補總覽

| PT | 原始發現 | 修補後結果 | 目前判定 |
|---|---|---|---|
| PT-01 | 未啟用 HTTPS | HTTPS 已啟用、HSTS 已加；仍為自簽憑證、無 SAN、HTTP 回 400 非 301 | 🟡 部分修復 |
| PT-02 | 登入無鎖定 | 3 次後回 429 + Retry-After；報告時視窗約 15 秒 | 🟡 目前程式已改為 15 分鐘鎖定 |
| PT-03 | JWT 存 localStorage | 報告仍相同 | 🔴 仍存在 |
| PT-04 | 時間差列舉帳號 | 0.28s vs 0.28s | ✅ 已修復 |
| PT-05 | 錯誤頁洩漏堆疊 | 400，固定請求格式錯誤訊息 | ✅ 已修復 |
| PT-06 | register 掛起 | 400，約 0.026s | ✅ 已修復 |
| PT-07 | 安全標頭不足 | HSTS、XCTO、Referrer、Permissions 四項齊全 | ✅ 實際 my-app 已具備；repo 設定未同步 |
| PT-08 | CSP 缺 form-action／重複標頭 | 已補 form-action、upgrade-insecure-requests、report-uri | 🟡 實際 my-app 已具備；repo 設定未同步 |
| PT-09 | SPA catch-all 回 200 | nginx 正確回 404 | ✅ 實際 my-app 已區分 SPA route 與資源 404；repo 設定未同步 |

---

## 2. 架構位置

### 前端

目前專案有兩套前端：

- `frontend-react/`：React + Vite
- `frontend/`：舊版 static frontend

兩套目前都仍有 localStorage 的 token／user 流程；PT-03 尚未修復。

### 後端

Node.js / Express 負責：

- 登入、註冊
- 密碼驗證
- 登入失敗鎖定
- JWT 驗證
- API 認證 middleware
- 錯誤格式化

主要位置：

- [authController.js](../backend/controllers/authController.js)
- [authPassword.js](../backend/services/authPassword.js)
- [loginAttemptLimiter.js](../backend/services/loginAttemptLimiter.js)
- [loginAttemptLock.js](../backend/middleware/loginAttemptLock.js)
- [server.js](../backend/server.js)

### Nginx／TLS

Nginx負責：

- 前端 static SPA
- `/api/` 反向代理到 Node.js
- HTTPS / TLS
- HSTS 與其他安全標頭
- CSP
- 未知路徑的 404／SPA routing 行為

目前 repository 的 Nginx 範例設定與實際 `/etc/nginx/sites-enabled/my-app` 有差異。
實際 `my-app` 已使用 HTTPS 與安全標頭；repository 的範例設定尚未同步。

---

## 3. PT-01：HTTPS 與 HSTS

### 原始問題

- HTTP 明文傳輸
- 沒有 TLS

### 報告修補結果

- HTTPS 已啟用
- HSTS 已加入
- 仍是部分修復：
  - 自簽憑證
  - 憑證無 SAN
  - HTTP 連線回 400，不是預期的 301

### 架構說明

HTTPS 需要在 Nginx 或前方 load balancer 結束 TLS，後再把請求代理到 Node.js。

```text
瀏覽器
  -> HTTPS :443
  -> Nginx TLS 結束
  -> HTTP /api/ -> Node.js
```

### 實際 my-app 與 repo 狀態

實際 `/etc/nginx/sites-enabled/my-app` 已設定：

```nginx
listen 443 ssl;
ssl_certificate /etc/nginx/ssl/nginx-selfsigned.crt;
ssl_certificate_key /etc/nginx/ssl/nginx-selfsigned.key;
```

並已加入 HSTS。此設定與原始報告的 HTTPS／HSTS 修復一致。

[`infra/nginx/conf.d/app.conf`](../infra/nginx/conf.d/app.conf) 與 [`infra/nginx/default.conf`](../infra/nginx/default.conf) 目前仍只有 `listen 80`，沒有完整 SSL 設定。

因此：

- 實際部署端已啟用 HTTPS。
- repository 的範例設定尚未同步實際 `my-app`。
- HTTP→HTTPS redirect 尚未在實際 `my-app` 中看到；目前只有 `listen 443 ssl`。
- 正式環境仍應使用可信憑證、正確 SAN，並把 HTTP 導向 HTTPS。

### 建議驗證

- `curl -I http://...` 應回 301 或 308。
- `curl -I https://...` 應含 `Strict-Transport-Security`。
- 憑證 SAN 必須包含實際網域／IP。
- 不應使用未受信任的自簽憑證作正式環境。

---

## 4. PT-02：登入爆破鎖定

### 原始問題

- 登入沒有失敗次數限制
- 可以持續嘗試密碼

### 報告修補結果

- 連續 3 次失敗後回 `429`
- 回應包含 `Retry-After`
- 報告測試時鎖定視窗約 15 秒

### 目前程式狀態

目前 `backend/services/loginAttemptLimiter.js` 已改為：

```js
const MAX_FAILURES = 3
const LOCKOUT_MS = 15 * 60 * 1000
```

因此目前實作是：

- 連續 3 次失敗後鎖定 15 分鐘
- 帳號與來源 IP 分別計算
- 被鎖定時回傳 429 與 Retry-After
- 成功登入後清除該帳號失敗計數

### 資料流

```text
POST /api/auth/login
  -> loginAttemptLock
  -> 檢查帳號／IP lockout
  -> 未鎖定：進入密碼驗證
  -> 驗證失敗：recordFailure()
  -> 第三次失敗：鎖定 15 分鐘
  -> 再次請求：429 + Retry-After
```

### 儲存方式

目前使用 MariaDB `login_attempts`，不是 Redis。

相關檔案：

- [loginAttemptLimiter.js](../backend/services/loginAttemptLimiter.js)
- [loginAttemptLock.js](../backend/middleware/loginAttemptLock.js)
- [001_login_attempts.sql](../backend/migrations/001_login_attempts.sql)

### 注意事項

- 帳號與 IP 都會鎖定；同一 IP 可能影響其他帳號。
- 反向代理後需正確設定 `TRUST_PROXY_HOPS`，否則可能把代理 IP 當成來源。
- 報告中的 15 秒是早期結果；目前程式已改為 15 分鐘。

---

## 5. PT-03：JWT localStorage 問題

### 原始問題

- JWT 透過 `localStorage.setItem("token")` 儲存
- XSS 可讀取 token

### 報告修補結果

- 報告仍為「仍存在」
- 風險不變

### 目前程式狀態

目前 React 前端仍有：

- `localStorage.setItem("token", ...)`
- `localStorage.setItem("user", ...)`
- request interceptor 從 localStorage 讀取 token
- 啟動時由 localStorage 判斷登入狀態

相關位置：

- [api.js](../frontend-react/src/lib/api.js)
- [AuthCard.jsx](../frontend-react/src/components/AuthCard.jsx)
- [App.jsx](../frontend-react/src/App.jsx)
- [login.js](../frontend/js/login.js)
- [chat.js](../frontend/js/chat.js)

### 後端現況

後端已具備 HttpOnly Cookie 架構：

- `__Host-access`
- `__Host-refresh`
- `HttpOnly`
- `Secure`
- `SameSite=Strict`

但前端尚未接上 Cookie 流程，因此目前存在「後端已支援、前端仍使用 localStorage」的斷層。

### 目標架構

```text
登入
  -> POST /api/auth/login
  -> 後端 Set-Cookie（HttpOnly）
  -> 前端不保存 token／user

頁面載入
  -> GET /api/auth/me
  -> 401：POST /api/auth/refresh
  -> refresh 成功：重試 /me
  -> refresh 失敗：導向登入頁
```

前端應設定 Axios `withCredentials: true`，並移除 Bearer token interceptor。

---

## 6. PT-04：時間差列舉帳號

### 原始問題

- 帳號存在與不存在的 bcrypt 時間不同
- 攻擊者可藉由時間差判斷帳號是否存在

### 報告修補結果

- 0.19s vs 0.011s
- 修補後 0.28s vs 0.28s

### 目前實作

[authPassword.js](../backend/services/authPassword.js)：

- 帳號不存在時仍執行 bcrypt
- 使用 dummy hash
- 同時執行兩次 bcrypt
- cost-10／cost-12 帳號使用 padding hash 平衡工作量

```text
帳號存在
  -> bcrypt.compare(password, storedHash)
  -> bcrypt.compare(password, paddingHash)

帳號不存在
  -> bcrypt.compare(password, dummyHash)
  -> bcrypt.compare(password, paddingHash)
```

這能降低帳號存在與不存在的時間差。

### 限制

時間 padding 不能完全消除所有網路、DB 或 CPU 差異；登入錯誤訊息也應保持一致，避免直接區分帳號不存在與密碼錯誤。

---

## 7. PT-05：錯誤頁洩漏堆疊

### 原始問題

- 錯誤頁洩漏 `/home/prometheus/...` 等伺服器路徑

### 報告修補結果

- 回傳 `400`
- 固定訊息：`{"message":"請求格式錯誤"}`

### 目前實作

[server.js](../backend/server.js) 的 error middleware 判斷：

```js
if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
        success: false,
        message: '請求格式錯誤',
    })
}
```

一般未處理錯誤回傳固定 `500` 訊息，不回傳 stack 或檔案路徑。

### 安全邊界

- 外部回應不能洩漏 stack、absolute path、SQL、secret。
- 詳細錯誤仍可寫入後端 log，供維運調查。
- `console.error` 可保留詳細資訊，但不能直接回傳給 client。

---

## 8. PT-06：register 掛起

### 原始問題

- register 在特定輸入下長時間無回應
- 12–25 秒無回應

### 報告修補結果

- 400
- 約 0.026 秒

### 目前實作

`authController.register` 在資料庫操作前先驗證：

- password 必須是字串且至少 8 字元
- username、email 必須存在且非空

不合法輸入會立即回 400，不進入資料庫查詢或 bcrypt。

### 資料流

```text
POST /api/auth/register
  -> 驗證 password / username / email
  -> 不合法：400
  -> 合法：查 username／email
  -> bcrypt hash
  -> 建立 user
```

### 限制

目前沒有明確的 request timeout 或 DB timeout；這項修復主要改善無效輸入的快速拒絕。正式環境仍應監控慢查詢與 DB 連線逾時。

---

## 9. PT-07：安全標頭

### 原始問題

- 缺少 HSTS、X-Content-Type-Options、Referrer-Policy、Permissions-Policy

### 報告修補結果

- 四項標頭齊全

### 報告所指標頭

- `Strict-Transport-Security`
- `X-Content-Type-Options`
- `Referrer-Policy`
- `Permissions-Policy`

### 實際 my-app 與 repo 狀態

實際 `/etc/nginx/sites-enabled/my-app` 已設定：

```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
```

因此本項應判定為：

- **實際部署端已具備四項安全標頭**
- **目前 repository 的範例設定尚未保存對應設定**

若正式部署需要可重現，應把標頭加入 Nginx 設定並納入版本控制。

---

## 10. PT-08：CSP

### 原始問題

- CSP 缺少 `form-action`
- 錯誤頁出現重複 CSP

### 報告修補結果

- 補上 `form-action`
- 補上 `upgrade-insecure-requests`
- 補上 `report-uri`
- 重複 CSP 已處理

### 實際 my-app 與 repo 狀態

實際 `/etc/nginx/sites-enabled/my-app` 已設定一個 CSP：

```nginx
set $csp "default-src 'self'; ... form-action 'self'; ... upgrade-insecure-requests; report-uri /api/csp-report;";
add_header Content-Security-Policy $csp always;
```

它包含：

- `form-action 'self'`
- `upgrade-insecure-requests`
- `report-uri /api/csp-report`

目前 repository 的範例設定沒有 CSP，因此：

- 實際部署端已具備 CSP
- repository 尚未保存對應設定
- 仍應確認 `/api/csp-report` 是否真的接收或記錄 CSP violation

### 應保留的驗證

- 只產生一個 CSP header
- `form-action 'self'`
- `upgrade-insecure-requests`
- `report-uri` 指向可監控的端點
- CSP 不應阻擋合法 CDN、font 或 script

---

## 11. PT-09：SPA catch-all 與 404

### 原始問題

- SPA catch-all 對所有路徑回 200
- 未知路徑被錯誤當成頁面

### 報告修補結果

- nginx 正確回 404

### 實際 my-app 與 repo 狀態

實際 `/etc/nginx/sites-enabled/my-app` 使用：

```nginx
location / {
    try_files $uri @spa_fallback;
}

location @spa_fallback {
    if ($uri ~* \.[a-zA-Z0-9]+$) {
        return 404;
    }
    if ($http_accept !~* "text/html") {
        return 404;
    }
    try_files /index.html =404;
}
```

此設定會：

- 靜態檔存在時直接提供
- 有副檔名但不存在時回 404
- 非 HTML 請求回 404
- HTML SPA route fallback 到 `index.html`
- 最終找不到時回 404

repository 的兩份範例設定仍包含：

```nginx
try_files $uri $uri/ /index.html;
```

這種設定會把不存在的路徑 fallback 到 `index.html`，並可能回 200。

因此：

- 實際部署端已區分 SPA route 與資源 404。
- repository 的範例設定仍是單純 SPA catch-all，尚未同步實際設定。

若正式部署需要未知路徑回 404，應區分：

- 已知 SPA client route：fallback 到 `index.html`
- 靜態資產不存在：回 404
- `/api/` 未知路徑：由後端回 404

不能只用一條全域 catch-all 同時處理所有路徑。

---

## 12. 原始報告與目前 repo 的差異

目前可以確認：

- PT-02：目前程式已從報告的 15 秒改為 15 分鐘。
- PT-03：目前仍使用 localStorage，尚未修復。
- PT-04：bcrypt timing padding 已實作。
- PT-05：JSON parse 錯誤固定回 400。
- PT-06：register 先驗證輸入。

目前實際 `/etc/nginx/sites-enabled/my-app` 已確認：

- PT-01 的 HTTPS／HSTS
- PT-07 的四項安全標頭
- PT-08 的 CSP
- PT-09 的 SPA route／資源 404 分流

但 repository 的 Nginx 範例設定尚未同步這些實際設定。

---

## 13. 建議的驗證順序

1. 將實際 `/etc/nginx/sites-enabled/my-app` 的完整設定納入 repository。
2. 以 `curl -I` 驗證 HTTP→HTTPS、HSTS、安全標頭與 CSP。
3. 以瀏覽器測試 HTTPS 憑證 SAN、self-signed warning。
4. 測試連續 3 次錯誤密碼後的 429 與 Retry-After。
5. 將 PT-03 的 localStorage token／user 改為 HttpOnly Cookie。
6. 重新測試 `/api/auth/me`、refresh、logout 與 401 flow。
7. 修正 Nginx route rule，讓未知頁面回 404，合法 SPA route 仍可載入。
8. 將部署端 Nginx 設定納入 repository，避免稽核結果與版本控制不一致。
