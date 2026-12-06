// LineChart — 中、長期情緒曲線圖（SVG）：同一張圖三條線、共用 Y 軸。
//
// - 短期線（紫）：每分鐘一點，最近 windows.short 分鐘的平均（預設 SHORT_WINDOW_MINUTES）
// - 中期線（藍）：每分鐘一點，最近 windows.mid 分鐘的平均（預設 MID_WINDOW_MINUTES）
// - 長期線（灰紫）：每分鐘一點，最近 windows.long 分鐘的平均（預設 LONG_WINDOW_MINUTES）
// - 點和點之間用「單調三次 Hermite 插值」（monotone cubic interpolation）連成平滑曲線：
//   切線用 Fritsch & Butland (1984) 的加權調和平均（與 MATLAB pchip、SciPy PchipInterpolator 相同），
//   符合 Fritsch & Carlson (1980) 的單調條件，所以曲線一定經過每個算出來的點，
//   且不會畫出高於或低於相鄰兩點的假波峰
// - X 軸只有最近 viewMs（= 長期線的分鐘數，最少 MIN_VIEW_MINUTES）；最左邊的點可能略超出圖外，由 SVG 裁掉
// 顏色固定用色票（不隨主題色變，也不用紅色）。

import React from "react";
import { hhmm, floorTo } from "./calc.js";

export const CHART_H = 200;
const PAD_TOP = 12, PAD_BOT = 24;

export function chartY(domain) {
  const plotH = CHART_H - PAD_TOP - PAD_BOT;
  return (v) => PAD_TOP + (1 - (v - domain.lo) / (domain.hi - domain.lo)) * plotH;
}

export function ScoreAxis({ domain, width }) {
  const y = chartY(domain);
  return (
    <svg className="et-axis" width={width} height={CHART_H} aria-hidden="true">
      {domain.ticks.map((v) => (
        <text key={v} x={width - 6} y={y(v) + 4} textAnchor="end" className="et-axis-text">{v}</text>
      ))}
    </svg>
  );
}

// 單調三次 Hermite 插值：回傳 SVG path 的 d
// 切線：Fritsch & Butland (1984)；兩端點用單側斜率（簡化，pchip 用三點公式）
export function monotonePath(pts) {
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) return `M${pts[0].x} ${pts[0].y}`;
  if (n === 2) return `M${pts[0].x} ${pts[0].y}L${pts[1].x} ${pts[1].y}`;
  // 1. 每段斜率
  const dx = [], slope = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1].x - pts[i].x;
    slope[i] = dx[i] ? (pts[i + 1].y - pts[i].y) / dx[i] : 0;
  }
  // 2. 每點切線：兩側斜率異號或任一為 0 → 0（在峰谷處水平，避免假波峰）；否則用調和平均
  const m = new Array(n);
  m[0] = slope[0];
  m[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const a = slope[i - 1], b = slope[i];
    if (a * b <= 0) m[i] = 0;
    else {
      const w1 = 2 * dx[i] + dx[i - 1], w2 = dx[i] + 2 * dx[i - 1];
      m[i] = (w1 + w2) / (w1 / a + w2 / b);
    }
  }
  // 3. 轉成三次貝茲曲線
  let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const c1x = pts[i].x + h, c1y = pts[i].y + m[i] * h;
    const c2x = pts[i + 1].x - h, c2y = pts[i + 1].y - m[i + 1] * h;
    d += `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`;
  }
  return d;
}

// 依 null 斷開成多段（只有第一則訊息之前沒有值）
function segments(list, key, xOf, y) {
  const segs = [];
  let cur = null;
  list.forEach((s) => {
    const v = s[key].avg;
    if (v == null) { cur = null; return; }
    if (!cur) { cur = []; segs.push(cur); }
    cur.push({ x: xOf(s.t), y: y(v) });
  });
  return segs;
}

function Curve({ segs, className }) {
  return segs.map((seg, i) => (seg.length === 1
    ? <circle key={i} className={`${className}-solo`} cx={seg[0].x} cy={seg[0].y} r="2.6" />
    : <path key={i} className={className} d={monotonePath(seg)} />));
}

const LINE_ORDER = ["long", "mid", "short"]; // 由下往上畫：短期線在最上層

export default function LineChart({
  samples, start, width, xOf, colW, domain, activeIdx, onTip, empty, emptyText, labelEvery,
}) {
  const LABEL_MS = labelEvery * 60 * 1000;
  const y = chartY(domain);
  const top = y(domain.hi), bottom = y(domain.lo);

  // 時間標籤：對齊時鐘每 labelEvery 分鐘（由 TrendCharts 依 X 軸長度與寬度決定）
  const labels = [];
  if (samples.length) {
    const t1 = samples[samples.length - 1].t;
    for (let t = floorTo(start, LABEL_MS) + LABEL_MS; t <= t1; t += LABEL_MS) labels.push(t);
  }
  const active = activeIdx != null ? samples[activeIdx] : null;

  return (
    <svg width={width} height={CHART_H} viewBox={`0 0 ${width} ${CHART_H}`} style={{ display: "block" }}>
      {domain.ticks.map((v) => (
        <line key={v} x1={0} x2={width} y1={y(v)} y2={y(v)}
          className={v === 0 ? "et-zero-line" : "et-grid-line"} />
      ))}

      {labels.map((t) => (
        <g key={t} className="et-time-label">
          <line x1={xOf(t)} x2={xOf(t)} y1={top} y2={bottom} className="et-vgrid" />
          <line x1={xOf(t)} x2={xOf(t)} y1={bottom} y2={bottom + 4} className="et-tick" />
          <text x={xOf(t)} y={CHART_H - 6} textAnchor="middle">{hhmm(t)}</text>
        </g>
      ))}

      {LINE_ORDER.map((key) => (
        <Curve key={key} segs={segments(samples, key, xOf, y)} className={`et-line-${key}`} />
      ))}

      {active && (
        <g className="et-active">
          <line x1={xOf(active.t)} x2={xOf(active.t)} y1={top} y2={bottom} className="et-active-line" />
          {LINE_ORDER.map((key) => active[key].avg != null && (
            <circle key={key} className={`et-active-${key}`} cx={xOf(active.t)} cy={y(active[key].avg)} r="4" />
          ))}
        </g>
      )}

      {/* 滑鼠 / 點擊感應區：每個點一條直欄 */}
      {samples.map((s) => {
        const key = { t: s.t, live: s.live };
        return (
          <rect key={`h${s.live ? "now" : s.t}`} x={xOf(s.t) - colW / 2} y={0} width={colW} height={CHART_H} fill="transparent"
            onMouseEnter={() => onTip(key)} onMouseLeave={() => onTip(null)}
            onClick={(e) => { e.stopPropagation(); onTip(key, true); }} />
        );
      })}

      {empty && (
        <text x={width - 8} y={(top + bottom) / 2} textAnchor="end" className="et-empty-text">{emptyText}</text>
      )}
    </svg>
  );
}
