#!/usr/bin/env -S npx tsx
/**
 * Claude plays the mini games like a person and writes down how it went.
 *
 *   npm run dogfood                                   # every trampoline game, as bot, adult and kid
 *   npm run dogfood -- --game sky-stars --as kid --clip
 *   npm run dogfood -- --as kid --seeds 5             # five kid runs per game, for hit rates
 *   npm run dogfood -- --game swing-jump --as kid --swing easy --clip --draw-every 6
 *
 * Options:
 *   --game <id,...>   flip-challenge, trick-streak, sky-stars, copy-me (default: all trampoline games);
 *                     drone-hay, drone-creek, drone-bluff (Haw's drone, tests/dogfood/drone.ts);
 *                     or the swing: swing-free, swing-jump, swing-shoe-kick
 *   --assist <a>      drone assist: easy, pro (default easy)
 *   --swing <l>       tree swing level: easy, pro (default easy)
 *   --draw-every <n>  draw only every n-th frame (in the cloud ~1 s a frame: try 6)
 *   --as <p,...>      bot, adult, kid (tests/dogfood/kit.ts PLAYERS; default: all three)
 *   --level <l>       trampoline assist: little, normal, pro (default normal)
 *   --seeds <n>       runs per game and player, seeds 1..n (default 1)
 *   --clip            record clip.mp4 of each run (30 fps, needs ffmpeg)
 *   --url <base>      a running build (default: builds and serves one on port 4175)
 *   --headed          show the browser window
 *   --no-trick-pump   don't pump on bounces with a trick (by default the bot pumps every landing, as players do)
 *
 * Writes dogfood-runs/<time>/<game>-<player>-s<seed>/ with run.json, log.txt and
 * clip.mp4, plus summary.md for the whole batch. Uses the real GPU through Chrome
 * on a Mac; in the cloud it falls back to software rendering, which works but is slow.
 */
import { chromium } from '@playwright/test'
import { spawn, execSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Session, PLAYERS } from '../tests/dogfood/kit'
import { playTrampolineGame, type GameRun } from '../tests/dogfood/trampoline'
import { playDroneGame, type DroneRun } from '../tests/dogfood/drone'
import { playSwingGame, type SwingRun } from '../tests/dogfood/swing'

const arg = (name: string, def = '') => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? def : process.argv[i + 1]
}
const flag = (name: string) => process.argv.includes(`--${name}`)

const GAMES = arg('game', 'flip-challenge,trick-streak,sky-stars,copy-me').split(',')
const WHO = arg('as', 'bot,adult,kid').split(',')
const LEVEL = arg('level', 'normal') as 'little' | 'normal' | 'pro'
const SEEDS = Number(arg('seeds', '1'))
const ASSIST = arg('assist', 'easy') as 'easy' | 'pro'
const SWING_LEVEL = arg('swing', 'easy') as 'easy' | 'pro'
const DRAW_EVERY = Number(arg('draw-every', '0')) || undefined
const CLIP = flag('clip')
let base = arg('url')

let server: ChildProcess | null = null
if (!base) {
  if (!flag('no-build')) execSync('npm run build', { stdio: 'inherit' })
  server = spawn('npx', ['vite', 'preview', '--port', '4175', '--strictPort'], { stdio: 'ignore' })
  base = 'http://localhost:4175'
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base)).ok) break } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
}

const mac = process.platform === 'darwin'
const browser = await chromium.launch({
  channel: mac ? 'chrome' : undefined,
  executablePath: process.env.PW_CHROMIUM_PATH || undefined,
  headless: !flag('headed'),
  args: mac ? ['--ignore-gpu-blocklist', '--enable-gpu'] : ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader'],
})
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const root = join('dogfood-runs', stamp)
mkdirSync(root, { recursive: true })

interface Row { game: string; who: string; seed: number; run: GameRun; swing?: SwingRun; dir: string; clip: string | null; wallS: number }
const rows: Row[] = []
interface DroneRow { game: string; who: string; seed: number; run: DroneRun; dir: string; clip: string | null; wallS: number }
const droneRows: DroneRow[] = []
let gpu = ''
try {
  for (const game of GAMES) {
    for (const who of WHO) {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const skill = PLAYERS[who]
        if (!skill) throw new Error(`unknown player ${who}`)
        const dir = join(root, `${game}-${who}-s${seed}`)
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
        page.on('pageerror', (e) => console.error(`  page error: ${e.message}`))
        const s = new Session(page, skill, seed, CLIP ? { dir } : undefined, { drawEvery: DRAW_EVERY })
        const wall = Date.now()
        if (game.startsWith('drone-')) {
          let run: DroneRun
          try {
            run = await playDroneGame(s, base, game, ASSIST)
          } catch (e) {
            s.note(`stopped: ${(e as Error).message}`)
            run = { game, result: null, seconds: 0, rings: 0, bumps: 0, leafHits: 0, stuckS: 0, topSpeed: 0 }
          }
          const clip = s.finishClip()
          s.save(dir, { game, assist: ASSIST, seed, ...run })
          await page.close()
          const row = { game, who, seed, run, dir, clip, wallS: Math.round((Date.now() - wall) / 1000) }
          droneRows.push(row)
          const res = run.result ? `${run.result.value}${run.result.completed ? '' : ' (not finished)'}` : 'no result'
          console.log(`${game.padEnd(15)} ${who.padEnd(6)} s${seed}  ${String(res).padEnd(18)} rings ${run.rings}, bumps ${run.bumps}, leaves ${run.leafHits}, stuck ${run.stuckS}s, top ${run.topSpeed} m/s  ${run.seconds}s game, ${row.wallS}s wall`)
          continue
        }
        let run: GameRun
        let swing: SwingRun | undefined
        try {
          if (game.startsWith('swing')) {
            swing = await playSwingGame(s, base, game, SWING_LEVEL)
            run = { game, result: swing.result, bounces: [], seconds: swing.seconds }
          } else run = await playTrampolineGame(s, base, game, LEVEL, { trickPump: !flag('no-trick-pump') })
        } catch (e) {
          s.note(`stopped: ${(e as Error).message}`)
          run = { game, result: null, bounces: [], seconds: 0 }
        }
        if (!gpu) gpu = await page.evaluate(() => {
          const gl = document.createElement('canvas').getContext('webgl2')
          const ext = gl?.getExtension('WEBGL_debug_renderer_info')
          return ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown'
        })
        const clip = s.finishClip()
        s.save(dir, swing ? { game, level: SWING_LEVEL, seed, ...swing } : { game, level: LEVEL, seed, ...run })
        await page.close()
        const row = { game, who, seed, run, swing, dir, clip, wallS: Math.round((Date.now() - wall) / 1000) }
        rows.push(row)
        console.log(line(row))
      }
    }
  }
} finally {
  await browser.close()
  server?.kill()
}

function stats(r: GameRun) {
  const tried = r.bounces.filter((b) => b.tried)
  const landed = tried.filter((b) => b.landed === b.tried && b.grade === 'clean').length
  const wobbly = r.bounces.filter((b) => b.grade === 'wobbly').length
  const flops = r.bounces.filter((b) => b.grade === 'flop').length
  const accidental = r.bounces.filter((b) => !b.tried && b.landed).length
  const top = Math.max(0, ...r.bounces.map((b) => b.speed))
  return { tried: tried.length, landed, wobbly, flops, accidental, top }
}

function swingLine(r: Row) {
  const sw = r.swing!
  const res = sw.result ? `${sw.result.value}${sw.result.completed ? '' : ' (not finished)'}` : 'no result'
  const each = sw.jumps.map((j) => `${j.ampDeg}°/${Number.isNaN(j.releaseDeg) ? '?' : j.releaseDeg}° ${j.distance !== null ? `${j.distance} m` : j.callout || '-'}`).join(', ')
  const pumps = Object.entries(sw.pumps).map(([k, v]) => `${v} ${k}`).join(', ')
  return `${r.game.padEnd(15)} ${r.who.padEnd(6)} s${r.seed}  score ${String(res).padEnd(10)} [${each}]  pumps: ${pumps}  ${sw.seconds}s game, ${r.wallS}s wall`
}

function line(r: Row) {
  if (r.swing) return swingLine(r)
  const st = stats(r.run)
  const res = r.run.result ? `${r.run.result.value}${r.run.result.completed ? '' : ' (not finished)'}` : 'no result'
  return `${r.game.padEnd(15)} ${r.who.padEnd(6)} s${r.seed}  score ${String(res).padEnd(18)} tricks ${st.landed}/${st.tried} clean, ${st.wobbly} wobbly, ${st.flops} flops, ${st.accidental} unplanned  top ${st.top} m/s  ${r.run.seconds}s game, ${r.wallS}s wall`
}

const md = [
  `# Dogfood run ${stamp}`,
  '',
  `Trampoline level: ${LEVEL}. GPU: ${gpu}. Seeds per player: ${SEEDS}.`,
  '',
  '| Game | Player | Seed | Score | Clean / tried | Wobbly | Flops | Unplanned tricks | Top speed | Clip |',
  '|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map((r) => {
    const st = stats(r.run)
    const res = r.run.result ? `${r.run.result.value}${r.run.result.completed ? '' : ' (not finished)'}` : 'no result'
    return `| ${r.game} | ${r.who} | ${r.seed} | ${res} | ${st.landed} / ${st.tried} | ${st.wobbly} | ${st.flops} | ${st.accidental} | ${st.top} m/s | ${r.clip ? `[clip](${r.clip.replace(root + '/', '')})` : ''} |`
  }),
  ...(droneRows.length ? [
    `Drone assist: ${ASSIST}. Score is the time in seconds (lower is better).`,
    '',
    '| Game | Player | Seed | Result | Rings | Bumps | Leaf hits | Longest stuck | Top speed | Clip |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...droneRows.map((r) => `| ${r.game} | ${r.who} | ${r.seed} | ${r.run.result ? `${r.run.result.value}${r.run.result.completed ? '' : ' (not finished)'}` : 'no result'} | ${r.run.rings} | ${r.run.bumps} | ${r.run.leafHits} | ${r.run.stuckS} s | ${r.run.topSpeed} m/s | ${r.clip ? `[clip](${r.clip.replace(root + '/', '')})` : ''} |`),
    '',
  ] : []),
  '',
  ...(rows.some((r) => r.swing) ? [
    `Tree swing level: ${SWING_LEVEL}. Each jump or boot: swing height / angle at let-go, then distance or what the boot scored.`,
    '',
    ...rows.filter((r) => r.swing).map((r) => `- ${swingLine(r)}`),
    '',
  ] : []),
  'Players (tests/dogfood/kit.ts):',
  ...WHO.map((w) => `- **${w}**: ${PLAYERS[w].about}. Sees ${PLAYERS[w].lagMs} ms late, reacts in ${PLAYERS[w].reactMs} ms, timing ±${PLAYERS[w].jitterMs} ms, misses ${Math.round(PLAYERS[w].missRate * 100)}% of presses.`),
  '',
]
writeFileSync(join(root, 'summary.md'), md.join('\n'))
console.log(`\nWrote ${join(root, 'summary.md')}`)
