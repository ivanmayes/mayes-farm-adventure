# Sound credits

Farm Adventure is a family game, never published. These are the free sounds it uses.

## Music (public/audio/music)

All music by **Kevin MacLeod** (incompetech.com), licensed under Creative Commons:
By Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/).
Re-encoded to Opus and loudness-matched (-18 LUFS); otherwise unchanged.

| File | Title | Used for |
| --- | --- | --- |
| carefree | Carefree | the farmstead |
| figleaf | Fig Leaf Rag | the farmstead, the start screen |
| porch | Porch Swing Days (faster) | fields |
| wholesome | Wholesome | fields, ponds and creeks, the tree swing |
| wallpaper | Wallpaper | the woods, ponds and creeks |
| gymnopedie | Gymnopedie No. 1 (Satie, arr. MacLeod) | the woods, night |
| latenight | Late Night Radio | night |
| lobby | Lobby Time | the records room |
| merrygo | Merry Go | trampoline games |
| meatball | Meatball Parade | Hay Bale Range |
| investigations | Investigations | mole, mouse hunt, honey hunt |
| fluffing | Fluffing a Duck | Garden Guard |
| easylemon | Easy Lemon | rock throwing |
| monkeys | Monkeys Spinning Monkeys | Hay Field Dash, other games |
| pixelpolka | Pixel Peeker Polka (faster) | Creek Splash, Bale Dash |
| spazz | Spazzmatica Polka | Dirt Rally, barrel race, rodeo |
| runamok | Run Amok | Farm Tour race |
| hyperfun | Hyperfun | drone games |
| forecast | Local Forecast | fishing |
| inspired | Inspired | bluff climbing, ridge rings |
| sneaky | Sneaky Snitch | Egg Raid |

## Sound effects (public/audio/sfx)

- Footsteps (step-*): Kenney, "Impact Sounds" (kenney.nl), CC0. grass = footstep_grass,
  gravel = footstep_snow, wood = footstep_wood, stone = footstep_concrete.
- Crow and owl calls (crow-*, owl-*): Kaino (kaino.dev), CC0.
- Cow, horse, donkey, rooster, goose (cow-2, horse-1, donkey-1, rooster-1, goose-1): from the
  open-source "worti" kids' word game assets (github.com/mehmet-karataslar/worti).
- Hen clucks and cow-1: from the open-source "Croptails" Godot tutorial assets
  (github.com/JevonLee/Croptails).

Everything else in the game is synthesized in the browser (src/audio/sfx.ts, Ambience.tsx,
vehicles/vehicleAudio.ts, games/drone/droneSound.ts).

## Outdoors (public/audio/sfx/amb-*)

Looped field recordings that replaced the synthesized creek, riffle and wind (seamless
loops made with a 2 s crossfade, levelled to -22 LUFS):
- amb-creek: "water_stream_loop" from github.com/sily-ui/grand-view-garden-vr-interactive.
- amb-riffle: "babbling_brook" from the SuperTux 3D assets (github.com/edstoner/supertux_3d).
- amb-wind: "wind_loop" from github.com/2Retr0/GodotGrass.
