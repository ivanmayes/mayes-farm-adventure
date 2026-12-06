#!/usr/bin/env node
/**
 * Frame-rate benchmark on a real GPU. Opens fixed views of the farm, lets each settle,
 * then times requestAnimationFrame with the frame-rate cap off, so a fast GPU isn't
 * hidden behind 60/120 Hz vsync.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node tools/perf.mjs --label webgl-main            # Chrome, headed, real GPU
 *   node tools/perf.mjs --label webgpu --query renderer=webgpu
 *
 * Writes perf-results/<label>.json and prints a table. Run on the machine you play on;
 * the cloud container only has a software renderer, so its numbers mean little.
 */
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? def : process.argv[i + 1]
}
const BASE = arg('url', 'http://localhost:4173')
const LABEL = arg('label', 'run')
const QUERY = arg('query', '')
const SECONDS = Number(arg('seconds', '6'))
const HEADLESS = process.argv.includes('--headless')

// x, metres above ground, z, yaw°, pitch° (same as the #cam= share link). Midday light.
const VIEWS = {
  farmstead: [30, 45, -420, 50, -10],
  creek: [-300, 70, 600, 0, -30],
  'west-bluff': [-60, 50, 330, 95, -12],
  'in-the-woods': [-300, 6, 600, 0, -4],
  overview: [0, 700, 1000, 0, -35],
}

const browser = await chromium.launch({
  channel: arg('channel', process.platform === 'darwin' ? 'chrome' : undefined),
  executablePath: process.env.PW_CHROMIUM_PATH || undefined,
  headless: HEADLESS,
  args: ['--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('console', (m) => m.type() === 'error' && console.error('  page:', m.text()))

const results = {}
for (const [name, cam] of Object.entries(VIEWS)) {
  await page.goto('about:blank') // a hash-only change wouldn't reload the game
  await page.goto(`${BASE}/?perf${QUERY ? '&' + QUERY : ''}#cam=${cam.join(',')}&time=11`)
  await page.waitForFunction(() => window.renderInfo, null, { timeout: 120_000 })
  await page.waitForTimeout(4000)
  const r = await page.evaluate(async (seconds) => {
    const times = []
    await new Promise((done) => {
      let last = performance.now()
      const end = last + seconds * 1000
      const tick = (t) => {
        times.push(t - last)
        last = t
        if (t < end) requestAnimationFrame(tick)
        else done()
      }
      requestAnimationFrame(tick)
    })
    times.shift()
    times.sort((a, b) => a - b)
    const q = (p) => times[Math.min(times.length - 1, Math.floor(p * times.length))]
    const info = window.renderInfo
    return {
      frames: times.length,
      fps: Math.round(1000 / q(0.5)),
      medianMs: +q(0.5).toFixed(2),
      p95Ms: +q(0.95).toFixed(2),
      drawCalls: info.calls ?? info.drawCalls,
      triangles: info.triangles,
      backend: window.__RENDERER__ ?? 'webgl (WebGLRenderer)',
    }
  }, SECONDS)
  results[name] = r
  console.log(`${name.padEnd(14)} ${String(r.fps).padStart(4)} fps  median ${r.medianMs} ms  p95 ${r.p95Ms} ms  ${r.drawCalls} draws  ${r.triangles} tris  [${r.backend}]`)
}
const gpu = await page.evaluate(async () => {
  const a = await navigator.gpu?.requestAdapter?.()
  return a?.info ? `${a.info.vendor} ${a.info.architecture} ${a.info.description}`.trim() : 'no WebGPU adapter'
})
await browser.close()
mkdirSync('perf-results', { recursive: true })
writeFileSync(`perf-results/${LABEL}.json`, JSON.stringify({ label: LABEL, query: QUERY, gpu, date: new Date().toISOString(), results }, null, 2))
console.log(`GPU: ${gpu}\nSaved perf-results/${LABEL}.json`)
