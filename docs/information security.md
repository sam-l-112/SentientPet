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

## 2.1 後端驗證機制詳解（只談後端）

本節只說明後端如何驗證登入、Cookie、JWT、refresh token 與 database session。

### 2.1.1 兩種憑證的角色

後端不是只使用一種 JWT：

| 憑證 | 內容 | 用途 | 有效期 |
|---|---|---|---|
| Access Token | JWT | 驗證一般 protected API | 15 分鐘 |
| Refresh Token | `sessionId.refreshSecret` | 取得新的 access／refresh Cookie | 1 天 |

Access Token 是 JWT，放在 `__Host-access` Cookie。

Refresh Token 是不透明的隨機字串，格式為：

```text
<sessionId>.<refreshSecret>
```

其中：

- `sessionId` 是 UUID v4
- `refreshSecret` 是 32 bytes random，經 base64url 編碼
- 後端只保存 refresh secret 的 SHA-256 hash，不保存明文 secret

相關檔案：

- [authTokens.js](../backend/services/authTokens.js)
- [authController.js](../backend/controllers/authController.js)
- [authSessionService.js](../backend/services/authSessionService.js)

### 2.1.2 Cookie 如何建立與讀取

後端沒有使用 cookie-parser，而是直接解析原始 `Cookie` header。

`readCookie(req, name)` 會：

1. 讀取 `req.headers.cookie`
2. 以 `;` 分割
3. 找出指定 Cookie 名稱
4. 若同名 Cookie 出現兩次，回傳 `null`
5. 若只有一個，取出其值

因此重複 Cookie 名稱會被拒絕，避免多個值造成驗證歧義。

Cookie 選項：

```js
{
  httpOnly: true,
  secure: true,
  sameSite: 'strict',
  path: '/'
}
```

額外用途：

- `HttpOnly`：JavaScript 無法直接讀取 Cookie
- `Secure`：只應透過 HTTPS 傳送
- `SameSite=Strict`：限制跨站請求攜帶 Cookie
- `Path=/`：整個網站都可使用
- 沒有 `Domain`：符合 `__Host-` Cookie 的要求

Cookie 名稱：

- `__Host-access`
- `__Host-refresh`

`__Host-` prefix 要求：

- Secure
- 沒有 Domain
- Path 為 `/`

實際部署必須使用 HTTPS，否則瀏覽器不會接受或送出 Secure Cookie。

### 2.1.3 Access JWT 的簽發

登入成功後，後端建立一個新 session：

```text
sessionId = randomUUID()
refreshSecret = randomBytes(32)
accessJWT = signAccessToken(user, sessionId)
refreshToken = sessionId.refreshSecret
```

Access JWT 的 payload 包含：

- `user_id`
- `username`
- `sid`：auth session id
- `jti`：每次簽發的新 UUID
- `token_use = "access"`
- `sub`：字串格式的 user_id
- `iat`／`exp`：由 jsonwebtoken 自動產生

簽發時使用：

- 演算法：HS256
- issuer：`sentient-pet-api`
- audience：`sentient-pet-web`
- 有效期：15 分鐘

啟動時會檢查：

- `JWT_ACCESS_SECRET` 或舊的 `JWT_SECRET`
- secret 至少 32 bytes

若設定不符合，後端啟動時會停止。

### 2.1.4 Access JWT 的驗證順序

受保護的 API 會先經過 `authMiddleware`。

驗證順序：

1. 若是 POST／PUT／DELETE 等非安全方法，檢查 Origin 是否符合 `AUTH_ORIGIN`
2. 從 `__Host-access` Cookie 讀取 token
3. 若沒有 Cookie，回 401
4. 使用 `JWT_ACCESS_SECRET` 驗證 signature
5. 限定演算法只能是 HS256
6. 驗證 issuer、audience 與 exp
7. 驗證自訂 claims：
   - `token_use` 必須是 `access`
   - `user_id` 必須是正整數
   - `sid` 必須符合 UUID v4 格式
   - `jti` 必須是字串
   - `sub` 必須等於字串格式的 `user_id`
8. 查詢 `auth_sessions`
9. 確認 session 未撤銷且未過期
10. 確認 session 的 user_id 與 JWT 的 user_id 相同
11. 驗證成功後，把 decoded JWT 放進 `req.user`
12. 執行下一個 controller

這代表目前的 JWT 不只是 stateless JWT；後端每次還會查 `auth_sessions`。

### 2.1.5 Database session 驗證

`auth_sessions` 的關鍵欄位：

- `session_id`
- `user_id`
- `refresh_token_hash`
- `expires_at`
- `rotated_at`
- `revoked_at`

Access middleware 的 session 查詢：

```sql
SELECT session_id
FROM auth_sessions
WHERE session_id = ?
  AND user_id = ?
  AND revoked_at IS NULL
  AND expires_at > UTC_TIMESTAMP()
LIMIT 1
```

因此以下情況會讓 access JWT 驗證失敗：

- session 已被 logout 撤銷
- session 已過期
- JWT 的 `sid` 與 `user_id` 不一致
- session 已不存在

`jti` 是每次簽發的識別值，但目前沒有以 jti 為 key 的 blacklist。
後端的撤銷單位是 `sid`／session，而不是單一 access JWT。

### 2.1.6 `/api/auth/me`

`GET /api/auth/me` 的流程：

```text
GET /api/auth/me
  -> authMiddleware
  -> 驗證 __Host-access JWT
  -> 驗證 auth_sessions
  -> authController.me
  -> 依 req.user.user_id 查 users
  -> 回傳 user
```

若 user 已被刪除或不存在，`/me` 回 401。

`/me` 是目前後端判斷登入狀態的入口；它不是單純解碼 JWT，還會確認資料庫 session 與 user 是否仍存在。

### 2.1.7 Refresh Token 驗證與輪替

`POST /api/auth/refresh` 不使用 access JWT，而是使用 refresh Cookie。

驗證流程：

1. 從 `__Host-refresh` Cookie 讀取 refresh token
2. `parseRefreshToken()` 驗證格式：
   - 必須是 `sessionId.secret`
   - sessionId 必須是 UUID v4
   - secret 必須符合 base64url 長度
3. 查詢有效 session 與 user
4. 建立新的 refresh secret
5. 使用 DB transaction 取得 session row
6. 使用 `FOR UPDATE` 鎖住該 row
7. 比對：
   - DB 保存的 `refresh_token_hash`
   - 本次 presented refresh secret 的 SHA-256 hash
8. 使用 `crypto.timingSafeEqual()` 比對 hash
9. 比對成功：
   - 更新 DB 的 refresh hash
   - 記錄 `rotated_at`
   - 發出新的 access／refresh Cookie
10. 比對失敗：
   - 撤銷整個 session
   - 清除兩個 auth Cookie
   - 回 401

### 2.1.8 Refresh 重用偵測

Refresh rotation 的核心是：

- 每次 refresh 都產生新的 refresh secret
- 舊 refresh secret 不再匹配 DB
- 若舊 secret 再被使用，視為重用
- 重用時撤銷整個 session

資料庫 transaction 使用 `FOR UPDATE`，避免同一 session 兩個請求同時輪替。

若 refresh token 已被使用或與 DB hash 不一致：

```text
status = "reused"
  -> revokeSession(sessionId)
  -> clearAuthCookies()
  -> 401
```

這能偵測 refresh token 重用；若同一 session 同時收到兩次 refresh，第二次可能被判定為重用並撤銷 session。

### 2.1.9 Refresh 有效期與 Cookie TTL

新 session 的 DB 到期日：

```sql
DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY)
```

Refresh Cookie 的 Max-Age 也是 1 天。

Refresh rotation 不會延長原 session：

- DB `remaining_seconds` 是原 session 剩餘時間
- 新 refresh Cookie 的 Max-Age 使用該剩餘秒數
- 所以 refresh 不會無限延長登入 session

Access Cookie 的 Max-Age 是 15 分鐘，與 JWT exp 一致。

### 2.1.10 登出撤銷

`POST /api/auth/logout` 不依賴 `authMiddleware`，而是直接使用 Cookie 進行撤銷。

流程：

1. 讀取並解析 refresh Cookie
2. 若格式有效，以 refresh secret hash 嘗試撤銷 session
3. DB 更新條件包含：
   - `session_id`
   - `refresh_token_hash`
   - `revoked_at IS NULL`
4. 若 refresh hash 不匹配，改讀 access Cookie
5. 驗證 access JWT
6. 從 JWT 的 `sid` 撤銷 session
7. 清除 access／refresh Cookie
8. 回傳成功

若 refresh 或 access 已過期：

- logout 仍會清除 Cookie
- 已過期的 JWT 不會被當成可用憑證
- 若 session 已存在，refresh hash 若仍匹配，可先撤銷

登出不是只清瀏覽器 Cookie；後端會把 session 的 `revoked_at` 設為目前時間。

### 2.1.11 Same-Origin 與 CORS 驗證

後端同時使用：

- CORS allowlist
- `credentials: true`
- `requireSameOrigin`

`requireSameOrigin` 驗證：

```text
Origin header == AUTH_ORIGIN
```

若未設定 `AUTH_ORIGIN`，則以目前 request 的 protocol／host 推算。

適用於：

- register
- login
- refresh
- logout

受保護的非 GET API，也由 `authMiddleware` 呼叫同一個 Same-Origin 判斷。

若 Origin 不匹配：

- 回 403
- 不進入驗證或 controller

這不是 CSRF token；它是基於 Origin header 的來源驗證。
若呼叫端與後端是不同來源，部署時必須確認 `AUTH_ORIGIN` 與實際呼叫端 Origin 完全一致。

### 2.1.12 後端錯誤判定

| 情況 | 回應 |
|---|---|
| 沒有 access Cookie | 401 |
| JWT signature／algorithm／issuer／audience／exp 無效 | 401 |
| JWT claims 不符合 | 401 |
| session 已撤銷或過期 | 401 |
| user 不存在 | 401 |
| refresh 格式無效或已過期 | 401 |
| refresh 重用 | 401 |
| Origin 不符合 | 403 |
| DB 或其他內部錯誤 | 500 |

一般 JWT 驗證錯誤與過期都轉成固定的 401 訊息，不回傳內部 stack。

### 2.1.13 後端驗證的安全邊界

目前後端已具備：

- JWT signature／algorithm／issuer／audience／exp 驗證
- Access claims 驗證
- `__Host-*` Cookie 與 HttpOnly／Secure／SameSite
- Refresh secret hash 保存
- Refresh rotation 與重用偵測
- DB session revoke
- protected API 每次查 session active
- Same-Origin 檢查
- CORS allowlist

目前仍需確認：

- 正式環境確實使用 HTTPS
- `AUTH_ORIGIN` 與實際來源一致
- `TRUST_PROXY_HOPS` 與 proxy 層數一致
- `JWT_ACCESS_SECRET` 至少 32 bytes
- `auth_sessions` migration 已套用
- refresh rotation 是否有完整 DB integration test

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
