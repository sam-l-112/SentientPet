// TrendView — 「中、長期對話」分頁。
//
// 由上到下：頂部摘要（範圍、目前綜合分數、狀態詞、一句白話趨勢）→「?」使用說明 →
// 三條線的時間設定 → 中、長期折線圖（同一張圖三條線）→ 圖下說明。不顯示六大情緒的數字、圖例和圖。
//
// 獨立包：只用傳入的 history（唯讀，只取 analyzedAt 與 score），不引用單一對話的檔案；
// 樣式在 emotion-trend.css（.et-*），文字在 emotionTrendCopy.js，參數在 constants.js。

import React from "react";
import TrendCharts from "./TrendCharts.jsx";
import Guide, { guideSeen } from "./Guide.jsx";
import useNow from "./useNow.js";
import WindowSettings from "./WindowSettings.jsx";
import useWindowSettings from "./useWindowSettings.js";
import { buildSeries, buildSummary, hhmm } from "./calc.js";
import { COPY, rangeText, scoreLabelText, staleNoteText } from "./emotionTrendCopy.js";
import { useTrendData } from "./fixtures.js";

export default function TrendView({ history, active }) {
  const now = useNow();
  // 有 ?trendDemo= 時改用測試資料（只在開發模式）；live 會持續加入假訊息
  const { demo, data } = useTrendData(history);
  // 三條線各自的分鐘數（使用者可調整，記在瀏覽器）
  const [windows, setWindow, resetWindows] = useWindowSettings();

  // 「現在」：useNow 每 TICK_MS 才更新一次，剛收到的訊息可能比它新；
  // 這時以最新訊息的時間為準，讓新訊息立刻算進 sliding window
  const t = React.useMemo(() => {
    let latest = 0;
    data.forEach((h) => { if (h && h.analyzedAt > latest) latest = h.analyzedAt; });
    return Math.max(now, latest);
  }, [data, now]);

  const series = React.useMemo(() => buildSeries(data, t, windows), [data, t, windows]);
  const summary = buildSummary(series, t);

  const windowEnd = t;
  const windowStart = t - series.viewMs;

  // 第一次進入分頁時自動開導覽
  const [guideOpen, setGuideOpen] = React.useState(false);
  React.useEffect(() => {
    if (active && !guideSeen()) setGuideOpen(true);
  }, [active]);

  return (
    <div className="et-root">
      <div className="et-summary">
        <div className="et-summary-head">
          <span className="et-summary-range">{rangeText(hhmm(windowStart), hhmm(windowEnd))}</span>
          <button className="et-help" onClick={() => setGuideOpen(true)}
            title={COPY.helpLabel} aria-label={COPY.helpLabel}>?</button>
        </div>
        <div className="et-summary-label">{scoreLabelText(windows)}</div>
        <div className="et-summary-value">{summary.current ?? "—"}</div>
        {summary.status && (
          <div className={`et-status is-${summary.status}`}>{COPY.status[summary.status]}</div>
        )}
        <div className="et-trend-text">{summary.current == null ? COPY.empty : COPY.trend[summary.trend]}</div>
        {summary.stale && <div className="et-stale-note">{staleNoteText(windows)}</div>}
        {demo && <div className="et-demo-tag">測試資料：{demo}{demo === "live" ? `（每10秒自動加一則，共${data.length}則）` : ""}</div>}
      </div>

      <WindowSettings windows={windows} onChange={setWindow} onReset={resetWindows} />

      <TrendCharts series={series} windows={windows} />

      {guideOpen && <Guide onClose={() => setGuideOpen(false)} />}
    </div>
  );
}
