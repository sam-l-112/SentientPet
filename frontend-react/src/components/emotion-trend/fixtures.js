// fixtures.js — 測試用假資料（只在開發模式使用）。
//
// 在 npm run dev 的網址後加上 ?trendDemo=<名稱>，中、長期分頁就改用假資料：
//   empty     空資料
//   one       只有 1 則
//   negative  有負分數
//   gaps      中間有空格
//   idle      很久沒對話（最後一則在 2 小時前）
//   many      大量訊息（給老師 Demo：最近 3 小時，每分鐘 1–3 則）
//   story     照手繪草圖的形狀：最近 30 分鐘，平穩 → 小幅下滑 → 大幅下沉 → 慢慢回升到正面
//   live      先放 30 分鐘歷史，之後每 LIVE_INTERVAL_MS 自動送進一則假訊息，可以看曲線即時移動
// 時間都以「現在」往回推，所以任何時候打開都看得到。

import React from "react";

const MIN = 60 * 1000;
const LIVE_INTERVAL_MS = 10 * 1000;

// 以固定種子產生可重現的亂數
function rng(seed) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
}

const entry = (now, minutesAgo, score) => ({ analyzedAt: now - minutesAgo * MIN, score, raw: {} });

export const FIXTURE_NAMES = ["empty", "one", "negative", "gaps", "idle", "many", "story", "live"];

// story：手繪草圖的走勢（u = 0 是 30 分鐘前，u = 1 是現在），中間線性內插
const STORY_KEYS = [
  [0, 50], [0.06, 42], [0.1, 36], [0.18, 52], [0.24, 56], [0.28, 50], [0.34, 63],
  [0.42, 35], [0.5, 12], [0.53, 24], [0.57, 18], [0.66, 40], [0.74, 55], [0.86, 72], [1, 86],
];
function storyTarget(u) {
  for (let i = 1; i < STORY_KEYS.length; i++) {
    const [u1, v1] = STORY_KEYS[i];
    const [u0, v0] = STORY_KEYS[i - 1];
    if (u <= u1) return v0 + ((v1 - v0) * (u - u0)) / (u1 - u0);
  }
  return STORY_KEYS[STORY_KEYS.length - 1][1];
}

// 每分鐘 2–3 則，分數 = 草圖走勢 ± 8 分的雜訊（像真實對話一樣每則都有起伏）
function buildStory(now, minutes = 30, seed = 11) {
  const r = rng(seed);
  const out = [];
  for (let m = minutes; m > 0; m--) {
    const n = 2 + Math.floor(r() * 2);
    for (let k = 0; k < n; k++) {
      const ago = m - (k + r() * 0.8) / n;
      const u = 1 - ago / minutes;
      out.push(entry(now, ago, Math.round(storyTarget(u) + (r() - 0.5) * 16)));
    }
  }
  return out;
}

// live：下一則假訊息的分數。緩慢漂移的目標值 + 每則 ± 雜訊，偶爾有較大的情緒轉折
function makeLiveGenerator(seed = 23) {
  const r = rng(seed);
  let target = 70;
  return () => {
    if (r() < 0.08) target = 15 + r() * 75;           // 偶爾換一個心情方向
    target += (r() - 0.5) * 6;
    target = Math.max(5, Math.min(95, target));
    return Math.round(target + (r() - 0.5) * 18);
  };
}

export function buildFixture(name, now) {
  switch (name) {
    case "empty":
      return [];
    case "one":
      return [entry(now, 2, 58)];
    case "negative":
      return [[48, 30], [44, -12], [41, -38], [33, 10], [31, -27], [22, 5], [18, 42], [9, -5], [3, 20], [1, 35]]
        .map(([m, v]) => entry(now, m, v));
    case "gaps":
      return [[55, 60], [53, 52], [52, 70], [36, 40], [34, 22], [12, 75], [11, 81], [10, 64], [2, 50]]
        .map(([m, v]) => entry(now, m, v));
    case "idle":
      return [[150, 55], [140, 62], [128, 40], [121, 48]].map(([m, v]) => entry(now, m, v));
    case "many": {
      const r = rng(7);
      const out = [];
      let v = 55;
      for (let m = 180; m >= 0; m--) {
        const n = 1 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) {
          // 偶爾大幅起伏，方便看出紅色長條
          const jump = r() < 0.04 ? (r() - 0.5) * 80 : (r() - 0.5) * 4;
          v = Math.max(-20, Math.min(100, v + jump + (55 - v) * 0.03));
          out.push(entry(now, m - k / n, Math.round(v)));
        }
      }
      return out;
    }
    case "story":
      return buildStory(now);
    case "live":
      return buildStory(now, 30, 31);
    default:
      return null;
  }
}

export function fixtureFromUrl() {
  if (!import.meta.env.DEV || typeof window === "undefined") return null;
  const name = new URLSearchParams(window.location.search).get("trendDemo");
  return name && FIXTURE_NAMES.includes(name) ? name : null;
}

// 中、長期分頁使用的資料：有 ?trendDemo= 時改用假資料；live 會每 LIVE_INTERVAL_MS 加一則
export function useTrendData(history) {
  const demo = React.useMemo(() => fixtureFromUrl(), []);
  const [demoData, setDemoData] = React.useState(() => (demo ? buildFixture(demo, Date.now()) : null));

  React.useEffect(() => {
    if (demo !== "live") return;
    const next = makeLiveGenerator();
    const id = setInterval(() => {
      setDemoData((d) => [...d, { analyzedAt: Date.now(), score: next(), raw: {} }]);
    }, LIVE_INTERVAL_MS);
    return () => clearInterval(id);
  }, [demo]);

  return { demo, data: demo ? demoData : history };
}
