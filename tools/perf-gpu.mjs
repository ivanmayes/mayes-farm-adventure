#!/usr/bin/env node
/**
 * Frame-time benchmark on a real GPU. Opens fixed views of the farm in `?perfgpu` mode, where
 * the game only draws when asked: each frame is drawn, then the benchmark waits for the GPU
 * to finish it (src/debug/perfHooks.tsx). That gives the true cost of a frame, which vsync
 * and the browser's frame pacing would otherwise hide.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node tools/perf-gpu.mjs --label before
 *   node tools/perf-gpu.mjs --label webgl2 --query renderer=webgl     (WebGPURenderer's WebGL 2 path)
 *   node tools/perf-gpu.mjs --label sweep --sweep                     (stress ladder, src/debug/stress.ts)
 *
 * Options: --frames 240 (measured per view), --rounds 2 (views are repeated, best round kept),
 * --dpr 2, --headless, --channel chromium. Writes perf-results/<label>.json.
 * Run it on the machine you play on: the cloud container only has a software renderer.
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
const FRAMES = Number(arg('frames', process.argv.includes('--sweep') ? '150' : '240'))
const ROUNDS = Number(arg('rounds', process.argv.includes('--sweep') ? '1' : '2'))
const DPR = Number(arg('dpr', '2'))
const WARMUP = Number(arg('warmup', '60'))
const HEADLESS = process.argv.includes('--headless')

// --sweep: push the scene harder step by step (src/debug/stress.ts) on a few views.
const SWEEP = process.argv.includes('--sweep')
const CONFIGS = SWEEP
  ? {
      game: '',
      'trees x2': 'trees=2',
      'trees x4': 'trees=4',
      'trees x4 + understory x4': 'trees=4&understory=4',
      'detail radius x2': 'near=90&mid=320',
      'all of it + 8k shadows': 'trees=4&understory=4&near=90&mid=320&shadow=8192',
    }
  : { game: '' }

// x, metres above ground, z, yaw°, pitch° (same as the #cam= share link). Late-morning light.
const ONLY = arg('views', SWEEP ? 'creek,farmstead,in-the-woods' : '')
const VIEWS_ALL = {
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
  // No vsync or frame-rate cap: otherwise Chrome holds each new canvas frame to the display rate.
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: DPR })
page.on('console', (m) => m.type() === 'error' && console.error('  page:', m.text()))

const q = (arr, p) => [...arr].sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor(p * arr.length))]
const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length

const VIEWS = Object.fromEntries(Object.entries(VIEWS_ALL).filter(([k]) => !ONLY || ONLY.split(',').includes(k)))
const results = {}
for (const [config, stress] of Object.entries(CONFIGS)) {
  for (let round = 0; round < ROUNDS; round++) {
    for (const [name, cam] of Object.entries(VIEWS)) {
      const query = [QUERY, stress].filter(Boolean).join('&')
      await page.goto('about:blank') // a hash-only change wouldn't reload the game
      await page.goto(`${BASE}/?perfgpu&perf${query ? '&' + query : ''}#cam=${cam.join(',')}&time=10`)
      await page.waitForFunction(() => window.perfFrame, null, { timeout: 180_000 })
      // Warm up: shader compiles, texture uploads, forest LOD sorting.
      const r = await page.evaluate(async ([frames, warmup]) => {
        for (let i = 0; i < warmup; i++) await window.perfFrame()
        const cpu = [], render = [], total = []
        let last
        for (let i = 0; i < frames; i++) {
          last = await window.perfFrame()
          cpu.push(last.cpu)
          render.push(last.render)
          total.push(last.total)
        }
        return { cpu, render, total, drawCalls: last.draws, triangles: last.triangles, backend: window.__RENDERER__ ?? 'webgl (WebGLRenderer)' }
      }, [FRAMES, WARMUP])
      const row = {
        medianMs: +q(r.total, 0.5).toFixed(2),
        meanMs: +mean(r.total).toFixed(2),
        p95Ms: +q(r.total, 0.95).toFixed(2),
        cpuMedianMs: +q(r.cpu, 0.5).toFixed(2),
        renderCpuMedianMs: +q(r.render, 0.5).toFixed(2),
        drawCalls: r.drawCalls,
        triangles: r.triangles,
        backend: r.backend,
      }
      row.fps = Math.round(1000 / row.medianMs)
      const key = SWEEP ? `${config} | ${name}` : name
      const prev = results[key]
      if (!prev || row.medianMs < prev.medianMs) results[key] = row
      console.log(`r${round + 1} ${key.padEnd(SWEEP ? 42 : 13)} median ${String(row.medianMs).padStart(6)} ms (${row.fps} fps)  p95 ${row.p95Ms}  cpu ${row.cpuMedianMs} (draw submit ${row.renderCpuMedianMs})  ${row.drawCalls} draws  ${(row.triangles / 1e6).toFixed(2)}M tris  [${row.backend}]`)
    }
  }
}
const gpu = await page.evaluate(async () => {
  const a = await navigator.gpu?.requestAdapter?.()
  return a?.info ? `${a.info.vendor} ${a.info.architecture} ${a.info.description}`.trim() : 'no WebGPU adapter'
})
await browser.close()
mkdirSync('perf-results', { recursive: true })
writeFileSync(`perf-results/${LABEL}.json`, JSON.stringify({ label: LABEL, query: QUERY, dpr: DPR, gpu, date: new Date().toISOString(), results }, null, 2))
console.log(`GPU: ${gpu}\nBest of ${ROUNDS} rounds saved to perf-results/${LABEL}.json`)
