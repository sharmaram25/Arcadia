<div align="center">

<img src="docs/screenshots/home.png" alt="Arcadia home: spotlight carousel, daily challenge and player dashboard" width="100%" />

# ▞▚ A R C A D I A ▞▚

### 29 arcade cabinets. One browser tab. Zero game engines.

**A hand-built arcade runtime in TypeScript: fixed-timestep simulation, a bloom post-process, procedural chiptune that adapts to the action, and 29 original games built on it.**

[**▶ Play it live**](https://arcadia-web-arcade.netlify.app/) · [How it works](#-under-the-hood) · [The cabinets](#-the-cabinets) · [Run it locally](#-run-it-locally)

![Next.js](https://img.shields.io/badge/Next.js_15-static_export-000?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Canvas 2D](https://img.shields.io/badge/render-Canvas_2D-ff3d8b)
![Web Audio](https://img.shields.io/badge/audio-100%25_synthesised-8b5cf6)
![Game libs](https://img.shields.io/badge/game_libraries-0-22d3ee)
![Asset files](https://img.shields.io/badge/audio_%2F_sprite_files-0-ffcf4a)

</div>

---

```
 ┌──────────────────────────────────────────────────────────────┐
 │  INSERT COIN                                     CREDIT 00   │
 │                                                              │
 │  Every sprite is code. Every sound is an oscillator.         │
 │  Every poster is painted by the browser the moment you       │
 │  scroll to it. Nothing is downloaded but JavaScript.         │
 │                                                  FREE PLAY   │
 └──────────────────────────────────────────────────────────────┘
```

Arcadia started as a question: **how far can the plain web platform go?** The answer is a full arcade. It has 29 cabinets across a dozen golden-age genres, a daily challenge seeded identically for everyone on Earth, achievements, a player level, high-score tables with three-letter initials, controller support, and a **boss key** that swaps the whole thing for a spreadsheet in one keystroke.

No Unity, no Phaser, no Pixi, no Howler. No image sprites and no audio files. Just TypeScript, `<canvas>` and the Web Audio API.

## ◆ At a glance

| | |
|---|---|
| **Cabinets** | 29 original games: shooters, maze chases, falling blocks, paddle duels, word games, cards, rhythm-free reflex tests |
| **Runtime** | ~1,300 lines of engine code, including a fixed 60 Hz simulation, input, a feel/juice layer, bloom, audio and a music sequencer |
| **Games** | ~6,100 lines. Each one is a single file exporting a `GameFactory` and lazy-loaded as its own chunk |
| **Assets** | 0 sprite sheets, 0 audio files. Posters, sprites, SFX and music are all generated at runtime |
| **First load** | ~127 kB JS for the home page. Game code only downloads when you press play |
| **Input** | Keyboard, mouse and gamepad, all through one virtual controller |
| **Devices** | Desktop only, on purpose. Phones and tablets are sent back to their desk |
| **Persistence** | Local-first. Scores, medals, streaks and achievements live in `localStorage`, synced across tabs |
| **Hosting** | `next build` → static files. Deploys to any CDN, no server |

---

## ◆ Screens

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/play-page.png" alt="Theatre-mode play page with cabinet, high scores and medal ladder" /><br/><sub><b>Theatre mode.</b> Marquee, CRT glass, live score and a medal ladder. The whole room is lit in the cabinet's colour.</sub></td>
    <td width="50%"><img src="docs/screenshots/library.png" alt="Library grid with 3D-tilt poster cards and filters" /><br/><sub><b>The library.</b> Procedurally painted posters, 3D pointer-tilt cards with glare, instant filters, grid and list views.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/profile.png" alt="Profile with level, XP, medals and achievements" /><br/><sub><b>Profile.</b> Level and XP, medal counts, 31 achievements with progress bars, and a records table showing distance to the next medal.</sub></td>
    <td><img src="docs/screenshots/palette.png" alt="Command palette with fuzzy search" /><br/><sub><b>Command palette</b> (<kbd>/</kbd> or <kbd>Ctrl K</kbd>). Fuzzy-search every game and command; keyboard-first.</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td><img src="docs/screenshots/play-voidchomp.png" alt="Void Chomp" /></td>
    <td><img src="docs/screenshots/play-stackpanic.png" alt="Stack Panic" /></td>
    <td><img src="docs/screenshots/play-maze.png" alt="Maze Runner" /></td>
    <td><img src="docs/screenshots/play-defender.png" alt="Star Defender" /></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/play-gemswap.png" alt="Gem Swap" /></td>
    <td><img src="docs/screenshots/play-horizon.png" alt="Horizon Defender" /></td>
    <td><img src="docs/screenshots/play-prismbreak.png" alt="Prism Break" /></td>
    <td><img src="docs/screenshots/play-swarm.png" alt="Neon Swarm" /></td>
  </tr>
</table>

---

## ◆ The cabinets

Every game is original: new names, new art, new rules. Each one nods to a genre that defined the arcade, then adds what four decades of game design have taught us since.

<details open>
<summary><b>Rebuilt classics</b>: ten genres rewritten from scratch for v4</summary>

| Cabinet | Genre | What makes it tick |
|---|---|---|
| **Stack Panic** | Falling blocks | Guideline-style rules: 7-bag randomiser, full **SRS rotation with wall-kick tables**, hold, 5-piece preview, lock delay with move-reset (max 15), DAS/ARR, **3-corner T-spin detection**, back-to-back, combos, perfect clears |
| **Void Chomp** | Maze chase | Four drones with distinct **targeting personalities** (hunter, ambusher, flanker, wanderer), a scatter/chase timetable, house-release timers, frightened and eaten states, tunnels and buffered cornering |
| **Prism Break** | Brick breaker | Designed and procedurally mirrored walls; multi-HP, metal and chain-reacting explosive bricks; 7 power-ups; **sub-stepped swept collision** so the ball never tunnels |
| **Star Defender** | Fixed shooter | A fleet that marches faster as it thins, **per-pixel erodible bunkers** (bitmask plus a dirty-flagged offscreen canvas) and a mystery mothership |
| **Bounce Blitz** | Paddle duel | An AI that **predicts the ball's path through wall bounces**, with reaction delay and aim error that tighten every match. Paddle velocity adds spin that curves the ball |
| **River Dash** | Lane crosser | Diving turtle groups with warning flicker, platform riding, five home bays, bonus flies and a per-life timer |
| **Tower Escape** | Girder climber | Rolling cores that choose ladders more eagerly when you're below them, fall off girder ends and burn in the furnace. Jump them, or smash them with a pulse |
| **Maze Runner** | Stealth labyrinth | A seeded recursive-backtracker maze with braided loops, **true fog of war** with explored-cell memory, and sentinels that hunt by line of sight plus **BFS**. Flares drive them back |
| **Neon Swarm** | Segmented swarm | Every hit splits the swarm and leaves a crystal; spiders zig-zag through your zone; fleas seed crystals when it's too clear |
| **Horizon Defender** | Side-scrolling shmup | Parallax alien horizon, five enemy archetypes, a 4-tier weapon, bullet-cancelling bombs, a chain multiplier and a **three-phase gate guardian** |

</details>

<details>
<summary><b>The rest of the floor</b>: 19 more cabinets</summary>

| Cabinet | Genre | Highlights |
|---|---|---|
| **Neon Snake** | Classic | Two-deep turn buffer, interpolated body, timed bonus orbs |
| **Fuse 2048** | Puzzle | Animated merges, three undos, 2048 celebration with slow-mo |
| **Neon Glide** | One-button | Drifting gates, near-miss scoring, milestone shockwaves |
| **Sweeper** | Logic | First click always safe, chording, long-press flag on touch, cascading reveal animation |
| **Type Storm** | Typing | Live WPM, unambiguous targeting, combo multipliers |
| **Solitaire** | Cards | Klondike with click-to-auto-move, drag, 200-step undo, auto-complete |
| **Asteroid Blaster** | Vector shooter | Inertial flight, hyperspace, **saucers that aim at you** from wave 2 |
| **Pixel Dash** | Runner | Coyote time, jump buffering, variable jump height, fast-fall |
| **Hex Spin** | Reflex | Pattern-scripted walls, world rotation flips, beat-pulsed arena |
| **Sky Stack** | One-button | Perfect-drop chains that regrow the tower |
| **Gem Swap** | Match-3 | **Striped and nova special gems** that chain into each other |
| **City Shield** | Missile defence | Chain-reaction blasts with a combo multiplier, splitting warheads |
| **Echo** | Memory | Directional pads mapped to arrows and to audio pitches |
| **Lunar Drop** | Lander | Live telemetry with pass/fail colouring, pad multipliers |
| **Light Trails** | Versus | Rival AI that scores moves by **flood-fill free space**, plus a boost to cut them off |
| **Bullet Waltz** | Bullet hell | Up to 1,500 pooled bullets, focus mode, graze scoring |
| **Reflex** | Aim trainer | Reaction-time stats, streak multipliers |
| **Lexicon** | Word | Six guesses, spoiler-free share grid |
| **Four Up** | Versus | **Minimax with alpha-beta pruning**; the search deepens every time you win |

</details>

---

## ◆ Under the hood

```mermaid
flowchart LR
  subgraph UI["React shell (Next.js App Router, static export)"]
    Shell --> Palette[Command palette]
    Shell --> Settings
    Shell --> Pages[Home · Library · Play · Profile]
    Pages --> Stage
  end
  subgraph Runtime["arcade/core: framework-free runtime"]
    Stage -- "lazy import()" --> Factory[GameFactory]
    Stage --> Runner
    Runner --> Input[Input: keys · pointer · gamepad]
    Runner --> Feel[Feel layer: shake · hit-stop · slow-mo · flash]
    Runner --> Bloom[Bloom post-process]
    Factory -- "GameAPI" --> Game[(Game: update / render)]
    Runner -- "fixed 60 Hz" --> Game
    Game --> SFX[Procedural SFX]
    Game -. "intensity" .-> Music[Adaptive music sequencer]
  end
  subgraph Data["Local-first data"]
    Store[(store.ts: localStorage + useSyncExternalStore)]
    Ach[achievements.ts]
  end
  Stage -- "run result" --> Store --> Ach -- "toast events" --> Shell
```

Games never see React or the DOM. Each one is a pure function of a small, typed API:

```ts
export interface GameAPI {
  w: number; h: number; input: Input; sfx: Sfx;
  rnd(): number;                     // seeded: identical for everyone on daily runs
  setScore(n: number): void; gameOver(info?: EndInfo): void;
  shake(px: number): void;           // trauma-based, decays smoothly
  hitstop(s: number): void;          // freeze frames on impact
  slowmo(scale: number, s: number): void;
  flash(color?: string, k?: number): void;
  intensity(level: number): void;    // drives the adaptive soundtrack
}
export type GameFactory = (api: GameAPI) => { update(dt: number): void; render(g: CanvasRenderingContext2D): void };
```

### 1. A deterministic fixed-timestep loop

The [`Runner`](arcade/core/runner.ts) accumulates real time and steps the simulation in exact 1/60 s slices, so physics is identical on a 60 Hz office monitor and a 240 Hz gaming display. A cap of five steps per frame prevents the spiral of death after a long hitch. Pausing cancels `requestAnimationFrame` outright, so a backgrounded tab costs **zero CPU**. Tab switches, window blur, the boss key and opening the palette all pause automatically.

```ts
if (freeze > 0) freeze -= real;                     // hit-stop: time stands still
else acc += real * (slowT > 0 ? slowScale : 1);     // slow-mo: time stretches
while (acc >= STEP && steps < MAX_STEPS) { game.update(STEP); input.endStep(STEP); acc -= STEP; steps++; }
```

The canvas renders at true device resolution, capped at **4.5 megapixels of fill** so a 4K fullscreen never melts a laptop GPU.

### 2. One virtual controller for every device

[`Input`](arcade/core/input.ts) folds the keyboard, the Gamepad API and the pointer into six virtual buttons. Presses are **edge-triggered per simulation step**, not per frame, so a tap is never lost on a slow frame or a fast display. Per-source reference counting means holding a key and a D-pad button together never sticks. `input.repeat()` provides deterministic DAS/ARR auto-repeat, which is what makes Stack Panic feel tight.

### 3. The feel layer ("juice")

Shared, opt-in, and switched off entirely by the reduce-motion setting:

- **Trauma shake.** Intensity stacks and decays exponentially in *real* time. The offset comes from layered sines with random phases (smooth, not jittery) plus a hint of rotation. The old version decayed per frame, which made shake refresh-rate dependent.
- **Hit-stop and slow-mo.** Freeze or stretch the simulation clock for impact and drama: boss kills, perfect landings, match points.
- **Particles v2.** A structure-of-arrays pool (`Float32Array` per field) with swap-remove, so there's no allocation per frame. Squares, velocity-stretched sparks and shrinking puffs, with additive blending. Plus shockwave rings and overshooting score popups.

### 4. Bloom on a 2D canvas

There's no WebGL, so the [bloom pass](arcade/core/runner.ts) is a trick:

1. Downsample the finished frame 4× into a small canvas.
2. Apply `contrast(2.1) brightness(0.85)`. Contrast pushes everything below mid-grey to black, which acts as a cheap **soft threshold**, so only neon survives.
3. Blur the small buffer (cheap at ¼ resolution).
4. Composite it back with `globalCompositeOperation = 'lighter'`.

Browsers without `ctx.filter` (Safari < 18) fall back to a double-downsample blur. Each game declares its bloom strength, so Solitaire's white cards don't glow like a lightsaber. If frame work stays heavy for two seconds, the runner **disables bloom by itself** (adaptive quality).

### 5. Audio: every sound is an oscillator

```
 sfx voices ─┬────────────────────► sfx bus ─┐
             └─► slap-back delay (85 ms, LP 2.8 kHz) ─┤
 music ────────────────────────────► music bus┴─► master ─► compressor ─► 🔊
```

- A shared [SFX vocabulary](arcade/core/audio.ts) (`coin`, `laser`, `bigBoom`, `chain(n)`…) gives the arcade one coherent voice. Random detune on repeated effects stops them sounding machine-gunned. A dynamics compressor glues it together and prevents clipping when twenty explosions land at once.
- **Silent by default.** The `AudioContext` is created lazily on the first unmuted gesture, so there are no autoplay warnings and nobody at the next desk knows.
- **Adaptive procedural soundtrack** ([`music.ts`](arcade/core/music.ts)). Each cabinet declares a mood (`drive`, `chill`, `tense`, `retro`, `space`). The motif and voicing are generated from a hash of the game id, so every cabinet has its own tune in a shared style. Layers fade in as the game reports intensity: pad and bass → hats → kick and snare → lead arpeggio. It's scheduled with the classic **look-ahead pattern**, where a 25 ms timer queues notes about 120 ms ahead on the AudioContext clock, so timing stays sample-accurate even while the main thread renders.

### 6. Procedural posters

All 29 cabinet posters are painted by code ([`arcade/posters`](arcade/posters)) when they scroll near the viewport. Painting runs in a [Web Worker](arcade/posters/worker.ts) on an `OffscreenCanvas`, so it never competes with scrolling or a running game. Browsers without `OffscreenCanvas` paint on the page in idle slots instead. Each poster is encoded once to WebP and cached for the session. The "NEW!" sticker reads the catalog, so it retires itself.

### 7. Same seed, everyone, every day

Randomness goes through `mulberry32`, seeded by an FNV-1a hash of the local date for the daily challenge. Every player gets the same cabinet, the same piece order and the same maze, which makes scores directly comparable and the share card meaningful. The day is the player's own calendar date, and a run counts for the day it was started, even if it ends after midnight.

### 8. Local-first progression

[`store.ts`](arcade/store.ts) is a tiny external store exposed to React through `useSyncExternalStore`, with cross-tab sync via the `storage` event. Saves are validated field by field on load, so one damaged value never costs the rest, and the arcade says so when the browser blocks storage. [Achievements](arcade/achievements.ts) are **pure predicates over saved data plus the run that just ended**, so they are retroactive: old saves unlock what they already earned. XP blends runs, medals and achievement points, and the level curve is `level = ⌊√(xp / 80)⌋ + 1`.

---

## ◆ Game AI highlights

| Cabinet | Technique |
|---|---|
| **Void Chomp** | Each drone picks the next tile by minimising Euclidean distance to its own target: the player's tile, 4 tiles ahead, a vector reflected through the hunter, or the player only when far away. Scatter/chase phases flip direction on switch. |
| **Four Up** | Minimax with alpha-beta pruning, centre-first move ordering, and a window-of-four heuristic. Depth grows from 2 to 6 plies with your win streak. |
| **Bounce Blitz** | Analytic trajectory prediction with wall reflections, plus human-like reaction delay and aim error, both scaled by opponent tier. It ignores spin on purpose, and that's your weapon. |
| **Light Trails** | Rivals score each candidate turn by flood-fill free space, with a probabilistic aggression term that steers them to cut you off. |
| **Maze Runner** | Line-of-sight checks down corridors trigger BFS pursuit. Sentinels refuse to path through flare-lit cells. |
| **Stack Panic** | SRS kick tables for JLSTZ and I pieces, plus the three-corner T-spin rule with front-corner mini detection. |

---

## ◆ The interface

A console-style shell designed for the desk you're sitting at:

- **Design system "Neon Noir"**: Unbounded for display, Geist for UI, Press Start 2P only where a cabinet would use it. Every page is lit by an ambient glow in the current cabinet's colour, over a faint film-grain layer.
- **Sidebar**: favourites, recently played, and a player card with live level and XP. In a narrow window it becomes a bottom tab bar that steps aside while you play.
- **Desktop only**: a device whose main pointer is a finger gets a declined employee badge instead of the arcade, plus a button to email the link to a work computer. Narrow windows and touchscreen laptops still get in.
- **Spotlight carousel** with blurred-poster backdrops and progress pips, a daily-challenge card with a live reset countdown, and snap-scrolling genre shelves.
- **The chase**: the marquee bulbs fill towards your next medal, or your best, as you score.
- **Game-over card**: animated score count-up, NEW BEST flash, distance-to-next-medal bar, run recap, XP gained, achievements unlocked this run, top-5 initials entry, and one suggestion for what to play next.
- **Office mode**: silent by default (<kbd>M</kbd>), auto-pause, and the **boss key** (<kbd>`</kbd>), which swaps the arcade for a spreadsheet and changes the tab title and favicon too.
- **Accessibility**: a skip link, ARIA roles on the palette, tabs and switches, visible focus rings, and `prefers-reduced-motion` honoured throughout. A settings toggle also turns off shake and flashes.

---

## ◆ Quality

```bash
npm run typecheck   # strict TypeScript across the whole repo
npm test            # unit tests: saves, daily and streak dates, goals, input, runner
npm run soak        # headless soak test: every cabinet, randomised input
npm run build       # static export (40 pages)
```

The [soak test](scripts/soak/run.cjs) compiles the runtime and all games to CommonJS, stubs the canvas and DOM, then plays every cabinet for thousands of fixed steps with random keyboard and pointer input, restarting on each game over. It fails on any exception, non-finite score or bad music intensity, and reports per-step cost:

```
ok   stackpanic   runs= 21 ends= 20 max=    416 upd=    2µs ren=   53µs worst=2.1ms
ok   voidchomp    runs= 10 ends=  9 max=    470 upd=    2µs ren=   17µs worst=1.0ms
ok   horizon      runs=  6 ends=  5 max=  29650 upd=    4µs ren=   43µs worst=1.3ms
…29 cabinets, 0 failures
```

UI changes were also verified in real headless Chrome over the DevTools protocol: games booted, played with synthetic input, screenshotted, and checked for console errors.

---

## ◆ Build your own cabinet

A complete, playable game is about thirty lines:

```ts
// arcade/games/catch.ts
import type { GameFactory } from '../core/types';
import { C, Particles, text } from '../core/draw';

const game: GameFactory = (api) => {
  const fx = new Particles(200);
  const p = { x: api.w / 2 };
  let star = { x: api.rnd() * api.w, y: 0 }, lives = 3;

  return {
    update(dt) {
      fx.update(dt);
      p.x += api.input.axisX() * 400 * dt;
      star.y += (180 + api.score * 4) * dt;
      if (star.y > api.h - 40 && Math.abs(star.x - p.x) < 40) {
        api.addScore(1); api.sfx.coin(); api.shake(3);
        fx.sparks(star.x, star.y, 12, C.yellow);
        star = { x: api.rnd() * api.w, y: 0 };
      } else if (star.y > api.h) {
        star = { x: api.rnd() * api.w, y: 0 };
        if (--lives === 0) api.gameOver({ message: `${api.score} caught` });
      }
    },
    render(g) {
      g.fillStyle = '#07080f'; g.fillRect(0, 0, api.w, api.h);
      g.fillStyle = C.yellow; g.fillRect(star.x - 6, star.y - 6, 12, 12);
      g.fillStyle = C.cyan; g.fillRect(p.x - 40, api.h - 30, 80, 10);
      fx.render(g);
      text(g, `♥ ${lives}`, 12, 12, { color: C.pink });
    },
  };
};
export default game;
```

Add one entry to [`arcade/catalog.ts`](arcade/catalog.ts) (title, size, keys, medals, mood, 8×8 icon). Pause, restart, gamepad, bloom, music, high scores, medals, achievements, sharing and the daily challenge all come for free.

---

## ◆ Run it locally

```bash
git clone https://github.com/sharmaram25/Arcadia.git
cd Arcadia
npm install
npm run dev        # http://localhost:3000
```

`npm run build` writes a fully static site to `out/`. Drop it on Netlify, Vercel, GitHub Pages or any CDN.

## ◆ Project map

```
arcade/
├── core/            runtime: runner, input, gamepad, audio, music, draw kit, types
├── games/           29 cabinets, one file each (lazy-loaded chunks)
├── posters/         procedural poster painter, kit and worker
├── catalog.ts       single source of truth for every cabinet
├── achievements.ts  retroactive achievement predicates
├── store.ts         local-first persistence, XP and levels
├── progress.ts      next medal, goals and what to play next
├── controls.ts      control labels for keyboard and controller
└── daily.ts         daily seed + streaks
components/arcade/   React shell: Shell, Stage, pages, palette, settings, design system (ui.css)
app/                 Next.js routes (all statically exported)
scripts/soak/        headless soak test
scripts/unit/        unit tests (node:test)
```

---

## ◆ The architect

**Ram Sharma**, creator and engineer.

Arcadia is a statement about the open web: real-time graphics, game feel and sound can live in plain web code, start instantly, and respect the machine they run on.

- 🔗 **GitHub:** [github.com/sharmaram25](https://github.com/sharmaram25)
- 💼 **LinkedIn:** [linkedin.com/in/ram-sharma-20rs02](https://www.linkedin.com/in/ram-sharma-20rs02)
- 📧 **Email:** [sharmaram2504@gmail.com](mailto:sharmaram2504@gmail.com)

<div align="center">

```
GAME OVER?   CONTINUE … 9
```

*The screen is a canvas. Code is the paint. And the browser has always been capable of more than you think.*

</div>
