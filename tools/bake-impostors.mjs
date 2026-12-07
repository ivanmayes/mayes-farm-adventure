/**
 * Bakes the far-tree impostor atlases (see "Far impostors" in src/scene/Forest.tsx) and saves them
 * as public/textures/tree-impostors.webp (colour) + tree-impostors-normal.webp, and
 * src/scene/treeImpostors.json. Run after changing the tree
 * models or the impostor settings:
 *
 *   npm run models:impostors          (builds, serves and bakes; any GPU works, a real one is faster)
 */
import { chromium } from 'playwright'
import { spawn, execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const PORT = 4179
execSync('npx vite build', { stdio: 'inherit' })
const server = spawn('node_modules/.bin/vite', ['preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2500))
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH, args: ['--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
  page.on('console', (m) => m.type() === 'error' && console.error('page:', m.text()))
  await page.goto(`http://localhost:${PORT}/?test&bakeimpostors`)
  await page.waitForFunction(() => window.impostorBake, null, { timeout: 30 * 60_000, polling: 2000 })
  const { color, normal, json } = await page.evaluate(() => window.impostorBake)
  const save = (file, url) => writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'))
  save('public/textures/tree-impostors.webp', color)
  save('public/textures/tree-impostors-normal.webp', normal)
  writeFileSync('src/scene/treeImpostors.json', JSON.stringify(json, null, 1) + '\n')
  console.log(`Saved ${json.frames.length} tree models (${((color.length + normal.length) * 0.75 / 1e6).toFixed(1)} MB)`)
} finally {
  await browser.close()
  server.kill()
}
