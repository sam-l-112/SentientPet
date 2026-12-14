import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // 本機開發時 /api 要轉送到的後端（預設是實驗室的正式網站）
  const target = env.VITE_PROXY_TARGET || "https://210.70.254.110:2237";

  return {
    plugins: [react()],
    server: {
      port: 5173,
      host: true, // 讓區網其他裝置也能連到 dev server（手機測試方便）
      // 開發用代理（只在 npm run dev 有效，npm run build 的正式網站不受影響）：
      // 登入 Cookie 是 SameSite=Strict，瀏覽器只會把它帶給「同一個網站」；
      // 所以讓瀏覽器只跟 localhost:5173 溝通，由 dev server 在背後把 /api 轉送到後端。
      proxy: {
        "/api": {
          target,
          changeOrigin: true,
          secure: false, // 接受自簽憑證
          configure: (proxy) => {
            // 後端會檢查請求來源（Origin）必須是網站本身，否則回 403；
            // 轉送時把來源改成後端的網址，本機才能登入
            proxy.on("proxyReq", (proxyReq) => {
              if (proxyReq.getHeader("origin")) proxyReq.setHeader("origin", target);
            });
          },
        },
      },
    },
  };
});
