import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The front end lives in web/ and builds to dist/, which the API serves. In development, /api goes to the API
// started with `npm run dev:api`.
export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: { proxy: { "/api": `http://127.0.0.1:${process.env.PORT || 3000}` } },
});
