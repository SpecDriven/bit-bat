import { cloudflare } from "@cloudflare/vite-plugin"
import { defineConfig } from "vite"

export default defineConfig({
  // The Cloudflare plugin reads cloudflare.config.ts and makes `vite build`
  // emit the Build Output that `cf deploy` uploads.
  plugins: [cloudflare()],
  build: { target: "es2022" }
})
