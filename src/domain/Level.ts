/**
 * Difficulty curve and colour schemes.
 *
 * In the video the game steps up about every 70 seconds: the palette flips,
 * one more bat joins, and the bombs track the gun a little harder.
 */

export interface LevelParams {
  readonly batCount: number
  /** Multiplier on bat flight speed. */
  readonly batSpeed: number
  readonly bombSpeed: number
  /** Sideways acceleration of bombs towards the gun, px/s^2. */
  readonly homing: number
  readonly homingMax: number
  readonly fireMin: number
  readonly fireMax: number
  readonly maxBombs: number
  /** Lowest row bats will dive to. */
  readonly batFloor: number
  readonly spiderMin: number
  readonly spiderMax: number
  readonly spiderSpeed: number
  readonly blobEnabled: boolean
  readonly blobSpeed: number
  readonly blobSink: number
}

export const paramsFor = (level: number): LevelParams => {
  const n = Math.max(1, level) - 1
  return {
    batCount: Math.min(3 + n, 8),
    batSpeed: Math.min(1 + n * 0.08, 1.6),
    bombSpeed: Math.min(52 + n * 7, 108),
    homing: Math.min(n * 16, 110),
    homingMax: Math.min(n * 9, 60),
    fireMin: Math.max(0.6, 1.5 - n * 0.12),
    fireMax: Math.max(1.6, 4.2 - n * 0.3),
    maxBombs: Math.min(3 + n * 2, 14),
    batFloor: Math.min(150 + n * 4, 166),
    spiderMin: Math.max(5, 22 - n * 3.5),
    spiderMax: Math.max(9, 36 - n * 5),
    spiderSpeed: Math.min(58 + n * 9, 120),
    blobEnabled: level >= 2,
    blobSpeed: Math.min(26 + n * 3, 50),
    blobSink: Math.min(3 + n * 0.7, 8)
  }
}

export type PaletteName = "green" | "cyan"
export type ColorIndex = 0 | 1 | 2 | 3

/** Which CGA colour index each thing is drawn in. */
export interface Scheme {
  readonly palette: PaletteName
  readonly cave: ColorIndex
  readonly bat: ColorIndex
  readonly gun: ColorIndex
  readonly text: ColorIndex
  readonly blob: ColorIndex
  readonly spider: ColorIndex
  readonly legs: ColorIndex
  readonly bomb: ColorIndex
}

/** Green cave, red bats, brown gun (CGA palette 0). */
const greenCave: Scheme = {
  palette: "green",
  cave: 1,
  bat: 2,
  gun: 3,
  text: 3,
  blob: 1,
  spider: 3,
  legs: 2,
  bomb: 2
}

/** Cyan cave, magenta bats, white gun (CGA palette 1). */
const cyanCave: Scheme = { ...greenCave, palette: "cyan" }

/** Brown cave, green bats, green gun (palette 0 with the roles shuffled). */
const brownCave: Scheme = {
  palette: "green",
  cave: 3,
  bat: 1,
  gun: 1,
  text: 1,
  blob: 3,
  spider: 1,
  legs: 3,
  bomb: 1
}

/** The order seen in the video, repeated. */
const cycle: ReadonlyArray<Scheme> = [greenCave, cyanCave, greenCave, cyanCave, brownCave]

export const schemeFor = (level: number): Scheme => cycle[(Math.max(1, level) - 1) % cycle.length]!
