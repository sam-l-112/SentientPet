// calc.js — 中、長期對話的計算（純函式，不碰畫面）。
//
// 只用每筆情緒紀錄的「時間（analyzedAt）」和「綜合分數（score）」。
//
// ── 增量式 sliding window ─────────────────────────────────────
// 1. 把訊息依時間放進「每分鐘一個桶子」：桶子 m 收 (m − 1 分鐘, m] 內的訊息，
//    記下這一分鐘的分數總和 sum 與則數 count。「現在」那一分鐘（還沒滿 1 分鐘）也是一個桶子。
// 2. 每條線維護一個 running 總和與則數，從左往右一分鐘一分鐘滑：
//      進到下一分鐘 → 加入最右邊新進來的桶子，去掉最左邊滑出視窗的桶子
//      平均 = running 總和 ÷ running 則數
//    每移動一步只做一次加法和一次減法，不必每次重新加總整個視窗。
// 3. 視窗內沒有訊息時，延續這條線上一個值（held = true），線不斷開；
//    第一則訊息之前沒有值。
//
// buildSeries(history, now, windows) → { samples, points, start, now, viewMs }
//   windows：三條線各自的分鐘數 { short, mid, long }（使用者可自己設定）
//   samples：圖上最近 viewMs、每分鐘一個點，最後一點是「現在」；
//   每點有 short / mid / long：{ avg, count, held }。

import {
  SAMPLE_MINUTES, MIN_VIEW_MINUTES, LABEL_STEPS, LABEL_MIN_PX,
  SCORE_MIN, SCORE_MAX, STATUS_CUTS, TREND_SAME_RANGE, TREND_COMPARE_MINUTES,
} from "./constants.js";

const MIN = 60 * 1000;
export const SAMPLE_MS = SAMPLE_MINUTES * MIN;

export const LINES = [{ key: "short" }, { key: "mid" }, { key: "long" }];

// 圖上 X 軸的長度 = 長期線的分鐘數（三條線裡最長），最少 MIN_VIEW_MINUTES
export const viewMsOf = (windows) => Math.max(MIN_VIEW_MINUTES, windows.long) * MIN;

// 時間標籤間隔（分鐘）：依 X 軸長度取 LABEL_STEPS，標籤太擠時往上一級（1 → 2 → 5 → 10…）
export function labelEveryMinutes(viewMinutes, pxPerMinute) {
  const ladder = [1, 2, 5, 10, 15, 30];
  let every = LABEL_STEPS.find((s) => viewMinutes <= s.upTo).every;
  for (const step of ladder) {
    if (step < every) continue;
    every = step;
    if (step * pxPerMinute >= LABEL_MIN_PX) break;
  }
  return every;
}

export const floorTo = (ms, size) => Math.floor(ms / size) * size;
const ceilTo = (ms, size) => Math.ceil(ms / size) * size;

export function toPoints(history) {
  return history
    .filter((h) => h && h.analyzedAt != null && Number.isFinite(h.score))
    .map((h) => ({ t: h.analyzedAt, score: h.score }))
    .sort((a, b) => a.t - b.t);
}

// 一條線的增量式 sliding window：push(桶子) 時自動去掉滑出視窗的最左邊桶子
export function createSlidingWindow(size) {
  const queue = [];        // 視窗內的桶子（最多 size 個）
  let sum = 0, count = 0;  // running 總和與則數
  return {
    push(bucket) {
      queue.push(bucket);
      sum += bucket.sum; count += bucket.count;          // 加入最右邊
      if (queue.length > size) {
        const out = queue.shift();
        sum -= out.sum; count -= out.count;              // 去掉最左邊
      }
      return { count, avg: count ? Math.round(sum / count) : null };
    },
  };
}

export function buildSeries(history, now, windows) {
  const points = toPoints(history);
  const viewMs = viewMsOf(windows);
  // 每個桶子以「結束時間」標示：桶子 t 收 (t − 1 分鐘, t]；「現在」所在那一分鐘的桶子標示為 now
  const lastFull = floorTo(now, SAMPLE_MS);
  const nowBucketEnd = now > lastFull ? now : lastFull;
  const start = now - viewMs;
  const firstShown = floorTo(start, SAMPLE_MS);       // 比左邊緣早一點，讓線從邊緣接進來
  const maxWindow = Math.max(...LINES.map(({ key }) => windows[key]));
  // 從圖的左邊緣再往前一個最長視窗開始滑，讓左邊緣的值是完整視窗算出來的；
  // 若更早就有訊息，從第一則訊息開始滑，讓「延續的值」也是真正算出來的平均
  let firstBucket = firstShown - (maxWindow - 1) * SAMPLE_MS;
  if (points.length) firstBucket = Math.min(firstBucket, ceilTo(points[0].t, SAMPLE_MS));

  const sliders = Object.fromEntries(LINES.map(({ key }) => [key, createSlidingWindow(windows[key] / SAMPLE_MINUTES)]));
  const lastVal = Object.fromEntries(LINES.map((l) => [l.key, null]));

  let p = 0;

  const samples = [];
  const ends = [];
  for (let t = firstBucket; t <= lastFull; t += SAMPLE_MS) ends.push({ t, live: false });
  if (now > lastFull) ends.push({ t: nowBucketEnd, live: true });

  ends.forEach(({ t, live }) => {
    const bucket = { sum: 0, count: 0 };
    while (p < points.length && points[p].t <= t) { bucket.sum += points[p].score; bucket.count++; p++; }
    const sample = { t, live, hasMsg: bucket.count > 0 };
    LINES.forEach(({ key }) => {
      const w = sliders[key].push(bucket);
      if (w.avg != null) {
        lastVal[key] = w.avg;
        sample[key] = { avg: w.avg, count: w.count, held: false };
      } else {
        sample[key] = { avg: lastVal[key], count: 0, held: lastVal[key] != null };
      }
    });
    if (t >= firstShown) samples.push(sample);
  });

  return { samples, points, start, now, viewMs };
}

// 狀態詞（5 層）
export function statusOf(score) {
  if (score == null) return null;
  if (score <= STATUS_CUTS.veryLow) return "veryLow";
  if (score <= STATUS_CUTS.low) return "low";
  if (score < STATUS_CUTS.high) return "mid";
  if (score < STATUS_CUTS.veryHigh) return "high";
  return "veryHigh";
}

// 頂部摘要：目前綜合分數 = 短期線的最新值（最近 windows.short 分鐘平均）；
// 最近這段沒有訊息時是延續的值（stale = true）。
// 趨勢：短期線現在的值和 TREND_COMPARE_MINUTES 分鐘前的值相比。
export function buildSummary({ samples, points }) {
  if (!points.length || !samples.length) return { current: null, status: null, trend: "none", stale: false };
  const last = samples[samples.length - 1];
  const current = last.short.avg;
  if (current == null) return { current: null, status: null, trend: "none", stale: false };
  const stale = last.short.held;

  const target = last.t - TREND_COMPARE_MINUTES * MIN;
  const before = samples.find((s) => !s.live && s.t >= target - SAMPLE_MS / 2);
  let trend = "none";
  if (!stale && before && before.short.avg != null && !before.short.held && before.t <= target + SAMPLE_MS) {
    const diff = current - before.short.avg;
    trend = Math.abs(diff) < TREND_SAME_RANGE ? "same" : diff > 0 ? "better" : "worse";
  }
  return { current, status: statusOf(current), trend, stale };
}

// Y 軸：預設 SCORE_MIN–SCORE_MAX，資料超出時往外延伸到 10 的倍數（負數完整畫出）
export function scoreDomain(values) {
  let lo = SCORE_MIN, hi = SCORE_MAX;
  values.forEach((v) => {
    if (v < lo) lo = Math.floor(v / 10) * 10;
    if (v > hi) hi = Math.ceil(v / 10) * 10;
  });
  const ticks = [...new Set([lo, 0, 50, 100, hi])].filter((v) => v >= lo && v <= hi).sort((a, b) => a - b);
  return { lo, hi, ticks };
}

export const hhmm = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
