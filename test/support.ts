/**
 * Helpers shared by the test files: games in a known state, scripted input,
 * and a way to read the text off a rendered screen.
 */
import { Effect } from "effect"
import * as App from "../src/app/App.ts"
import type { Cave } from "../src/domain/Cave.ts"
import { CAVE_TOP, SCREEN_W } from "../src/domain/constants.ts"
import * as Game from "../src/domain/Game.ts"
import { type Bat, type Controls, type Game as GameState, type GameEvent, idle, Phase } from "../src/domain/Model.ts"
import { CELL, glyphs } from "../src/render/Font.ts"
import { makeBuffer, render } from "../src/render/Renderer.ts"

/** A game already in play, with the random spawners parked unless a test wants them. */
export const inPlay = (overrides: Partial<GameState> = {}) =>
  Game.create(0).pipe(
    Effect.map((game): GameState => ({
      ...game,
      phase: Phase.Active({ grace: 0 }),
      spiderTimer: 9999,
      blobTimer: 9999,
      ...overrides
    }))
  )

/** The gun cannot be hit: for tests that are about something else. */
export const untouchable = Phase.Active({ grace: 9999 })

/** A bat that hangs motionless. */
export const HANGING = 999
export const hangingBat = (x: number, y: number, overrides: Partial<Bat> = {}): Bat => ({
  id: HANGING,
  x,
  y,
  vx: 0,
  vy: 0,
  tvx: 0,
  tvy: 0,
  retarget: 9999,
  cooldown: 9999,
  flap: 0,
  ...overrides
})

/** A full level-one flight of bats hanging out of the way, so that none flies in. */
export const parkedBats: ReadonlyArray<Bat> = [hangingBat(30, 150), hangingBat(60, 150), hangingBat(90, 150)]

export const run = Effect.fnUntraced(function*(
  start: GameState,
  ticks: number,
  controls: Controls | ((tick: number) => Controls) = idle,
  until: (game: GameState) => boolean = () => false
) {
  let game = start
  const events: Array<GameEvent> = []
  for (let tick = 0; tick < ticks && !until(game); tick++) {
    const result = yield* Game.step(game, typeof controls === "function" ? controls(tick) : controls)
    game = result.game
    events.push(...result.events)
  }
  return { game, events }
})

export const cues = (events: ReadonlyArray<GameEvent>) =>
  events.flatMap((event) => event._tag === "Sound" ? [event.cue] : [])

export const fire: Controls = { left: false, right: false, fire: true }

export const press = (...keys: ReadonlyArray<App.Key>): App.InputFrame => ({ ...App.noInput, pressed: new Set(keys) })

export const advance = Effect.fnUntraced(function*(app: App.App, ...inputs: ReadonlyArray<App.InputFrame>) {
  let current = app
  for (const input of inputs) current = (yield* App.update(current, input)).app
  return current
})

/** A cave with a level roof and no glints, so a test knows what is under every pixel. */
export const flatCave = (roof: number): Cave => ({ ceiling: new Array<number>(SCREEN_W).fill(roof), stars: [] })

/** The first column, within the gun's reach on the left, under a stalactite at least `length` rows long. */
export const stalactite = (cave: Cave, length = 70) =>
  cave.ceiling.findIndex((bottom, x) => x > 16 && x < 120 && bottom > length && bottom > CAVE_TOP)

// --- reading a screen --------------------------------------------------------

const byShape = new Map<string, string>()
for (const [char, rows] of glyphs) {
  const shape = rows.join(",")
  if (!byShape.has(shape)) byShape.set(shape, char)
}
byShape.set(new Array(7).fill(0).join(","), " ")

/** The character in one cell of the 40x25 text grid; "#" for anything that is not a glyph. */
const cellAt = (pixels: Uint8Array, col: number, row: number) => {
  const shape: Array<number> = []
  for (let gy = 0; gy < 7; gy++) {
    let bits = 0
    for (let gx = 0; gx < CELL; gx++) {
      if (pixels[(row * CELL + gy) * SCREEN_W + col * CELL + gx] !== 0) bits |= 0x80 >> gx
    }
    shape.push(bits)
  }
  return byShape.get(shape.join(",")) ?? "#"
}

/** One row of the text grid, as the player would read it. */
export const rowText = (pixels: Uint8Array, row: number) =>
  Array.from({ length: SCREEN_W / CELL }, (_, col) => cellAt(pixels, col, row)).join("")

/** The 25 rows of text on the screen an app state is drawn as. */
export const screenText = (app: App.App) => {
  const { pixels } = render(app, makeBuffer())
  return Array.from({ length: 25 }, (_, row) => rowText(pixels, row))
}
