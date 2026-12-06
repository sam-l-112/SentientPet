// TrendCharts — 中、長期曲線圖的外框：圖例、Y 軸、提示框。
//
// - X 軸為最近 series.viewMs：右端是「現在」，左端是 viewMs 前（= 長期線的分鐘數，最少 MIN_VIEW_MINUTES）；
//   時間往前走時整張圖跟著往左移，不能往回拖曳看更早的紀錄
// - 滑鼠移到線上顯示該分鐘三條線的數值；手機點擊顯示，點空白處關閉

import React from "react";
import LineChart, { ScoreAxis } from "./LineChart.jsx";
import { SAMPLE_MS, LINES, scoreDomain, hhmm, labelEveryMinutes } from "./calc.js";
import { COPY, legendText, captionText, lineTip } from "./emotionTrendCopy.js";

const AXIS_W = 32;
const TIP_HALF = 125; // 提示框寬度 250px 的一半
const PAD_R = 6;      // 右邊留一點空間，讓「現在」的點不貼邊

function TrendCharts({ series, windows }) {
  const { samples, points, now, viewMs } = series;

  const boxRef = React.useRef(null);
  const plotRef = React.useRef(null);
  const [width, setWidth] = React.useState(0);       // 整個圖表框的寬度（提示框定位用）
  const [plotWidth, setPlotWidth] = React.useState(0); // 畫圖區域（Y 軸右邊）的實際寬度
  const [plotLeft, setPlotLeft] = React.useState(AXIS_W);
  // 提示框以時間記錄（不用索引），圖每 15 秒重算時仍指向同一分鐘；live = 「現在」那一點
  const [tip, setTip] = React.useState(null); // { t, live, pinned }

  // 量寬度（分頁隱藏時寬度為 0，顯示後 ResizeObserver 會再觸發）
  React.useEffect(() => {
    const node = boxRef.current;
    if (!node) return;
    const measure = () => {
      setWidth(node.clientWidth);
      const plot = plotRef.current;
      if (plot) { setPlotWidth(plot.clientWidth); setPlotLeft(plot.offsetLeft); }
    };
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    measure();
    return () => ro.disconnect();
  }, []);

  // 用畫圖區域本身的寬度（不含圖表框的內距），右端的「現在」才不會被裁掉
  const plotW = Math.max(120, plotWidth || 320);
  const pxPerMs = (plotW - PAD_R) / viewMs;
  const colW = SAMPLE_MS * pxPerMs;
  const labelEvery = labelEveryMinutes(viewMs / 60000, 60000 * pxPerMs);
  // 右端（plotW − PAD_R）是現在
  const xOf = React.useCallback((t) => plotW - PAD_R - (now - t) * pxPerMs, [plotW, now, pxPerMs]);

  // Y 軸只依圖上看得到的值（最近 viewMs 的三條線）決定，更早的紀錄不影響
  const domain = React.useMemo(() => scoreDomain(samples.flatMap((s) =>
    LINES.map(({ key }) => s[key].avg).filter((v) => v != null))), [samples]);

  function handleTip(next, pinned = false) {
    if (!next) { setTip((t) => (t && t.pinned ? t : null)); return; }
    if (pinned) {
      setTip((t) => (t && t.pinned && t.t === next.t && t.live === next.live ? null : { ...next, pinned: true }));
    } else {
      setTip((t) => (t && t.pinned ? t : next));
    }
  }

  // 點圖表外面關閉釘選的提示框
  React.useEffect(() => {
    if (!tip?.pinned) return;
    const close = (e) => { if (!boxRef.current?.contains(e.target)) setTip(null); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [tip]);

  const tipIdx = !tip ? -1
    : tip.live ? samples.findIndex((s) => s.live)
    : samples.findIndex((s) => !s.live && s.t === tip.t);
  const tipSample = tipIdx >= 0 ? samples[tipIdx] : null;
  const text = tipSample ? lineTip({ time: hhmm(tipSample.t), live: tipSample.live, sample: tipSample, windows }) : null;
  // 提示框以游標所在點為中心，左右各留 TIP_HALF 避免超出面板
  const boxW = width || 360;
  const half = Math.min(TIP_HALF, boxW / 2);
  const tipLeft = tipSample ? Math.min(Math.max(plotLeft + xOf(tipSample.t), half), boxW - half) : 0;
  // 和 series.start 一致：圖的左端
  const start = now - viewMs;

  return (
    <div className="et-charts" ref={boxRef} onClick={() => setTip(null)}>
      <div className="et-chart-head">
        <div className="et-chart-title">{COPY.chartTitle}</div>
        <div className="et-legend">
          {LINES.map(({ key }) => (
            <span key={key} className="et-legend-item"><span className={`et-legend-swatch is-${key}`} />{legendText(key, windows[key])}</span>
          ))}
        </div>
      </div>
      <div className="et-chart-row">
        <ScoreAxis domain={domain} width={AXIS_W} />
        <div className="et-plot" ref={plotRef}>
          <LineChart samples={samples} start={start} width={plotW} xOf={xOf}
            colW={colW} labelEvery={labelEvery} domain={domain} activeIdx={tipIdx >= 0 ? tipIdx : null} onTip={handleTip}
            empty={!points.length} emptyText={COPY.empty} />
        </div>
      </div>
      <div className="et-caption">{captionText(windows)}</div>

      {text && (
        <div className="et-tip" role="tooltip" style={{ left: tipLeft, top: 46 }}>
          {text}
        </div>
      )}
    </div>
  );
}

// series 沒變時不重畫（例如主題變色動畫期間）
export default React.memo(TrendCharts);
