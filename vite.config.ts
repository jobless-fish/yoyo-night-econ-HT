import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  build: {
    outDir: "dist/client",
  },
  server: {
    host: "0.0.0.0",
    allowedHosts: ["terminal.local"],
    // 팀원(형준) 서버로 /api 요청을 대신 전달한다. 배포에서는 vercel.json 이 같은 일을 한다.
    proxy: {
      "/api": { target: "https://wbsrt5vs5jmxxuy6walhn2trsu0inikx.lambda-url.ap-northeast-2.on.aws", changeOrigin: true, secure: true },
    },
  },
  plugins: [react()],
});
