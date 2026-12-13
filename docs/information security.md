# 資訊安全修改與認證架構總覽（PT-01～PT-09）

> 本文件依目前專案程式碼重新整理 PT-01～PT-09 的安全修改內容。
> 若原始專案清單的 PT 編號定義不同，應以原始清單為主；本文件的編號是依「實作面」對應。

## 1. 文件目的

本文件說明目前專案已完成、尚未完成及仍需部署確認的資安修改，並整理前後端認證架構。

目前採用的核心架構是：

- Access Token：15 分鐘
- Refresh Token：1 天
- Access / Refresh 都放在 `HttpOnly; Secure; SameSite=Strict` Cookie
- Refresh Token 輪替（Rotation）
- Refresh Token 重用偵測
- 登出時撤銷資料庫 session
- 前端以 `/api/auth/me` 判斷登入狀態
- access token 401 時先 refresh，refresh 失敗才回登入頁

目前後端已具備上述架構，但 React 前端尚未完整接上；仍有 `localStorage` token／user 的舊流程。

---

## 2. PT-01～PT-09 對照

| PT | 安全主題 | 目前狀態 | 主要實作 |
|---|---|---|---|
| PT-01 | 密碼驗證與帳號枚舉防護 | 已實作 | bcrypt 驗證、固定成本 padding、不存在帳號仍執行 bcrypt |
| PT-02 | 登入失敗鎖定 | 已實作 | 依帳號與來源 IP 記錄失敗，連續 3 次後鎖定 15 分鐘 |
| PT-03 | HttpOnly Cookie 認證 | 已實作後端 | access／refresh Cookie、Secure、HttpOnly、SameSite=Strict |
| PT-04 | 登入狀態查詢 | 已實作後端 | `/api/auth/me`，由 access Cookie 驗證並查詢 user |
| PT-05 | Refresh Token 輪替與重用偵測 | 已實作後端 | DB transaction、refresh hash 比對、重用時撤銷 session |
| PT-06 | 登出撤銷 | 已實作後端 | logout 會撤銷 session並清除 Cookie |
| PT-07 | CSRF／來源驗證與 CORS | 已實作後端 | Same-Origin 檢查、CORS allowlist、credentials |
| PT-08 | 前端 Cookie 認證遷移 | 尚未完成 | 移除 localStorage token／user、withCredentials、me／refresh／401 流程 |
| PT-09 | 部署與營運安全 | 部分完成 | HTTPS、Trust Proxy、migration、測試與正式環境確認仍需完成 |

---

## 3. 各 PT 詳細說明

### PT-01：密碼驗證與帳號枚舉防護

`authPassword.js` 使用 bcrypt 驗證密碼，並針對不存在的帳號或非標準 hash 使用 dummy hash。

主要目的：

- 使用者不存在時仍執行 bcrypt，降低帳號是否存在的時間差。
- 同時執行兩次 bcrypt，讓 cost-10 與 cost-12 帳號的工作量相近。
- 不將明文密碼存進資料庫。

相關檔案：

- `backend/services/authPassword.js`
- `backend/test/authPassword.test.js`

注意：

- 本機制不能完全消除所有時間差，仍建議使用固定錯誤訊息。
- 登入失敗回應應避免明確區分「帳號不存在」與「密碼錯誤」。

### PT-02：登入失敗鎖定

登入失敗鎖定由 `loginAttemptLimiter.js` 與 `loginAttemptLock.js` 實作。

規則：

- 每個帳號與來源 IP 分別建立 attempt key。
- attempt key 使用 SHA-256 雜湊，避免資料庫直接保存原始帳號或 IP。
- 連續 3 次失敗後鎖定 15 分鐘。
- 被鎖定時回傳 `429` 和 `Retry-After`。
- 成功登入後清除該帳號的失敗計數。

目前儲存位置是 MariaDB 的 `login_attempts`，不是 Redis。

相關檔案：

- `backend/services/loginAttemptLimiter.js`
- `backend/middleware/loginAttemptLock.js`
- `backend/migrations/001_login_attempts.sql`

目前沒有 Redis 依賴；若未來要改用 Redis，應另做 rate-limit／lockout 架構與失敗切換策略。

### PT-03：HttpOnly Cookie 認證

後端使用兩個 `__Host-` Cookie：

- `__Host-access`：access token
- `__Host-refresh`：refresh token

Cookie 選項：

- `httpOnly: true`
- `secure: true`
- `sameSite: 'strict'`
- `path: '/'`

效期：

- access token：15 分鐘
- refresh token：1 天

這種分離可讓一般 API 使用短效 access token，而 refresh token 只用於少數 refresh API。

相關檔案：

- `backend/services/authTokens.js`
- `backend/controllers/authController.js`
- `backend/services/authSessionService.js`

重要部署條件：

- `Secure` Cookie 必須透過 HTTPS 使用。
- `__Host-` Cookie 必須在 HTTPS、無 Domain 屬性且 Path 為 `/` 的環境使用。
- 前後端應盡量同站；若跨網站，`SameSite=Strict` 可能使 Cookie 不被送出。

### PT-04：`/api/auth/me`

`GET /api/auth/me` 由 `authMiddleware` 驗證 access Cookie，並由 `authController.me` 回傳目前 user。

驗證順序：

1. 讀取 `__Host-access`
2. 驗證 JWT signature、algorithm、issuer、audience、exp
3. 驗證 `sub`、`sid`、`jti`、`token_use`
4. 查詢 `auth_sessions`，確認 session 未撤銷且未過期
5. 查詢 user，回傳目前使用者資訊

相關檔案：

- `backend/routes/auth.js`
- `backend/middleware/authMiddleware.js`
- `backend/controllers/authController.js`

前端應把 `/me` 當作登入狀態的單一真相來源，不再從 localStorage 讀取 user。

### PT-05：Refresh Token 輪替與重用偵測

`POST /api/auth/refresh` 會：

1. 讀取 refresh Cookie
2. 驗證 session id 與 refresh secret 格式
3. 查詢有效 session 和 user
4. 使用 DB transaction 比對目前 refresh hash
5. 成功後更新 refresh hash，發出新的 access／refresh Cookie

若 refresh token 已被使用或與資料庫不一致：

- 後端會撤銷該 session
- 清除兩個 auth Cookie
- 回傳 401

這可偵測 refresh token 重用，防止舊 refresh token 被重複使用。

相關檔案：

- `backend/controllers/authController.js`
- `backend/services/authSessionService.js`
- `backend/migrations/002_auth_sessions.sql`

注意：

- refresh 並發時，兩個請求可能同時使用同一個 refresh token。
- 前端必須使用共用 refresh Promise／鎖，避免同時發出多次 refresh。
- 只有一個 refresh 成功；第二個可能被判定為重用並撤銷 session。

### PT-06：登出撤銷

`POST /api/auth/logout` 會：

1. 讀取 refresh Cookie
2. 以 refresh hash 嘗試撤銷 session
3. 若 refresh 不可用，改以 access token 的 `sid` 撤銷 session
4. 清除 access／refresh Cookie

因此，登出不只是清瀏覽器 Cookie；後端 session 也會被撤銷。

相關檔案：

- `backend/controllers/authController.js`
- `backend/services/authSessionService.js`

目前 React 前端尚未呼叫 logout API，仍只清 localStorage。

### PT-07：Same-Origin、CORS 與來源驗證

後端設定：

- CORS allowlist
- `credentials: true`
- 允許 `Content-Type` 與 `Authorization`
- login／register／refresh／logout 必須通過 Same-Origin 檢查

`requireSameOrigin.js` 以 `Origin` 與 `AUTH_ORIGIN` 比對；未設定 `AUTH_ORIGIN` 時，以目前 request protocol／host 推算。

相關檔案：

- `backend/server.js`
- `backend/middleware/requireSameOrigin.js`
- `backend/routes/auth.js`

部署時必須確認：

- `AUTH_ORIGIN` 與實際前端來源完全一致。
- CORS allowlist 不可使用不受控的 wildcard。
- 若前後端不是同一來源，Same-Origin 檢查可能造成 403。

### PT-08：前端 Cookie 認證遷移

目標流程：

1. Axios 設定 `withCredentials: true`
2. 移除 Bearer token request interceptor
3. 移除 localStorage 的 `token` 和 `user`
4. 啟動時呼叫 `/api/auth/me`
5. `/me` 401 時呼叫 `/api/auth/refresh`
6. refresh 成功後重試 `/me`
7. refresh 失敗才導向登入頁
8. protected API 401 時，使用相同 refresh 流程後重試原請求
9. 登出時呼叫 `/api/auth/logout`

目前 React 前端尚未完成：

- [frontend-react/src/lib/api.js](../frontend-react/src/lib/api.js) 尚未設定 `withCredentials`
- 仍從 localStorage 讀取 token 並加入 Authorization header
- [frontend-react/src/components/AuthCard.jsx](../frontend-react/src/components/AuthCard.jsx) 仍存 token／user
- [frontend-react/src/App.jsx](../frontend-react/src/App.jsx) 啟動時仍讀 localStorage
- 尚未提供 me／refresh／logout API wrapper
- 尚未實作 Axios 401 refresh interceptor
- 登出沒有呼叫後端

舊版 static frontend 也仍使用 localStorage token／user；若它仍是正式部署入口，必須同步遷移。

`current_cs_id` 可保留在 localStorage，因為它不是登入憑證或使用者身分資料。

### PT-09：部署、期限與營運確認

目前已完成：

- refresh token 期限由 7 天改為 1 天
- Cookie refresh TTL 與資料庫 session 到期日同步為 1 天
- access token 仍為 15 分鐘
- 後端認證測試已通過
- React production build 已通過

目前仍需確認：

- 正式環境是否使用 HTTPS。
- Nginx 是否正確轉送 `Host`、`X-Forwarded-Proto` 等標頭。
- `TRUST_PROXY_HOPS` 是否與實際 proxy 層數一致。
- `AUTH_ORIGIN` 是否與實際前端 origin 一致。
- `JWT_ACCESS_SECRET` 是否至少 32 bytes。
- `auth_sessions` migration 是否已套用。
- 現有 session 是否需要被撤銷或將 `expires_at` 壓縮到 1 天。

關於既有 session：

- 修改 `createSession()` 的 SQL，只會影響新建立的 session。
- 已存在的 `auth_sessions.expires_at` 不會自動從 7 天改為 1 天。
- 若要立即套用新的 1 天上限，需另行更新或撤銷現有 session。

---

## 4. 目前認證架構

### 登入

```text
前端 POST /api/auth/login
  -> 後端驗證帳號密碼
  -> 建立 auth_sessions
  -> 發出 access / refresh Cookie
  -> 回傳 user
```

### 啟動或重新載入

```text
前端 GET /api/auth/me
  -> access Cookie 驗證
  -> session active 檢查
  -> 回傳 user

若 401：
  -> POST /api/auth/refresh
  -> refresh rotation
  -> 成功後重試 /api/auth/me
  -> refresh 失敗則導向登入頁
```

### 一般 API

```text
前端呼叫 protected API
  -> access Cookie 驗證
  -> session active 檢查
  -> 成功則執行 API

若 401：
  -> 共用 refresh Promise
  -> refresh 成功後重試原請求
  -> refresh 失敗則導向登入頁
```

### 登出

```text
前端 POST /api/auth/logout
  -> 撤銷 auth_sessions
  -> 清除 access / refresh Cookie
  -> 前端清除 React 狀態
```

---

## 5. 安全邊界與目前限制

### 目前已有的保護

- JWT signature／algorithm／issuer／audience 驗證
- access／refresh Cookie 的 HttpOnly、Secure、SameSite
- refresh rotation 與重用偵測
- DB session revoke
- 登入失敗鎖定
- bcrypt timing padding
- Same-Origin 檢查
- CORS allowlist

### 目前尚未完成或需確認

- React 前端尚未接上 Cookie 流程。
- protected API 尚未實作 401 自動 refresh。
- 登出尚未呼叫後端。
- 正式環境尚未確認 HTTPS。
- 前後端同站／同來源尚未確認。
- refresh rotation 尚無完整 DB integration test。
- 目前沒有 Redis；若要增加 Redis jti blacklist，需另外評估。

### 為什麼目前不需要 jti blacklist

目前已透過 `auth_sessions` 做 session revoke：

- logout 會撤銷 session
- middleware 每次都查 session active
- refresh 重用會撤銷 session

因此現階段不需要新增 Redis jti blacklist。只有在未來需要更細粒度撤銷、或 DB session 查詢負載過高時，才應評估 Redis。

---

## 6. 驗證紀錄

目前已執行：

- Backend auth tests：10/10 通過
- React production build：成功

尚未完整驗證：

- login → me → refresh → protected API → logout 的完整瀏覽器流程
- refresh 並發與 rotation 重用情境
- HTTPS Cookie 的實際瀏覽器行為
- 不同來源／跨網站部署的 CORS 與 SameSite 行為

---

## 7. 建議的下一步

1. 完成 React 前端的 `withCredentials`、me／refresh／logout 流程。
2. 實作共用 refresh Promise／鎖，避免並發 refresh。
3. 讓所有 protected API 401 都能自動 refresh 後重試。
4. 完成登入、refresh、登出與 401 導向的瀏覽器整合測試。
5. 正式環境啟用 HTTPS，確認 `AUTH_ORIGIN`、CORS 與 proxy 設定。
6. 若需要立即套用 1 天 refresh 上限，處理既有 `auth_sessions.expires_at`。