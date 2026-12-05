// Runs a TypeScript file through Vite's SSR loader, so modules that use
// import.meta.env (asset URLs) also work in Node.  node tools/run-in-vite.mjs tools/check-character.ts
import { createServer } from 'vite'
import { resolve } from 'node:path'
// A few browser globals that game modules read at load time (URL hash options).
globalThis.location ??= new URL('http://localhost/')
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
try {
  await server.ssrLoadModule(resolve(process.argv[2]))
} finally {
  await server.close()
}
