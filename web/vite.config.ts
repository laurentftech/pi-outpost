import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// Dev backend port, as pi-outpost.config.dev.json sets it (3142: WSL often holds 3141, the
// default port of an installed pi-outpost); override with PI_OUTPOST_PORT when the server runs elsewhere.
const port = process.env.PI_OUTPOST_PORT ?? '3142'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      // The application, and the poster editor frame the file viewer hosts.
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        posterEditor: fileURLToPath(new URL('./poster-editor.html', import.meta.url)),
      },
    },
  },
  server: {
    proxy: {
      '/ws': {
        target: `ws://127.0.0.1:${port}`,
        ws: true,
      },
      '/branding': `http://127.0.0.1:${port}`,
      '/health': `http://127.0.0.1:${port}`,
      '/files': `http://127.0.0.1:${port}`,
      '/devices': `http://127.0.0.1:${port}`,
      '/pair': `http://127.0.0.1:${port}`,
      '/transcribe': `http://127.0.0.1:${port}`,
    },
  },
})
