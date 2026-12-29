import { assert, describe, it } from "@effect/vitest"
import { Effect, Random } from "effect"
import * as App from "../src/app/App.ts"
import { CAVE_TOP, FLOOR_Y, GUN_Y, SCREEN_W } from "../src/domain/constants.ts"
import { schemeFor } from "../src/domain/Level.ts"
import { type Game as GameState, Phase } from "../src/domain/Model.ts"
import { makeBuffer, palettes, render } from "../src/render/Renderer.ts"
import { flatCave, hangingBat, inPlay, screenText } from "./support.ts"

const seeded = Random.withSeed("screens")

/** A game on screen, in a cave with a level roof at row 60 unless a test says otherwise. */
const playing = (game: Partial<GameState> = {}, app: { color?: boolean; paused?: boolean } = {}) =>
  inPlay({ cave: flatCave(60), bats: [], ...game }).pipe(
    Effect.map((game) => App.App.Playing({ game, color: true, paused: false, ...app }))
  )

const pixelAt = (app: App.App, x: number, y: number) => render(app, makeBuffer()).pixels[y * SCREEN_W + x]

describe("the title screen", () => {
  it("names the game and its author, and asks for a key", () => {
    const rows = screenText(App.initial(0))
    assert.strictEqual(rows[3]!.slice(1, -1).trim(), "B I T - B A T")
    assert.strictEqual(rows[5]!.slice(1, -1).trim(), "b y")
    assert.strictEqual(rows[7]!.slice(1, -1).trim(), "ALBERT SAVOIA")
    assert.strictEqual(rows[13]!.slice(1, -1).trim(), "A TYPESCRIPT + EFFECT REMAKE")
    assert.strictEqual(rows[20]!.slice(1, -1).trim(), "PRESS ANY KEY")
    // No high score line until there is a high score.
    assert.strictEqual(rows[16]!.slice(1, -1).trim(), "")
    assert.strictEqual(render(App.initial(0), makeBuffer()).palette, palettes.text)
  })

  it("shows the high score once there is one", () => {
    const rows = screenText(App.initial(123450))
    assert.strictEqual(rows[16]!.slice(1, -1).trim(), "HIGH SCORE 123450")
  })

  it("blinks PRESS ANY KEY", () => {
    const prompt = (elapsed: number) => screenText(App.App.Title({ elapsed, high: 0 }))[20]!.includes("PRESS ANY KEY")
    assert.deepStrictEqual([0, 0.3, 0.5, 0.7, 0.9, 1.1, 1.3].map(prompt), [true, true, false, false, true, true, false])
  })
})

describe("the instructions screen", () => {
  const keys = [
    "PRESS 'DEL` TO MOVE RIGHT.",
    "PRESS 'INS` TO MOVE LEFT.",
    "PRESS SPACE BAR TO FIRE.",
    "PRESS 'P` TO PAUSE.",
    "PRESS 'X` TO EXIT TO SYSTEM."
  ]

  it("lists the keys and asks whether to play in colour", () => {
    const rows = screenText(App.App.Instructions({ high: 0 }))
    assert.strictEqual(rows[3]!.slice(1, -1).trim(), "INSTRUCTIONS")
    keys.forEach((line, i) => assert.strictEqual(rows[6 + i * 2]!.slice(1, -1).trim(), line))
    assert.strictEqual(rows[16]!.slice(1, -1).trim(), "(ARROW KEYS OR A/D MOVE TOO)")
    assert.strictEqual(rows[22]!.trim(), "DO YOU WANT COLOR ?  (Y/N)")
  })

  it("then asks for the space bar, with the keys still listed", () => {
    const rows = screenText(App.App.Ready({ high: 0, color: true }))
    keys.forEach((line, i) => assert.strictEqual(rows[6 + i * 2]!.slice(1, -1).trim(), line))
    assert.strictEqual(rows[22]!.trim(), "PRESS SPACE BAR TO START OR 'X' TO EXIT")
  })
})

describe("the status lines", () => {
  it.effect("show the score, the guns left and the high score along the top", () =>
    Effect.gen(function*() {
      const rows = screenText(yield* playing({ score: 12340, guns: 4, high: 50000 }))
      assert.strictEqual(rows[0]!.trimEnd(), "SCORE  12340   GUNS  4    HIGH  50000")
      const tens = screenText(yield* playing({ score: 0, guns: 12, high: 0 }))
      assert.strictEqual(tens[0]!.trimEnd(), "SCORE  0       GUNS 12    HIGH  0")
    }).pipe(seeded))

  it.effect("name the keys along the bottom", () =>
    Effect.gen(function*() {
      const rows = screenText(yield* playing())
      assert.strictEqual(rows[24]!.trim(), "<P>ause  e<X>it  INS/DEL  <SPACE>")
    }).pipe(seeded))
})

describe("messages over the cave", () => {
  it.effect("say when the game is paused", () =>
    Effect.gen(function*() {
      const running = screenText(yield* playing({ cave: flatCave(CAVE_TOP) }))
      assert.strictEqual(running[11]!.trim(), "")
      const paused = screenText(yield* playing({ cave: flatCave(CAVE_TOP) }, { paused: true }))
      assert.strictEqual(paused[11]!.trim(), "PAUSED - PRESS P")
    }).pipe(seeded))

  it.effect("say that the game is over and how to go on", () =>
    Effect.gen(function*() {
      const rows = screenText(yield* playing({ cave: flatCave(CAVE_TOP), phase: Phase.Over({ newHigh: false }) }))
      assert.strictEqual(rows[10]!.trim(), "GAME OVER")
      assert.strictEqual(rows[12]!.trim(), "PRESS RETURN TO START A NEW GAME")
      assert.strictEqual(rows[14]!.trim(), "PRESS 'X' TO STOP PLAYING")
      assert.strictEqual(rows[4]!.trim(), "")
    }).pipe(seeded))

  it.effect("congratulate a new high score", () =>
    Effect.gen(function*() {
      const rows = screenText(yield* playing({ cave: flatCave(CAVE_TOP), phase: Phase.Over({ newHigh: true }) }))
      assert.strictEqual(rows[4], "CONGRATULATIONS YOU HAVE THE HIGH SCORE.")
      assert.strictEqual(rows[10]!.trim(), "GAME OVER")
    }).pipe(seeded))

  it.effect("are not shown for a pause once the game is over", () =>
    Effect.gen(function*() {
      const app = yield* playing({ cave: flatCave(CAVE_TOP), phase: Phase.Over({ newHigh: false }) }, { paused: true })
      assert.isFalse(screenText(app).some((row) => row.includes("PAUSED")))
    }).pipe(seeded))
})

describe("the gun on screen", () => {
  const body = (app: App.App, gunX: number) => pixelAt(app, gunX + 3, GUN_Y + 5)

  it.effect("blinks while it cannot be hit", () =>
    Effect.gen(function*() {
      const at = Effect.fnUntraced(function*(grace: number) {
        const app = yield* playing({ phase: Phase.Active({ grace }) })
        return body(app, app.game.gunX) !== 0
      })
      const shown: Array<boolean> = []
      for (const grace of [1.45, 1.35, 1.25, 1.15, 0.15, 0.05, 0]) shown.push(yield* at(grace))
      assert.deepStrictEqual(shown, [true, false, true, false, false, true, true])
    }).pipe(seeded))

  it.effect("is not drawn while it is destroyed or after the game is over", () =>
    Effect.gen(function*() {
      const standing = yield* playing()
      assert.strictEqual(body(standing, standing.game.gunX), schemeFor(1).gun)
      for (const phase of [Phase.Dying({ timer: 1 }), Phase.Over({ newHigh: false })]) {
        const app = yield* playing({ phase })
        assert.strictEqual(body(app, app.game.gunX), 0)
      }
    }).pipe(seeded))
})

describe("drawing", () => {
  it.effect("XORs sprites onto the screen, so a bat changes colour over rock and a blob shows black", () =>
    Effect.gen(function*() {
      const scheme = schemeFor(1)
      // The roof is at row 60: row 30 is rock, row 100 is open air.
      const app = yield* playing({
        level: 2,
        bats: [hangingBat(100, 30), hangingBat(100, 100)],
        blob: { x: 200, y: 30, onFloor: false }
      })
      // The second pixel of a bat's top row is part of its wing.
      assert.strictEqual(pixelAt(app, 101, 100), scheme.bat)
      assert.strictEqual(pixelAt(app, 101, 30), scheme.bat ^ scheme.cave)
      assert.notStrictEqual(scheme.bat ^ scheme.cave, scheme.cave)
      // The blob is drawn in the cave's own colour.
      assert.strictEqual(pixelAt(app, 204, 33), 0)
      assert.strictEqual(pixelAt(app, 199, 33), scheme.cave)
    }).pipe(seeded))

  it.effect("flaps a bat's wings about three and a half times a second", () =>
    Effect.gen(function*() {
      const wingTip = Effect.fnUntraced(function*(flap: number) {
        // Wings up: the top-left pixel is empty. Wings down: the bottom-left pixel is set.
        return pixelAt(yield* playing({ bats: [hangingBat(100, 100, { flap })] }), 100, 104) !== 0
      })
      const down: Array<boolean> = []
      for (const flap of [0, 0.1, 0.2, 0.3, 0.4]) down.push(yield* wingTip(flap))
      assert.deepStrictEqual(down, [false, false, true, false, false])
    }).pipe(seeded))

  it.effect("takes its palette from the level, or grey for a game without colour", () =>
    Effect.gen(function*() {
      const look = Effect.fnUntraced(function*(level: number, color: boolean) {
        const frame = render(yield* playing({ level }, { color }), makeBuffer())
        return [frame.palette, frame.pixels[CAVE_TOP * SCREEN_W]] as const
      })
      assert.deepStrictEqual(yield* look(1, true), [palettes.green, 1])
      assert.deepStrictEqual(yield* look(2, true), [palettes.cyan, 1])
      assert.deepStrictEqual(yield* look(5, true), [palettes.green, 3])
      assert.deepStrictEqual(yield* look(6, true), [palettes.green, 1])
      for (const level of [1, 2, 5]) assert.strictEqual((yield* look(level, false))[0], palettes.mono)
    }).pipe(seeded))

  it.effect("draws the rock, the floor line and the glints in the cave's colours", () =>
    Effect.gen(function*() {
      const cave = { ...flatCave(60), stars: [{ x: 50, y: 120, color: 2 as const }] }
      const app = yield* playing({ cave })
      assert.strictEqual(pixelAt(app, 10, CAVE_TOP), schemeFor(1).cave)
      assert.strictEqual(pixelAt(app, 10, 59), schemeFor(1).cave)
      assert.strictEqual(pixelAt(app, 10, 60), 0)
      assert.strictEqual(pixelAt(app, 10, FLOOR_Y), schemeFor(1).cave)
      assert.strictEqual(pixelAt(app, 10, FLOOR_Y + 1), 0)
      assert.strictEqual(pixelAt(app, 50, 120), 2)
    }).pipe(seeded))

  it.effect("shows the cave four more columns each tick while it is drawn in", () =>
    Effect.gen(function*() {
      const columns = Effect.fnUntraced(function*(drawn: number) {
        const { pixels } = render(yield* playing({ phase: Phase.Reveal({ columns: drawn }) }), makeBuffer())
        let count = 0
        while (count < SCREEN_W && pixels[CAVE_TOP * SCREEN_W + count] !== 0) count++
        return count
      })
      assert.deepStrictEqual([yield* columns(0), yield* columns(4), yield* columns(160), yield* columns(316)], [0, 4, 160, 316])
    }).pipe(seeded))
})
