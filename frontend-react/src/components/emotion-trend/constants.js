// constants.js — 中、長期對話包的可調參數（改這裡即可，不用動元件）。

// 三條線各自的 sliding window 長度（分鐘）：每條線 = 最近 N 分鐘內綜合分數的平均
// 這裡是預設值；使用者可以在分頁上自己輸入（記在瀏覽器裡，見 useWindowSettings.js）
export const SHORT_WINDOW_MINUTES = 1;   // 短期：剛剛這幾分鐘的心情，起伏最大
export const MID_WINDOW_MINUTES = 5;     // 中期：這段對話的心情
export const LONG_WINDOW_MINUTES = 10;   // 長期：整體的心情基調，最平滑

// 使用者可以輸入的範圍（整數分鐘），且必須 短期 < 中期 < 長期
export const MIN_WINDOW_MINUTES = 1;
export const MAX_WINDOW_MINUTES = 30;

// 使用者設定的三條線時間存在瀏覽器的 key
export const WINDOWS_STORAGE_KEY = "sentientpet.emotionTrend.windows";

// 每一分鐘一個桶子；線上每分鐘一個點（對齊時鐘的整分鐘），「現在」那一分鐘也算一個桶子
export const SAMPLE_MINUTES = 1;

// 圖上 X 軸的長度 = 長期線的分鐘數，但最少 MIN_VIEW_MINUTES（太短圖上只剩一兩個點）
// 右端是現在，不能往回拖曳
export const MIN_VIEW_MINUTES = 5;

// 時間軸每隔幾分鐘標一次時間（對齊時鐘），依 X 軸長度決定：
//   10 分鐘以內每 1 分鐘、20 分鐘以內每 2 分鐘、其他每 5 分鐘；
//   面板太窄、標籤會擠在一起時，自動改用下一級（間隔至少 LABEL_MIN_PX 像素）
export const LABEL_STEPS = [
  { upTo: 10, every: 1 },
  { upTo: 20, every: 2 },
  { upTo: Infinity, every: 5 },
];
export const LABEL_MIN_PX = 36;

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
