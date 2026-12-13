import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // `npm run dev` proxies API calls to a locally running backend (uvicorn on :8000)
  server: { port: 5173, proxy: { "/v1": "http://localhost:8000" } },
  test: { environment: "jsdom", globals: true },
});
