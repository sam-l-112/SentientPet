// constants.js — 中、長期對話包的可調參數（改這裡即可，不用動元件）。

// 三條線各自的 sliding window 長度（分鐘）：每條線 = 最近 N 分鐘內綜合分數的平均
export const SHORT_WINDOW_MINUTES = 3;   // 短期：剛剛這幾分鐘的心情，起伏最大
export const MID_WINDOW_MINUTES = 10;    // 中期：這段對話的心情
export const LONG_WINDOW_MINUTES = 30;   // 長期：整體的心情基調，最平滑

// 每一分鐘一個桶子；線上每分鐘一個點（對齊時鐘的整分鐘），「現在」那一分鐘也算一個桶子
export const SAMPLE_MINUTES = 1;

// 圖上 X 軸的長度：只顯示最近幾分鐘（右端是現在，不能往回拖曳）
export const VIEW_MINUTES = 30;

// 時間軸每隔幾分鐘標一次時間（對齊時鐘）
export const LABEL_EVERY_MINUTES = 5;

// 折線圖 Y 軸預設範圍（沿用現有 0–100）；資料超出時自動往外延伸，負數不會被切掉
export const SCORE_MIN = 0;
export const SCORE_MAX = 100;

// 狀態詞切分點（0–100）：≤20 很負面、≤40 偏負面、<60 中性、<80 偏正面、≥80 很正面
export const STATUS_CUTS = { veryLow: 20, low: 40, high: 60, veryHigh: 80 };

// 趨勢句：短期線現在的值和 10 分鐘前相比，差距小於這個值算「差不多」
export const TREND_SAME_RANGE = 5;
export const TREND_COMPARE_MINUTES = 10;

// 「時間一直在跑」的檢查間隔；點的位置永遠用 Date.now() 推算，不靠計時器累加
export const TICK_MS = 15 * 1000;

// 第一次進入分頁的導覽是否看過
export const GUIDE_STORAGE_KEY = "sentientpet.emotionTrend.guideSeen";
