import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Layer, Random } from "effect"
import * as App from "../src/app/App.ts"
import * as GameLoop from "../src/app/GameLoop.ts"
import { CAVE_TOP, SCREEN_H, SCREEN_W, TICK_RATE } from "../src/domain/constants.ts"
import { schemeFor } from "../src/domain/Level.ts"
import { Phase, type SoundCue } from "../src/domain/Model.ts"
import { type Frame, makeBuffer, palettes, render } from "../src/render/Renderer.ts"
import { AnimationFrames } from "../src/services/AnimationFrames.ts"
import { Display } from "../src/services/Display.ts"
import { HighScores } from "../src/services/HighScores.ts"
import { Input } from "../src/services/Input.ts"
import { Sound } from "../src/services/Sound.ts"

const press = (...keys: ReadonlyArray<App.Key>): App.InputFrame => ({ ...App.noInput, pressed: new Set(keys) })

const advance = Effect.fnUntraced(function*(app: App.App, ...inputs: ReadonlyArray<App.InputFrame>) {
  let current = app
  for (const input of inputs) current = (yield* App.update(current, input)).app
  return current
})

const seeded = Random.withSeed("app")

describe("screens", () => {
  it.effect("title -> instructions -> ready -> playing", () =>
    Effect.gen(function*() {
      const title = App.initial(500)
      assert.strictEqual(title._tag, "Title")

      const instructions = yield* advance(title, press("Any"))
      assert.strictEqual(instructions._tag, "Instructions")
      assert.strictEqual((yield* advance(instructions, press("Fire", "Any")))._tag, "Instructions")

      const ready = yield* advance(instructions, press("Yes", "Any"))
      assert.deepStrictEqual(ready, App.App.Ready({ high: 500, color: true }))

      const playing = yield* advance(ready, press("Fire", "Any"))
      assert.strictEqual(playing._tag, "Playing")
      assert.strictEqual(playing._tag === "Playing" ? playing.game.high : -1, 500)
    }).pipe(seeded))

  it.effect("the title moves on by itself", () =>
    Effect.gen(function*() {
      const waited = yield* advance(App.initial(0), ...Array.from({ length: 6 * TICK_RATE }, () => App.noInput))
      assert.strictEqual(waited._tag, "Instructions")
    }))

  it.effect("N at the colour prompt plays in monochrome", () =>
    Effect.gen(function*() {
      const playing = yield* advance(App.initial(0), press("Any"), press("No"), press("Fire"))
      assert.strictEqual(render(playing, makeBuffer()).palette, palettes.mono)
    }).pipe(seeded))

  it.effect("P pauses and resumes; X exits to the title and keeps the high score", () =>
    Effect.gen(function*() {
      const playing = yield* advance(App.initial(0), press("Any"), press("Yes"), press("Fire"))
      const paused = yield* advance(playing, press("Pause"))
      assert.isTrue(paused._tag === "Playing" && paused.paused)
      assert.deepStrictEqual(yield* advance(paused, App.noInput, App.noInput), paused)
      const resumed = yield* advance(paused, press("Pause"))
      assert.isTrue(resumed._tag === "Playing" && !resumed.paused)

      assert.isTrue(resumed._tag === "Playing")
      if (resumed._tag !== "Playing") return
      const beaten = App.App.Playing({ ...resumed, game: { ...resumed.game, high: 777 } })
      assert.deepStrictEqual(yield* advance(beaten, press("Exit")), App.App.Title({ elapsed: 0, high: 777 }))
    }).pipe(seeded))

  it.effect("RETURN starts a new game after game over", () =>
    Effect.gen(function*() {
      const playing = yield* advance(App.initial(0), press("Any"), press("Yes"), press("Fire"))
      if (playing._tag !== "Playing") return assert.fail("expected to be playing")
      const over = App.App.Playing({
        ...playing,
        game: { ...playing.game, phase: Phase.Over({ newHigh: true }), score: 900, high: 900, guns: 0 }
      })
      assert.strictEqual((yield* advance(over, press("Fire")))._tag, "Playing")
      const again = yield* advance(over, press("Enter"))
      assert.isTrue(again._tag === "Playing" && again.game.phase._tag === "Reveal")
      assert.isTrue(again._tag === "Playing" && again.game.score === 0 && again.game.high === 900)
    }).pipe(seeded))
})

describe("rendering", () => {
  it.effect("only ever writes the four CGA colour indices", () =>
    Effect.gen(function*() {
      const pixels = makeBuffer()
      let app = App.initial(0)
      const script = [press("Any"), press("Yes"), press("Fire")]
      for (let tick = 0; tick < 30 * TICK_RATE; tick++) {
        app = (yield* App.update(app, script[tick] ?? { left: tick % 90 < 45, right: tick % 90 >= 45, fire: true, pressed: new Set() })).app
        if (tick % 7 !== 0) continue
        const frame = render(app, pixels)
        assert.lengthOf(frame.pixels, SCREEN_W * SCREEN_H)
        assert.isTrue(frame.pixels.every((index) => index <= 3))
      }
    }).pipe(seeded))

  it.effect("draws the cave in from the left while it is revealed", () =>
    Effect.gen(function*() {
      const playing = yield* advance(App.initial(0), press("Any"), press("Yes"), press("Fire"), App.noInput, App.noInput)
      const { pixels, palette } = render(playing, makeBuffer())
      assert.strictEqual(palette, palettes.green)
      assert.strictEqual(pixels[CAVE_TOP * SCREEN_W], schemeFor(1).cave)
      assert.strictEqual(pixels[CAVE_TOP * SCREEN_W + SCREEN_W - 1], 0)
    }).pipe(seeded))

  it("cycles green, cyan, green, cyan, brown as in the footage", () => {
    const look = (level: number) => `${schemeFor(level).palette}/${schemeFor(level).cave}`
    assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map(look), ["green/1", "cyan/1", "green/1", "cyan/1", "green/3", "green/1"])
  })
})

describe("the game loop", () => {
  /** Runs the real loop against scripted services for a number of display frames. */
  const drive = Effect.fnUntraced(function*(frames: number, refreshHz: number, keys: Record<number, App.InputFrame>) {
    const done = yield* Deferred.make<void>()
    const presented: Array<Frame["palette"]> = []
    const played: Array<SoundCue> = []
    let polls = 0
    let time = 0

    const TestLive = Layer.mergeAll(
      HighScores.memory,
      Layer.succeed(
        AnimationFrames,
        AnimationFrames.of({
          next: Effect.suspend(() => presented.length >= frames ? Effect.never : Effect.succeed(time += 1000 / refreshHz))
        })
      ),
      Layer.succeed(Input, Input.of({ poll: Effect.sync(() => keys[polls++] ?? App.noInput) })),
      Layer.succeed(
        Display,
        Display.of({
          present: (frame) =>
            Effect.suspend(() => {
              presented.push(frame.palette)
              return presented.length === frames ? Deferred.succeed(done, undefined) : Effect.void
            })
        })
      ),
      Layer.succeed(
        Sound,
        Sound.of({ play: (cue) => Effect.sync(() => void played.push(cue)), toggleMute: Effect.succeed(false) })
      )
    )

    yield* Effect.raceFirst(GameLoop.run, Deferred.await(done)).pipe(Effect.provide(TestLive))
    return { presented, played }
  })

  const script = { 3: press("Any"), 5: press("Yes", "Any"), 7: press("Fire", "Any") }

  it.effect("polls input, ticks, plays cues and presents a frame per refresh", () =>
    Effect.gen(function*() {
      const { presented, played } = yield* drive(150, 60, script)
      assert.lengthOf(presented, 150)
      assert.strictEqual(presented[0], palettes.text)
      assert.strictEqual(presented[149], palettes.green)
      assert.include(played, "Start")
    }).pipe(seeded))

  it.effect("does not drop key presses on displays faster than the tick rate", () =>
    Effect.gen(function*() {
      // At 240 Hz three frames in four run no tick; the presses must wait for one.
      const sparse = { 9: press("Any"), 30: press("Yes", "Any"), 51: press("Fire", "Any") }
      const { presented, played } = yield* drive(600, 240, sparse)
      assert.strictEqual(presented[599], palettes.green)
      assert.include(played, "Start")
    }).pipe(seeded))
})
