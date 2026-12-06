// useWindowSettings — 三條線各自的 sliding window 分鐘數，記在瀏覽器（localStorage）。
//
// 回傳 [windows, setWindow(key, minutes), reset()]；windows = { short, mid, long }。
// 規則：MIN_WINDOW_MINUTES～MAX_WINDOW_MINUTES 的整數，且 短期 < 中期 < 長期。
// 輸入的值超出範圍時，改成這條線目前允許的最接近的值（boundsOf）；
// 存在瀏覽器的值不符合規則時（例如舊版設定），改回預設值。
// localStorage 不能用時（無痕模式等）照樣運作，只是不會記住。

import React from "react";
import {
  SHORT_WINDOW_MINUTES, MID_WINDOW_MINUTES, LONG_WINDOW_MINUTES,
  MIN_WINDOW_MINUTES, MAX_WINDOW_MINUTES, WINDOWS_STORAGE_KEY,
} from "./constants.js";

export const DEFAULT_WINDOWS = { short: SHORT_WINDOW_MINUTES, mid: MID_WINDOW_MINUTES, long: LONG_WINDOW_MINUTES };

// 某條線在「另外兩條線不變」的情況下，可以輸入的最小、最大值
export function boundsOf(key, w) {
  if (key === "short") return { min: MIN_WINDOW_MINUTES, max: w.mid - 1 };
  if (key === "mid") return { min: w.short + 1, max: w.long - 1 };
  return { min: w.mid + 1, max: MAX_WINDOW_MINUTES };
}

export const clampMinutes = (v, fallback, { min, max }) => {
  if (v == null || String(v).trim() === "") return fallback; // 清空輸入框 = 不變
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

const isValid = (w) =>
  [w.short, w.mid, w.long].every((v) => Number.isInteger(v) && v >= MIN_WINDOW_MINUTES && v <= MAX_WINDOW_MINUTES)
  && w.short < w.mid && w.mid < w.long;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(WINDOWS_STORAGE_KEY) || "null");
    if (saved && typeof saved === "object") {
      const w = { short: Number(saved.short), mid: Number(saved.mid), long: Number(saved.long) };
      if (isValid(w)) return w;
    }
  } catch { /* 讀不到就用預設值 */ }
  return DEFAULT_WINDOWS;
}

function save(windows) {
  try { localStorage.setItem(WINDOWS_STORAGE_KEY, JSON.stringify(windows)); } catch { /* 不能存就算了 */ }
}

export default function useWindowSettings() {
  const [windows, setWindows] = React.useState(load);

  const setWindow = React.useCallback((key, minutes) => {
    setWindows((w) => {
      const next = { ...w, [key]: clampMinutes(minutes, w[key], boundsOf(key, w)) };
      save(next);
      return next;
    });
  }, []);

  const reset = React.useCallback(() => {
    save(DEFAULT_WINDOWS);
    setWindows(DEFAULT_WINDOWS);
  }, []);

  return [windows, setWindow, reset];
}
