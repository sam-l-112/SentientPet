// api.js — 包好 axios + base URL；登入狀態放在後端設定的 HttpOnly Cookie。
//
// 前端完全不碰 token（JavaScript 讀不到 HttpOnly Cookie），瀏覽器會自動帶上：
//   __Host-access   access token，15 分鐘
//   __Host-refresh  refresh token，1 天（每次換新）
// 請求收到 401 時，自動呼叫 /api/auth/refresh 換一組新的 Cookie，再重送一次原本的請求；
// 同時有好幾個請求 401 時只 refresh 一次（refresh token 會輪替，重複使用會被後端當成盜用並登出）。
// refresh 也失敗（超過 1 天、已登出、被撤銷）時，呼叫 onAuthExpired 回到登入頁。
//
// 對應後端 routes：
//   POST /api/auth/login      → { username, password }            ← 公開，成功時設定 Cookie
//   POST /api/auth/register   → { username, email, password }     ← 公開
//   GET  /api/auth/me                                             ← 需登入，回傳目前使用者
//   POST /api/auth/refresh                                        ← 用 refresh Cookie 換新 Cookie
//   POST /api/auth/logout                                         ← 撤銷 session、清除 Cookie
//   POST /api/ai/sessions     → { title }                         ← 需登入
//   GET  /api/ai/sessions/:cs_id/messages                         ← 需登入
//   POST /api/ai/sessions/:cs_id/messages → { content }           ← 需登入
//   POST /api/sa              → { cs_id, mes_id, content }        ← 需登入

import axios from "axios";

const API_BASE = import.meta.env.VITE_API_BASE || "";

const api = axios.create({
  baseURL: API_BASE,
  headers: { "Content-Type": "application/json" },
  withCredentials: true, // 帶上登入 Cookie
});

// ── 401 → 自動 refresh 後重送 ─────────────────────────────
// 這些路徑本身就是登入流程，401 時不 refresh（避免無限循環，登入失敗也要直接顯示錯誤）
const NO_REFRESH = ["/api/auth/login", "/api/auth/register", "/api/auth/refresh", "/api/auth/logout"];

let refreshing = null;      // 進行中的 refresh（共用，避免同時 refresh 好幾次）
let onAuthExpired = null;   // 登入失效時的處理（App 設定：回到登入頁）

export function setOnAuthExpired(fn) { onAuthExpired = fn; }

function refreshSession() {
  if (!refreshing) {
    refreshing = api.post("/api/auth/refresh", null, { _noRefresh: true })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const config = err.config || {};
    const url = config.url || "";
    const canRefresh = err.response?.status === 401 && !config._retried && !config._noRefresh
      && !NO_REFRESH.some((p) => url.startsWith(p));
    if (!canRefresh) throw err;
    try {
      await refreshSession();
    } catch {
      onAuthExpired?.();
      throw err;
    }
    return api({ ...config, _retried: true });
  }
);

// ── Auth ──────────────────────────────────────────────────
export async function login({ username, password }) {
  const { data } = await api.post("/api/auth/login", { username, password });
  return data; // { success, user, message }；token 由後端放在 HttpOnly Cookie
}

export async function register({ username, email, password }) {
  const { data } = await api.post("/api/auth/register", { username, email, password });
  return data; // { success, message, user_id }
}

// 目前登入的使用者（重新整理頁面時用來判斷是否仍在登入狀態）
export async function getMe() {
  const { data } = await api.get("/api/auth/me");
  return data; // { success, user }
}

// 登出：後端撤銷 session 並清除 Cookie
export async function logout() {
  const { data } = await api.post("/api/auth/logout");
  return data; // { success, message }
}

// 取得所有 sessions（後端依 updated_at 倒序，[0] 為最新）
export async function getSessions() {
  const { data } = await api.get("/api/ai/sessions");
  return data; // { success, sessions: [{ user_id, cs_id }] }
}

// ── Chat session ──────────────────────────────────────────
export async function createSession(title = "新對話") {
  const { data } = await api.post("/api/ai/sessions", { title });
  return data; // { success, cs_id }
}

export async function getSessionMessages(csId) {
  const { data } = await api.get(`/api/ai/sessions/${csId}/messages`);
  return data; // { success, messages: [{ role, content, message_at, created_at, reply_elapsed }] }
}

// 先只存使用者訊息，取得 user_mes_id，讓聊天 AI 與情緒分析可同時啟動
export async function saveUserMessage(csId, content) {
  const { data } = await api.post(`/api/ai/sessions/${csId}/user-messages`, { content });
  return data; // { success, user_mes_id }
}

export async function sendMessage(csId, content, userMesId) {
  const { data } = await api.post(`/api/ai/sessions/${csId}/messages`, { content, user_mes_id: userMesId });
  return data; // { success, reply, mes_id, user_mes_id }
}

// ── Sentiment analysis ────────────────────────────────────
export async function analyzeSentiment({ cs_id, mes_id, content }) {
  const { data } = await api.post("/api/sa", { cs_id, mes_id, content });
  return data; // { success, data: { joy, sadness, anger, fear, disgust, surprise, valence, stage } }
}

export async function getEmotionHistory(csId) {
  const { data } = await api.get(`/api/sa/et/${csId}`);
  return data; // { success, history: [{ joy, sadness, anger, fear, disgust, surprise, valence, stage }] }
}

export { API_BASE };
export default api;
