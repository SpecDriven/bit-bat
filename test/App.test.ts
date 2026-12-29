import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Layer, Random } from "effect"
import * as App from "../src/app/App.ts"
import * as GameLoop from "../src/app/GameLoop.ts"
import { CAVE_TOP, SCREEN_H, SCREEN_W, START_GUNS, TICK_RATE } from "../src/domain/constants.ts"
import { schemeFor } from "../src/domain/Level.ts"
import { Phase, type SoundCue } from "../src/domain/Model.ts"
import { type Frame, makeBuffer, palettes, render } from "../src/render/Renderer.ts"
import { AnimationFrames } from "../src/services/AnimationFrames.ts"
import { Display } from "../src/services/Display.ts"
import { HighScores } from "../src/services/HighScores.ts"
import { Input } from "../src/services/Input.ts"
import { Sound } from "../src/services/Sound.ts"
import { advance, press, rowText, screenText } from "./support.ts"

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

  it.effect("X at the start prompt goes back to the title", () =>
    Effect.gen(function*() {
      const ready = yield* advance(App.initial(300), press("Any"), press("No"))
      assert.deepStrictEqual(ready, App.App.Ready({ high: 300, color: false }))
      assert.deepStrictEqual(yield* advance(ready, press("Exit")), App.App.Title({ elapsed: 0, high: 300 }))
    }))

  it.effect("only the space bar leaves the start prompt for the game", () =>
    Effect.gen(function*() {
      const ready = yield* advance(App.initial(0), press("Any"), press("Yes"))
      for (const key of ["Enter", "Yes", "No", "Pause", "Left", "Right", "Any"] as const) {
        assert.strictEqual((yield* advance(ready, press(key)))._tag, "Ready", key)
      }
      const held = yield* advance(ready, { left: true, right: true, fire: true, pressed: new Set() })
      assert.strictEqual(held._tag, "Ready", "a key already held is not a press")
    }).pipe(seeded))

  it.effect("X does nothing at the colour prompt", () =>
    Effect.gen(function*() {
      const instructions = yield* advance(App.initial(0), press("Any"))
      assert.strictEqual((yield* advance(instructions, press("Exit", "Any")))._tag, "Instructions")
      assert.strictEqual((yield* advance(instructions, ...Array.from({ length: 600 }, () => App.noInput)))._tag, "Instructions")
    }))

  it.effect("a paused game stands still whatever is pressed, and can still be left with X", () =>
    Effect.gen(function*() {
      const playing = yield* advance(App.initial(0), press("Any"), press("Yes"), press("Fire"))
      const paused = yield* advance(playing, press("Pause"))
      const mashed = yield* advance(
        paused,
        { left: true, right: false, fire: true, pressed: new Set(["Fire", "Left", "Enter", "Any"]) },
        { left: false, right: true, fire: true, pressed: new Set() }
      )
      assert.deepStrictEqual(mashed, paused)
      assert.strictEqual((yield* advance(paused, press("Exit")))._tag, "Title")
    }).pipe(seeded))

  it.effect("X abandons a game without recording its score", () =>
    Effect.gen(function*() {
      const playing = yield* advance(App.initial(100), press("Any"), press("Yes"), press("Fire"))
      if (playing._tag !== "Playing") return assert.fail("expected to be playing")
      const ahead = App.App.Playing({ ...playing, game: { ...playing.game, score: 5000 } })
      const left = yield* App.update(ahead, press("Exit"))
      assert.deepStrictEqual(left.app, App.App.Title({ elapsed: 0, high: 100 }))
      assert.lengthOf(left.events, 0)
    }).pipe(seeded))

  it.effect("RETURN does nothing while a game is in play", () =>
    Effect.gen(function*() {
      const playing = yield* advance(App.initial(0), press("Any"), press("Yes"), press("Fire"), App.noInput)
      const once = yield* advance(playing, App.noInput)
      assert.deepStrictEqual(yield* advance(playing, press("Enter")), once)
    }).pipe(seeded))

  describe("after game over", () => {
    const finished = Effect.gen(function*() {
      const playing = yield* advance(App.initial(0), press("Any"), press("No"), press("Fire"))
      if (playing._tag !== "Playing") return yield* Effect.die("expected to be playing")
      return App.App.Playing({
        ...playing,
        game: { ...playing.game, phase: Phase.Over({ newHigh: true }), score: 900, high: 900, guns: 0 }
      })
    })

    it.effect("the space bar and P do nothing", () =>
      Effect.gen(function*() {
        const over = yield* finished
        for (const key of ["Fire", "Pause", "Yes", "Any"] as const) {
          assert.deepStrictEqual(yield* advance(over, press(key)), over, key)
        }
      }).pipe(seeded))

    it.effect("X goes back to the title, which now shows the new high score", () =>
      Effect.gen(function*() {
        const title = yield* advance(yield* finished, press("Exit"))
        assert.deepStrictEqual(title, App.App.Title({ elapsed: 0, high: 900 }))
        assert.include(screenText(title)[16], "HIGH SCORE 900")
      }).pipe(seeded))

    it.effect("the next game keeps the colour choice and gets a new cave", () =>
      Effect.gen(function*() {
        const over = yield* finished
        const again = yield* advance(over, press("Enter"))
        assert.isTrue(again._tag === "Playing" && !again.color)
        assert.strictEqual(render(again, makeBuffer()).palette, palettes.mono)
        if (again._tag !== "Playing") return
        assert.strictEqual(again.game.guns, START_GUNS)
        assert.notDeepEqual(again.game.cave.ceiling, over.game.cave.ceiling)
      }).pipe(seeded))
  })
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
  interface Script {
    /** How many display frames to run for. */
    readonly frames: number
    /** Milliseconds from the previous frame to this one. */
    readonly frameMs: (frame: number) => number
    /** What the keyboard reports at each poll. */
    readonly keys: (poll: number) => App.InputFrame
    /** The high score in storage when the page opens. */
    readonly stored?: number
    /** Stop early once this is true of the latest frame. */
    readonly until?: (frame: Frame) => boolean
  }

  /** Runs the real loop against scripted services. */
  const play = Effect.fnUntraced(function*(script: Script) {
    const done = yield* Deferred.make<void>()
    const presented: Array<Frame["palette"]> = []
    const titles: Array<string> = []
    const played: Array<SoundCue> = []
    const saved: Array<number> = []
    let last: Frame | undefined
    let mutes = 0
    let polls = 0
    let time = 0

    const TestLive = Layer.mergeAll(
      Layer.succeed(
        HighScores,
        HighScores.of({ get: Effect.succeed(script.stored ?? 0), set: (score) => Effect.sync(() => void saved.push(score)) })
      ),
      Layer.succeed(
        AnimationFrames,
        AnimationFrames.of({
          next: Effect.suspend(() => last !== undefined && presented.length >= script.frames ? Effect.never : Effect.succeed(time += script.frameMs(presented.length)))
        })
      ),
      Layer.succeed(Input, Input.of({ poll: Effect.sync(() => script.keys(polls++)) })),
      Layer.succeed(
        Display,
        Display.of({
          present: (frame) =>
            Effect.suspend(() => {
              presented.push(frame.palette)
              titles.push(rowText(frame.pixels, 3).slice(1, -1).trim())
              last = frame
              return presented.length === script.frames || script.until?.(frame) === true
                ? Deferred.succeed(done, undefined)
                : Effect.void
            })
        })
      ),
      Layer.succeed(
        Sound,
        Sound.of({
          play: (cue) => Effect.sync(() => void played.push(cue)),
          toggleMute: Effect.sync(() => ++mutes % 2 === 1)
        })
      )
    )

    yield* Effect.raceFirst(GameLoop.run, Deferred.await(done)).pipe(Effect.provide(TestLive))
    return { presented, titles, played, saved, mutes, screen: last === undefined ? [] : Array.from({ length: 25 }, (_, row) => rowText(last!.pixels, row)) }
  })

  const drive = (frames: number, refreshHz: number, keys: Record<number, App.InputFrame>) =>
    play({ frames, frameMs: () => 1000 / refreshHz, keys: (poll) => keys[poll] ?? App.noInput })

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

  it.effect.each([30, 60, 75, 144, 240])("runs at the same speed on a %i Hz display", (refreshHz) =>
    Effect.gen(function*() {
      // Left alone, the title gives way to the instructions after five seconds of ticks.
      const { titles } = yield* drive(6 * refreshHz, refreshHz, {})
      const changed = titles.indexOf("INSTRUCTIONS")
      assert.strictEqual(titles[0], "B I T - B A T")
      assert.closeTo(changed / refreshHz, 5, 2 / refreshHz + 1 / TICK_RATE)
    }))

  it.effect("catches up by at most a tenth of a second after a stall", () =>
    Effect.gen(function*() {
      // Frame 30 arrives a whole minute late, as when the tab was in the background.
      const { titles } = yield* play({
        frames: 6 * 60,
        frameMs: (frame) => frame === 30 ? 60_000 : 1000 / 60,
        keys: () => App.noInput
      })
      assert.strictEqual(titles[31], "B I T - B A T")
      // The minute counted as a tenth of a second: six ticks, not 3,600.
      assert.closeTo(titles.indexOf("INSTRUCTIONS"), 5 * 60 - 6, 2)
    }))

  it.effect("M mutes and unmutes whatever screen is showing", () =>
    Effect.gen(function*() {
      // As the keyboard reports it: M is also "any key".
      const muted = yield* play({
        frames: 20,
        frameMs: () => 1000 / 60,
        keys: (poll) => poll === 4 || poll === 9 || poll === 15 ? press("Mute", "Any") : App.noInput
      })
      assert.strictEqual(muted.mutes, 3)
      // The first M was a key press for the title; after that M means nothing to the screens.
      assert.strictEqual(muted.titles[3], "B I T - B A T")
      assert.strictEqual(muted.titles[19], "INSTRUCTIONS")
      assert.lengthOf(muted.played, 0)
    }))

  it.effect("shows the stored high score from the first frame", () =>
    Effect.gen(function*() {
      const { screen, saved } = yield* play({ frames: 2, frameMs: () => 1000 / 60, keys: () => App.noInput, stored: 31400 })
      assert.include(screen[16], "HIGH SCORE 31400")
      assert.lengthOf(saved, 0)
    }))

  it.effect("stores a new high score when a game ends, and only then", () =>
    Effect.gen(function*() {
      // A player who stands in the middle holding the space bar, on a slow display.
      const { screen, saved, played } = yield* play({
        frames: 20_000,
        frameMs: () => 100,
        keys: (poll) => poll === 0 ? press("Any") : poll === 1 ? press("Yes") : poll === 2 ? press("Fire") : { ...App.noInput, fire: true },
        until: (frame) => rowText(frame.pixels, 10).includes("GAME OVER")
      })
      const score = Number(screen[0]!.slice(7, 15))
      assert.isAbove(score, 0)
      assert.deepStrictEqual(saved, [score])
      assert.strictEqual(Number(screen[0]!.slice(32)), score)
      assert.strictEqual(screen[4], "CONGRATULATIONS YOU HAVE THE HIGH SCORE.")
      assert.strictEqual(played[played.length - 1], "GameOver")
      assert.strictEqual(played.filter((cue) => cue === "GunLost").length, START_GUNS + 1)
    }).pipe(seeded))
})
