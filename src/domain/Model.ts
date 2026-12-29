import { Data } from "effect"
import type { Cave } from "./Cave.ts"

export interface Bat {
  readonly id: number
  readonly x: number
  readonly y: number
  readonly vx: number
  readonly vy: number
  /** Velocity the bat is currently steering towards. */
  readonly tvx: number
  readonly tvy: number
  /** Seconds until it picks a new heading. */
  readonly retarget: number
  /** Seconds until it may drop its next bomb. */
  readonly cooldown: number
  /** Wing animation clock. */
  readonly flap: number
}

export interface Bomb {
  readonly x: number
  readonly y: number
  readonly vx: number
  readonly vy: number
}

export interface Spider {
  readonly x: number
  readonly y: number
}

export interface Blob {
  readonly x: number
  readonly y: number
  readonly onFloor: boolean
}

export interface Shot {
  readonly x: number
  readonly y: number
}

export type ParticleKind = "bat" | "gun" | "spider" | "blob"

export interface Particle {
  readonly x: number
  readonly y: number
  readonly vx: number
  readonly vy: number
  readonly life: number
  readonly kind: ParticleKind
}

export type Phase = Data.TaggedEnum<{
  /** The cave is being drawn, left to right, as on the original. */
  Reveal: { readonly columns: number }
  /** Normal play. `grace` > 0 right after a respawn: the gun cannot be hit. */
  Active: { readonly grace: number }
  /** The gun has been hit; the cave carries on without it for a moment. */
  Dying: { readonly timer: number }
  Over: { readonly newHigh: boolean }
}>
export const Phase = Data.taggedEnum<Phase>()

export interface Game {
  readonly cave: Cave
  readonly phase: Phase
  readonly level: number
  /** Seconds played in the current level. */
  readonly levelClock: number
  readonly score: number
  readonly high: number
  readonly guns: number
  readonly nextBonus: number
  readonly gunX: number
  readonly shot: Shot | null
  readonly bats: ReadonlyArray<Bat>
  /** Countdown timers for bats waiting to fly in. */
  readonly batSpawns: ReadonlyArray<number>
  readonly nextBatId: number
  readonly bombs: ReadonlyArray<Bomb>
  readonly spider: Spider | null
  readonly spiderTimer: number
  readonly blob: Blob | null
  readonly blobTimer: number
  readonly particles: ReadonlyArray<Particle>
}

/** What the player is asking the gun to do this tick. */
export interface Controls {
  readonly left: boolean
  readonly right: boolean
  readonly fire: boolean
}

export const idle: Controls = { left: false, right: false, fire: false }

export type SoundCue =
  | "Start"
  | "Shoot"
  | "BatHit"
  | "BigHit"
  | "GunLost"
  | "LevelUp"
  | "ExtraGun"
  | "GameOver"

/** Things the simulation wants the outside world to do. */
export type GameEvent = Data.TaggedEnum<{
  Sound: { readonly cue: SoundCue }
  HighScore: { readonly score: number }
}>
export const GameEvent = Data.taggedEnum<GameEvent>()
