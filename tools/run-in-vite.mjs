// Runs a TypeScript file through Vite's SSR loader, so modules that use
// import.meta.env (asset URLs) also work in Node.  node tools/run-in-vite.mjs tools/check-character.ts
import { createServer } from 'vite'
import { resolve } from 'node:path'
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
try {
  await server.ssrLoadModule(resolve(process.argv[2]))
} finally {
  await server.close()
}
