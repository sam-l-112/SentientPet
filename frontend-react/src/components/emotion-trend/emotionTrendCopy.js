// emotionTrendCopy.js — 中、長期對話分頁的所有文字。
// 原則：文字用白話；不出現「漲跌」「均線」「成交量」等股市術語。
// 中文和英文、數字之間不加空格。

export const COPY = {
  chartTitle: "情緒走勢",
  lineName: { short: "短期", mid: "中期", long: "長期" },
  empty: "先聊幾句，這裡就會出現你的心情變化",
  helpLabel: "使用說明",
  live: "現在",

  settingsTitle: "三條線的時間（分鐘）",
  settingsHint: (min, max) => `可輸入${min}～${max}的整數，且短期＜中期＜長期；設定會記在這台電腦的瀏覽器`,
  settingsReset: "恢復預設",

  guide: [
    "這張圖畫的是你的心情隨時間的變化。橫軸是最近一段時間，縱軸是情緒綜合分數，越高越正面。",
    "三條線都是平均分數：紫線看最近幾分鐘，反應最快；藍線看稍長的時間；灰線看最長的時間，最平穩。三條線的時間可以在圖上方自己調整。一段時間沒聊天，線會延續之前的分數。",
    "三條線靠得近，代表心情穩定；紫線明顯離開其他兩條，代表剛剛心情有變化。把滑鼠移到線上可以看每分鐘的數字。",
  ],
  guideNext: "下一步",
  guideDone: "我知道了",
  guideSkip: "略過",
  guideStep: (i, n) => `${i}/${n}`,

  status: {
    veryLow: "很負面",
    low: "偏負面",
    mid: "中性",
    high: "偏正面",
    veryHigh: "很正面",
  },

  trend: {
    better: "比10分鐘前好一點",
    same: "和10分鐘前差不多",
    worse: "比10分鐘前低一點",
    none: "還沒有足夠的資料可以比較",
  },
};

// 時間範圍，例如「14:05–15:05」
export const rangeText = (a, b) => `${a}–${b}`;

// 以下文字會帶入使用者設定的分鐘數（windows = { short, mid, long }）
export const legendText = (key, minutes) => `${COPY.lineName[key]}（最近${minutes}分鐘）`;
export const captionText = (w) =>
  `每分鐘算一次平均：紫線最近${w.short}分鐘、藍線最近${w.mid}分鐘、灰線最近${w.long}分鐘`;
export const scoreLabelText = (w) => `目前綜合分數（最近${w.short}分鐘平均）`;
export const staleNoteText = (w) => `最近${w.short}分鐘沒有訊息，延續之前的分數`;

const part = (key, v, minutes) => (v.avg == null ? `最近${minutes}分鐘沒有資料`
  : v.held ? `最近${minutes}分鐘${v.avg}（沒有新訊息，延續）`
  : `最近${minutes}分鐘平均${v.avg}（${v.count}則）`);

// 曲線提示框，例如「14:32 · 最近3分鐘平均52（2則） · 最近10分鐘平均48（6則） · 最近30分鐘平均50（15則）」
export const lineTip = ({ time, live, sample, windows }) =>
  `${time}${live ? `（${COPY.live}）` : ""} · ${["short", "mid", "long"].map((k) => part(k, sample[k], windows[k])).join(" · ")}`;
