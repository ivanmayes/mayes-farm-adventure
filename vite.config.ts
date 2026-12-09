import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { multiplayer } from './server/vitePlugin.ts'

// https://vite.dev/config/
export default defineConfig({
  // multiplayer(): the shared farm's room at /mp (docs/multiplayer.md).
  plugins: [react(), multiplayer()],
})
