---
version: 1
slug: "src-ui-hud-tsx"
primary_target: "src/ui/Hud.tsx"
related_targets: ["src/ui/hud"]
---

# Game HUD

Scope: the in-game heads-up display (src/ui/Hud.tsx and src/ui/hud/*). Mode: Operate (a game HUD: glanceable, never in the way).
Audience: Ivan's kids first, Ivan as builder second. Job: know where you are, where to go, and get there.
Constraints: extend the incumbent world (umber glass chips, cream text, harvest gold, rounded face from the loading screen); canvas views must not change; e2e selectors .prompt, .dash, .dash-speed stay.

## Direction contract

THESIS: The HUD is the farm's own survey sheet: a hand-tinted USGS-style topo map drawn from the real elevation, carried in a back pocket. It refuses the generic neon gaming radar and the flat grey minimap.
OWN-WORLD: Map ground in pasture green, hay gold and woods green with rust contour lines every 5 m (bolder every 25 m), creek blue with a darker edge, gravel roads cream with a brown casing, red building footprints, a dashed gold property line. HUD chrome is the incumbent umber glass chip with cream text; harvest gold #d9a441 marks the tracked goal; markers are round cream map pins with a drawn glyph.
STORY: A kid glances right and sees the farm turn around them, follows the gold pin on the compass to the next thing to do, opens the big map, and taps a place to go there.
FIRST VIEWPORT: Top centre, a slim compass strip with N/E/S/W, ticks and pins. Top right, a 184 px round minimap with a brass-like bezel, north notch and the time of day. Below it, the current goal in one line. Bottom centre, the interact prompt as a keycap plus words. Nothing else unless F3.
FORM: extension of the incumbent surface (src/ui/Hud.tsx, the loading screen's umber/cream/gold rounded world), inherited, no structure roll; seed: none (pinned) "start a hud thread that should start working on a minimap, removing some of the debug stuff (turn on with keyboard for testing), minimap, full map, waypoint system with fast travel ... compass with quest markets" (Ivan; pins the HUD inventory. The world is inherited from the incumbent HUD, not pinned by his words.)
SIGNATURE: the full map unfolds from the minimap (scale + clip-path from its corner); fast travel fades through the map tint.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
