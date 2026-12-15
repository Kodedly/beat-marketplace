import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Forward API calls to the beat marketplace server (port 5001, not the chat app's 5000)
    proxy: {
      "/api": "http://localhost:5001",
    },
  },
});