// WindowSettings — 三條線的時間設定：短期、中期、長期各一個數字輸入框（分鐘）。
//
// 打字時先存在輸入框自己的草稿，按 Enter 或離開輸入框才套用（中途清空或打到一半不會讓圖亂跳）；
// 必須 短期 < 中期 < 長期：超出這條線目前允許的範圍時，自動改成最接近的合法值。

import React from "react";
import { LINES } from "./calc.js";
import { MIN_WINDOW_MINUTES, MAX_WINDOW_MINUTES } from "./constants.js";
import { DEFAULT_WINDOWS, boundsOf } from "./useWindowSettings.js";
import { COPY } from "./emotionTrendCopy.js";

function MinutesInput({ lineKey, value, bounds, onCommit }) {
  const [draft, setDraft] = React.useState(String(value));
  React.useEffect(() => { setDraft(String(value)); }, [value]);

  const commit = () => {
    onCommit(lineKey, draft);
    setDraft(String(value)); // 不合法時先顯示原值；合法時 value 變了會再同步
  };

  return (
    <label className="et-window-field">
      <span className={`et-legend-swatch is-${lineKey}`} />
      <span className="et-window-name">{COPY.lineName[lineKey]}</span>
      <input
        className="et-window-input" type="number" inputMode="numeric"
        min={bounds.min} max={bounds.max} step={1}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        aria-label={`${COPY.lineName[lineKey]}的分鐘數`}
      />
    </label>
  );
}

export default function WindowSettings({ windows, onChange, onReset }) {
  const isDefault = LINES.every(({ key }) => windows[key] === DEFAULT_WINDOWS[key]);
  return (
    <div className="et-window-settings">
      <div className="et-window-head">
        <span className="et-window-title">{COPY.settingsTitle}</span>
        {!isDefault && <button className="et-window-reset" onClick={onReset}>{COPY.settingsReset}</button>}
      </div>
      <div className="et-window-fields">
        {LINES.map(({ key }) => (
          <MinutesInput key={key} lineKey={key} value={windows[key]} bounds={boundsOf(key, windows)} onCommit={onChange} />
        ))}
      </div>
      <div className="et-window-hint">{COPY.settingsHint(MIN_WINDOW_MINUTES, MAX_WINDOW_MINUTES)}</div>
    </div>
  );
}
