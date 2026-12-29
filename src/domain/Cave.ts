import { Effect, Random } from "effect"
import { CAVE_TOP, FLOOR_Y, SCREEN_W } from "./constants.ts"

export interface Star {
  readonly x: number
  readonly y: number
  /** CGA colour index 1..3. */
  readonly color: 1 | 2 | 3
}

export interface Cave {
  /**
   * For every column, the first open row. Rock fills CAVE_TOP..ceiling[x]-1.
   * At the side walls this reaches FLOOR_Y (solid from top to floor).
   */
  readonly ceiling: ReadonlyArray<number>
  /** Specks of mineral glinting in the dark. */
  readonly stars: ReadonlyArray<Star>
}

const LEFT_WALL = 14
const RIGHT_SLOPE_START = 288
const RIGHT_SLOPE_END = 318
const MAX_STALACTITE = 126

/**
 * Generates a cave in the shape of the original's: a high vault in the
 * middle, long thin stalactites towards the sides, a near-vertical left wall
 * and a long diagonal right wall.
 */
export const generate: Effect.Effect<Cave> = Effect.gen(function*() {
  const ceiling: Array<number> = new Array(SCREEN_W).fill(CAVE_TOP)

  // The vault: a shallow arch with a jagged random-walk edge.
  let jag = 0
  for (let x = 0; x < SCREEN_W; x++) {
    const off = Math.abs(x - 172) / 150
    jag = Math.max(-2, Math.min(5, jag + (yield* Random.nextBetween(-2.2, 2.2))))
    ceiling[x] = CAVE_TOP + 5 + 30 * off * off + jag
  }

  // Stalactites: narrow spikes, longer the further they are from the middle.
  let x = 16 + (yield* Random.nextIntBetween(0, 6))
  while (x < RIGHT_SLOPE_START + 8) {
    const side = Math.min(1, Math.abs(x - 172) / 140)
    const length = (yield* Random.nextBetween(4, 14)) + Math.pow(side, 1.6) * (yield* Random.nextBetween(18, 80))
    const halfWidth = (yield* Random.nextIntBetween(2, 5)) + (length > 45 ? 1 : 0)
    const lean = yield* Random.nextBetween(-0.3, 0.3)
    for (let dx = -halfWidth; dx <= halfWidth; dx++) {
      const cx = x + dx
      if (cx < 0 || cx >= SCREEN_W) continue
      const t = 1 - Math.abs(dx + lean * halfWidth) / (halfWidth + 1)
      const tip = ceiling[cx]! + length * Math.pow(Math.max(0, t), 0.85)
      ceiling[cx] = Math.max(ceiling[cx]!, Math.min(MAX_STALACTITE, tip))
    }
    x += halfWidth + (yield* Random.nextIntBetween(3, 16))
  }

  // Walls.
  for (let cx = 0; cx < SCREEN_W; cx++) {
    let wall = CAVE_TOP
    if (cx < LEFT_WALL) {
      wall = FLOOR_Y - (Math.max(0, cx - 2) / (LEFT_WALL - 2)) * 150
    } else if (cx >= RIGHT_SLOPE_END) {
      wall = FLOOR_Y
    } else if (cx >= RIGHT_SLOPE_START) {
      wall = 46 + ((cx - RIGHT_SLOPE_START) / (RIGHT_SLOPE_END - RIGHT_SLOPE_START)) * (FLOOR_Y - 46)
    }
    ceiling[cx] = Math.round(Math.max(CAVE_TOP, Math.min(FLOOR_Y, Math.max(ceiling[cx]!, wall))))
  }

  const stars: Array<Star> = []
  while (stars.length < 64) {
    const sx = yield* Random.nextIntBetween(4, SCREEN_W - 4)
    const top = ceiling[sx]! + 3
    if (top >= FLOOR_Y - 3) continue
    const sy = yield* Random.nextIntBetween(top, FLOOR_Y - 3)
    const roll = yield* Random.next
    stars.push({ x: sx, y: sy, color: roll < 0.45 ? 2 : roll < 0.75 ? 1 : 3 })
  }

  return { ceiling, stars }
})

/** First open row above/below the given x (clamped to the screen). */
export const ceilingAt = (cave: Cave, x: number): number =>
  cave.ceiling[Math.max(0, Math.min(SCREEN_W - 1, Math.round(x)))]!

/** Is this pixel inside the rock? */
export const isRock = (cave: Cave, x: number, y: number): boolean => y < ceilingAt(cave, x)
