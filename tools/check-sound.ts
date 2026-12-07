/**
 * Headless check of the music and sound mix: every music and sample file exists,
 * every game place has a tune, and the music director rests between area pieces,
 * waits before switching area, plays a game's tune on the countdown and gives the
 * area back after the results.
 *   npm run check:sound
 */
import { existsSync, readdirSync } from 'node:fs'
import { TRACKS, AREA_MUSIC, gameTrack, musicDirector, musicState, setEndsAt, REST, AREA_SETTLE, AFTER_GAME_REST, type MusicInput } from '../src/audio/music.ts'
import { PLACES } from '../src/world/places.ts'
import { TRIM } from '../src/audio/mixer.ts'

let failed = 0
function check(ok: boolean, what: string) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failed++
}

// --- Files
for (const [id, t] of Object.entries(TRACKS)) check(existsSync(`public/audio/music/${t.file}.webm`), `music file for ${id}`)
const used = new Set(Object.values(TRACKS).map((t) => t.file + '.webm'))
for (const f of readdirSync('public/audio/music')) check(used.has(f), `music/${f} is used`)
const sfx = readdirSync('public/audio/sfx')
for (const s of ['step-grass', 'step-gravel', 'step-wood', 'step-stone', 'cow', 'horse', 'donkey', 'hen', 'rooster', 'goose', 'crow', 'owl']) {
  check(sfx.some((f) => f.startsWith(s + '-')), `samples for ${s}`)
}
check(existsSync('public/audio/CREDITS.md'), 'credits file')
for (const pool of Object.values(AREA_MUSIC)) for (const t of pool) check(t in TRACKS, `area track ${t} exists`)

// --- Every game place gets its own tune (not the catch-all), and similar games share.
for (const p of PLACES.filter((p) => p.kind === 'game')) {
  const t = gameTrack(p.id, 'x')
  check(t in TRACKS, `${p.id} plays ${t}`)
}
check(gameTrack('snake-den', 'egg-raid') === 'sneaky', 'Egg Raid is sneaky')
check(gameTrack(undefined, 'race-thing') === 'runamok', 'a race without a place still races')

// --- Mix: engines sit under game sounds, music under everything.
check(TRIM.engines < TRIM.effects && TRIM.music < TRIM.ambience, 'engines under effects, music lowest')

// --- Director
const at = (now: number, o: Partial<MusicInput> = {}): MusicInput => ({ now, area: 'home', game: null, title: false, records: false, ...o })
let c = musicDirector(at(0, { title: true }))
check(c?.track === 'figleaf' && c.loop, 'start screen plays Fig Leaf Rag on a loop')
c = musicDirector(at(5))
check(c?.track === null, 'Play: the title music fades')
check(musicDirector(at(6)) === null, 'a short rest after the title')
c = musicDirector(at(10))
check(!!c?.track && AREA_MUSIC.home.includes(c.track) && !c.loop, `then a farmstead piece (${c?.track}), once through`)
setEndsAt(130)
// Walk into the woods: nothing changes until you've stayed AREA_SETTLE seconds.
check(musicDirector(at(20, { area: 'woods' })) === null, 'just into the woods: keep playing')
const woodsPiece = AREA_MUSIC.woods.some((t) => AREA_MUSIC.home.includes(t))
c = musicDirector(at(20 + AREA_SETTLE + 1, { area: 'woods' }))
check(woodsPiece || (!!c?.track && AREA_MUSIC.woods.includes(c.track)), `stayed in the woods: crossfade to ${c?.track}`)
setEndsAt(40)
c = musicDirector(at(41, { area: 'woods' }))
check(c?.track === null && musicState.restUntil >= 41 + REST[0] && musicState.restUntil <= 41 + REST[1], 'piece over: a rest of 40-100 s')
check(musicDirector(at(60, { area: 'woods' })) === null, 'still resting')
// A game interrupts the rest.
c = musicDirector(at(61, { game: { place: 'whack', id: 'whack', phase: 'countdown' } }))
check(c?.track === 'fluffing' && c.loop, 'Garden Guard countdown starts Fluffing a Duck, looping')
check(musicDirector(at(70, { game: { place: 'whack', id: 'whack', phase: 'running' } })) === null, 'keeps playing while it runs')
c = musicDirector(at(100))
check(c?.track === null && musicState.restUntil === 100 + AFTER_GAME_REST, 'game over: fade, rest for the results')
c = musicDirector(at(100 + AFTER_GAME_REST + 0.5, { area: 'fields' }))
check(!!c?.track && AREA_MUSIC.fields.includes(c.track), `then the area again (${c?.track})`)
c = musicDirector(at(120, { records: true }))
check(c?.track === 'lobby', 'records room plays Lobby Time')

if (failed) process.exitCode = 1
console.log(failed ? `${failed} FAILED` : 'all ok')
