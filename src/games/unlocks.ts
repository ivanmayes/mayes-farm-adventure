/**
 * Rewards unlocked by the family score boards (like Horsey Hustle's horses that
 * unlock at 1,250 m): each player (by character name) earns them with places and
 * records, and keeps them in the browser. The skins thread owns what each one
 * looks like and how it's worn (src/player); these are the rules and the ids.
 *
 *   farm-adventure:unlocks = { "<player name>": ["scarf-red", ...] }
 *
 * checkUnlocks(name) runs after every finished game and returns what's new,
 * so the results card can say "Unlocked: Gold scarf!".
 */
import type { ActivitySpec } from './activities'
import type { ScoreRow } from './scoreboard'

export interface Unlock {
  id: string
  name: string
  /** How to get it, for the Records room: "Hold a farm record". */
  how: string
}

/** What a player's standing looks like across every board. */
export interface Standing {
  /** Boards they're on (game@level). */
  boards: number
  /** Different games they're on any board of. */
  games: number
  /** Places in a top 3. */
  podiums: number
  /** Farm records held (first place). */
  records: number
  /** Farm records held on a game's hardest level. */
  hardRecords: number
  /** On the board on every level of at least one game with two or more levels. */
  everyLevel: boolean
  /** Game ids (ActivitySpec.id) they're on any board of, in a top 3 of, hold a record in, and hold the hardest level's record in. */
  on: string[]
  top3: string[]
  first: string[]
  firstHard: string[]
}

/** Everyone has these from the start, so every kid has something to wear and something to swap. */
export const FREE_UNLOCKS = ['scarf-red', 'cape-blue', 'top-stripes', 'top-star', 'pants-jeans', 'pants-jean-shorts', 'head-bow', 'head-band']

// Families of games, by ActivitySpec.id, for prizes that go with a game.
const RACE = /^race-/, FOOT_RACE = /^race-.*-foot$/, TRACTOR_RACE = /^race-.*-tractor$/, VEHICLE_RACE = /^race-.*-(atv|pickup|tractor)$/
const DRONE = /^drone-/, CLIMB = /^(climb-|bluff-run$)/, POND = /^(skip-it|big-splash)$/, SWING = /^swing-(jump|shoe-kick)$/
const TRAMPOLINE = /^(flip-challenge|copy-me|trick-streak|sky-stars)$/, HORSES = /^(rodeo|barrel-race|ridge-rings)$/
const one = (id: string) => new RegExp(`^${id}$`)
const any = (ids: string[], re: RegExp) => ids.some((id) => re.test(id))

type Rule = Unlock & { earned: (s: Standing) => boolean }
const on = (id: string, name: string, how: string, re: RegExp): Rule => ({ id, name, how, earned: (s) => any(s.on, re) })
const top3 = (id: string, name: string, how: string, re: RegExp): Rule => ({ id, name, how, earned: (s) => any(s.top3, re) })
const first = (id: string, name: string, how: string, re: RegExp): Rule => ({ id, name, how, earned: (s) => any(s.first, re) })

/**
 * Ids match the skins thread's COSMETIC_IDS (src/player/characters/cosmetics.ts), which draws them.
 * Easiest first: getting on a board wins everyday clothes, a top 3 the nicer ones, records the showy ones,
 * and the silly costumes want records on the hardest levels.
 */
export const UNLOCKS: Rule[] = [
  { id: 'scarf-blue', name: 'Blue scarf', how: 'Get on any score board', earned: (s) => s.boards >= 1 },
  { id: 'cape-red', name: 'Red cape', how: 'Make the top 3 on any board', earned: (s) => s.podiums >= 1 },
  { id: 'scarf-gold', name: 'Gold scarf', how: 'Hold a farm record', earned: (s) => s.records >= 1 },
  { id: 'outfit-sunset', name: 'Sunset outfit', how: 'Make the top 3 on 5 boards', earned: (s) => s.podiums >= 5 },
  { id: 'outfit-rainbow', name: 'Rainbow outfit', how: 'Get on every level of one game', earned: (s) => s.everyLevel },
  { id: 'outfit-forest', name: 'Forest outfit', how: 'Get on the boards of 8 different games', earned: (s) => s.games >= 8 },
  { id: 'cape-green', name: 'Green cape', how: 'Hold 3 farm records at once', earned: (s) => s.records >= 3 },
  { id: 'outfit-night', name: 'Night outfit', how: 'Get on 20 boards', earned: (s) => s.boards >= 20 },
  { id: 'cape-gold', name: 'Gold cape', how: 'Hold a farm record on a hardest level', earned: (s) => s.hardRecords >= 1 },

  // Shirts
  on('top-fish', 'Fishing tee', 'Get on the Fishing Derby board', one('fishing-derby')),
  on('top-flannel', 'Farm flannel', 'Get on the Bale Dash board', one('bale-dash')),
  on('top-gingham', 'Gingham shirt', 'Get on the Egg Raid board', one('egg-raid')),
  on('top-dots', 'Polka dot tee', 'Get on the Garden Guard board', one('garden-guard')),
  on('top-camo', 'Camo shirt', 'Get on the Hay Bale Range board', one('hay-bale-range')),
  on('top-baseball', 'Baseball tee', 'Get on the Knock the Cans board', one('knock-cans')),
  on('top-sailor', 'Sailor stripes', 'Get on a rock skipping or splash board', POND),
  on('top-tiedye', 'Tie-dye tee', 'Get on a trampoline board', TRAMPOLINE),
  on('top-tank', 'Climber tank', 'Get on a climbing board', CLIMB),
  on('top-tractor', 'Tractor tee', 'Get on a tractor race board', TRACTOR_RACE),
  { id: 'top-heart', name: 'Heart top', how: 'Get on the boards of 3 different games', earned: (s) => s.games >= 3 },
  top3('top-dino', 'Dino tee', 'Make the top 3 in Worm Hunt', one('worm-hunt')),
  top3('top-newyork', 'New York sweatshirt', 'Make the top 3 in a foot race', FOOT_RACE),
  first('top-bolt', 'Lightning tee', 'Hold a record in any race', RACE),

  // Pants
  on('pants-track', 'Track pants', 'Get on any race board', RACE),
  on('pants-dots', 'Dotty leggings', 'Get on a tree swing board', SWING),
  { id: 'pants-pajama', name: 'Pajama pants', how: 'Get on the boards of 5 different games', earned: (s) => s.games >= 5 },
  { id: 'pants-gym', name: 'Gym shorts', how: 'Get on 10 boards', earned: (s) => s.boards >= 10 },
  top3('pants-ripped', 'Ripped jeans', 'Make the top 3 on a climbing board', CLIMB),
  top3('pants-overalls', 'Overalls', 'Make the top 3 in Bale Dash', one('bale-dash')),
  top3('pants-camo', 'Camo pants', 'Make the top 3 at the Hay Bale Range', one('hay-bale-range')),
  top3('pants-khaki', 'Khaki shorts', 'Make the top 3 in the Fishing Derby', one('fishing-derby')),
  top3('pants-capri', 'Pink capris', 'Make the top 3 in rock skipping or splash', POND),
  top3('pants-rainbow', 'Rainbow leggings', 'Make the top 3 on a tree swing board', SWING),
  top3('pants-stars', 'Starry pants', 'Make the top 3 on a trampoline board', TRAMPOLINE),

  // Hair and head
  { id: 'head-clips', name: 'Star clips', how: 'Get on 3 boards', earned: (s) => s.boards >= 3 },
  on('head-cat', 'Cat ears', 'Get on the Mouse Hunt board', one('mouse-hunt')),
  on('head-bunny', 'Bunny ears', 'Get on the Honey Hunt board', one('honey-hunt')),
  on('head-cowboy', 'Cowboy hat', 'Get on a horse game board', HORSES),
  on('head-beanie', 'Bobble hat', 'Get on a drone board', DRONE),
  top3('head-flowers', 'Flower crown', 'Make the top 3 in Garden Guard', one('garden-guard')),
  top3('head-cap', 'Ball cap', 'Make the top 3 in Knock the Cans', one('knock-cans')),
  top3('head-propeller', 'Propeller cap', 'Make the top 3 on a drone board', DRONE),
  { id: 'head-leopard', name: 'Leopard headband', how: 'Make the top 3 on 3 boards', earned: (s) => s.podiums >= 3 },
  { id: 'head-party', name: 'Party hat', how: 'Make the top 3 on 10 boards', earned: (s) => s.podiums >= 10 },
  first('head-shades', 'Sunglasses', 'Hold a rock skipping or splash record', POND),
  first('head-helmet', 'Riding helmet', 'Hold a record in an ATV, pickup or tractor race', VEHICLE_RACE),
  { id: 'head-tiara', name: 'Tiara', how: 'Hold 5 farm records at once', earned: (s) => s.records >= 5 },
  { id: 'head-wizard', name: 'Wizard hat', how: 'Hold 2 hardest-level records at once', earned: (s) => s.hardRecords >= 2 },
  { id: 'head-halo', name: 'Halo', how: 'Get on the boards of 15 different games', earned: (s) => s.games >= 15 },

  // Silly costumes: the hard ones
  { id: 'suit-cow', name: 'Cow suit', how: 'Make the top 3 in both Rodeo and Barrel Race', earned: (s) => any(s.top3, one('rodeo')) && any(s.top3, one('barrel-race')) },
  { id: 'suit-chicken', name: 'Chicken suit', how: 'Hold the Egg Raid record on its hardest level', earned: (s) => any(s.firstHard, one('egg-raid')) },
  { id: 'suit-space', name: 'Spacesuit', how: 'Hold a drone record on Pro', earned: (s) => any(s.firstHard, DRONE) },
  { id: 'suit-hero', name: 'Superhero suit', how: 'Hold hardest-level records in 3 different games', earned: (s) => s.firstHard.length >= 3 },
  { id: 'suit-knight', name: 'Knight armour', how: 'Hold 8 farm records at once', earned: (s) => s.records >= 8 },
]
const KEY = 'farm-adventure:unlocks'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
function readAll(): Record<string, string[]> {
  try {
    const v = JSON.parse(storage()?.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}
function writeAll(v: Record<string, string[]>) {
  try {
    storage()?.setItem(KEY, JSON.stringify(v))
  } catch {
    /* storage blocked: unlocks last this visit */
  }
}

/** A player's unlocked ids. */
export const unlockedBy = (name: string): string[] => [...FREE_UNLOCKS, ...(readAll()[name] ?? [])]
export const isUnlocked = (name: string, id: string) => unlockedBy(name).includes(id)

/** Where `name` stands across the given boards. `boardOf(spec, level)` reads a board (activities.boardFor). */
export function standingOf(name: string, games: ActivitySpec[], boardOf: (spec: ActivitySpec, level: string | null) => ScoreRow[]): Standing {
  const s: Standing = { boards: 0, games: 0, podiums: 0, records: 0, hardRecords: 0, everyLevel: false, on: [], top3: [], first: [], firstHard: [] }
  for (const g of games) {
    const levels = g.difficulty?.levels.map((l) => l.id) ?? [null]
    let onAny = false, onAll = levels.length >= 2, top = false, won = false
    levels.forEach((lv, i) => {
      const rows = boardOf(g, lv)
      const at = rows.findIndex((r) => r.name === name)
      if (at < 0) { onAll = false; return }
      onAny = true
      s.boards++
      if (at < 3) { s.podiums++; top = true }
      if (at === 0) {
        s.records++
        won = true
        if (lv !== null && i === levels.length - 1) { s.hardRecords++; s.firstHard.push(g.id) }
      }
    })
    if (onAny) { s.games++; s.on.push(g.id) }
    if (top) s.top3.push(g.id)
    if (won) s.first.push(g.id)
    if (onAll) s.everyLevel = true
  }
  return s
}

/** Unlocks anything newly earned by `name`; returns the new ones (first earned first). */
export function checkUnlocks(name: string, standing: Standing): Unlock[] {
  const all = readAll()
  const have = new Set(all[name] ?? [])
  const fresh = UNLOCKS.filter((u) => !have.has(u.id) && u.earned(standing))
  if (!fresh.length) return []
  all[name] = [...have, ...fresh.map((u) => u.id)]
  writeAll(all)
  return fresh.map(({ id, name: n, how }) => ({ id, name: n, how }))
}
