import type { Input } from './input';
import type { Sfx } from './audio';

export interface EndInfo {
  win?: boolean;
  /** Short line shown on the game-over card, e.g. "Wave 7" or "Solved in 1:42". */
  message?: string;
  /** Optional spoiler-free share text (e.g. a result grid) appended to the share card. */
  share?: string;
  /** Game-specific facts the achievement system can read (e.g. { wave: 7, tile: 2048 }). */
  stats?: Record<string, number>;
}

/** Everything a game is allowed to touch. Games never see React or the DOM. */
export interface GameAPI {
  readonly w: number;
  readonly h: number;
  readonly ctx: CanvasRenderingContext2D;
  readonly input: Input;
  readonly sfx: Sfx;
  /** Seeded RNG: identical sequence for everyone on daily-challenge runs. */
  rnd(): number;
  rndInt(min: number, maxInclusive: number): number;
  pick<T>(arr: readonly T[]): T;
  /** Seeded in-place Fisher–Yates shuffle. */
  shuffle<T>(arr: T[]): T[];
  readonly score: number;
  setScore(n: number): void;
  addScore(n: number): void;
  /** Previous personal best for this game (0 if none). */
  readonly best: number;
  readonly daily: boolean;
  /** Seconds of un-paused play so far. */
  readonly time: number;
  gameOver(info?: EndInfo): void;

  // ── Feel ("juice"). All are cosmetic and respect the player's reduce-motion setting. ──
  /** Screen shake. Intensity ≈ peak pixels; stacks as trauma and decays smoothly. */
  shake(intensity: number): void;
  /** Freeze the simulation for a few frames on impact (classic hit-stop). */
  hitstop(seconds: number): void;
  /** Run the simulation at `scale` speed for `seconds` of real time. */
  slowmo(scale: number, seconds: number): void;
  /** Full-screen flash drawn over the frame. */
  flash(color?: string, strength?: number): void;
  /** Hint to the adaptive soundtrack: 0 calm … 1 frantic. */
  intensity(level: number): void;
  /** True when the device is struggling: skip optional eye-candy. */
  readonly lowFx: boolean;
}

export interface Game {
  /** Fixed step, dt = 1/60 s. */
  update(dt: number): void;
  render(g: CanvasRenderingContext2D): void;
  destroy?(): void;
}

export type GameFactory = (api: GameAPI) => Game;
export interface GameModule { default: GameFactory }
