// emotionTrendCopy.js — 中、長期對話分頁的所有文字。
// 原則：文字用白話；不出現「漲跌」「均線」「成交量」等股市術語。
// 中文和英文、數字之間不加空格。

export const COPY = {
  chartTitle: "情緒走勢",
  legend: {
    short: "短期（最近3分鐘）",
    mid: "中期（最近10分鐘）",
    long: "長期（最近30分鐘）",
  },
  chartCaption: "每分鐘算一次平均：紫線最近3分鐘、藍線最近10分鐘、灰線最近30分鐘",
  empty: "先聊幾句，這裡就會出現你的心情變化",
  helpLabel: "使用說明",
  scoreLabel: "目前綜合分數（最近3分鐘平均）",
  staleNote: "最近3分鐘沒有訊息，延續之前的分數",
  live: "現在",

  guide: [
    "這張圖畫的是你的心情隨時間的變化。橫軸是最近30分鐘，縱軸是情緒綜合分數，越高越正面。",
    "三條線都是平均分數：紫線看最近3分鐘，反應最快；藍線看最近10分鐘；灰線看最近30分鐘，最平穩。一段時間沒聊天，線會延續之前的分數。",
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

const NAMES = { short: "最近3分鐘", mid: "最近10分鐘", long: "最近30分鐘" };
const part = (key, v) => (v.avg == null ? `${NAMES[key]}沒有資料`
  : v.held ? `${NAMES[key]}${v.avg}（沒有新訊息，延續）`
  : `${NAMES[key]}平均${v.avg}（${v.count}則）`);

// 曲線提示框，例如「14:32 · 最近3分鐘平均52（2則） · 最近10分鐘平均48（6則） · 最近30分鐘平均50（15則）」
export const lineTip = ({ time, live, sample }) =>
  `${time}${live ? `（${COPY.live}）` : ""} · ${["short", "mid", "long"].map((k) => part(k, sample[k])).join(" · ")}`;
