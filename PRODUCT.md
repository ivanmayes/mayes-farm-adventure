# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Ivan's kids and family, playing on a Mac browser (keyboard and mouse, sometimes a gamepad or touch). Several are early readers, so the game should read through pictures first and words second. Ivan also plays it constantly as the builder, testing each change. Ivan confirmed (2026-12-05) the HUD serves both equally: a clean kid-facing HUD by default, builder tools one key away.

## Product Purpose
A 3D adventure set on the family's real farm in the Arkansas Ozarks, built from USGS survey terrain. Kids walk, swim, fly and drive around a place they know, and play mini games the kids chose themselves (trampoline, bluff climbing, fishing, racing and more). Success is the kids recognising their farm and wanting to go back to it.

## Positioning
It is their own farm: real creeks, real bluff lines, the real house and barns. No other game can be this place.

## Operating Context
Played in a desktop browser at home. Built continuously by Claude threads working in parallel; Ivan playtests between changes. Tests run with `?test` hooks and Playwright.

## Capabilities and Constraints
- Vite + React + TypeScript, React Three Fiber, Rapier physics, zustand.
- Free tools only; no paid services or API keys.
- Creeks and bluffs come from survey data and must stay accurate.
- Mini games are still being built; their places on the farm are placeholders until Ivan confirms them.

## Brand Commitments
Name: Farm Adventure. Stylized art direction (Quaternius kits, scanned ground textures). The loading screen sets the voice: warm, plain, a little playful.

## Evidence on Hand
USGS 3DEP elevation (data/), the farm boundary Ivan drew, the USGS aerial photo, family photos for characters. No fabricated places: unconfirmed spots are labelled as placeholders.

## Product Principles
1. The real farm comes first; never move land for convenience.
2. Readable by a kid at a glance.
3. Builder tools stay one key away, never in the kids' way.
