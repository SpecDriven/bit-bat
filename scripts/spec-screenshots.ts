/**
 * Renders the screens the specifications show, headless, from a seeded game.
 *
 *   npm run spec-screenshots            # writes snapshots/specs/*.png
 *   npm run spec-screenshots -- <dir>   # ...or into another folder
 *
 * Every picture is what the game draws for a state its own rules produced:
 * the game is played by a simple bot, and where a picture needs something in
 * particular on screen (a spider half way down, a blob, a later level), it is
 * put into the state and the game is stepped on from there.
 */
import { Effect, Random } from "effect"
import { mkdirSync, writeFileSync } from "node:fs"
import * as App from "../src/app/App.ts"
import { EXTRA_GUN_EVERY, FLOOR_Y, GUN_Y, TICK_RATE } from "../src/domain/constants.ts"
import { type Game, Phase } from "../src/domain/Model.ts"
import { makeBuffer, render } from "../src/render/Renderer.ts"
import { png } from "./png.ts"

const out = process.argv[2] ?? "snapshots/specs"

const press = (...keys: ReadonlyArray<App.Key>): App.InputFrame => ({ ...App.noInput, pressed: new Set(keys) })

/** Sweeps back and forth, firing all the time. */
const bot = (tick: number): App.InputFrame => {
  const sweep = Math.floor(tick / 150) % 2 === 0
  return { left: !sweep, right: sweep, fire: true, pressed: new Set() }
}

const program = Effect.gen(function*() {
  mkdirSync(out, { recursive: true })
  const pixels = makeBuffer()
  const save = (name: string, app: App.App) =>
    Effect.sync(() => writeFileSync(`${out}/${name}.png`, png(render(app, pixels))))

  /** Steps an app on. While `safe` nothing can hit the gun, so that it is in every picture. */
  const advance = Effect.fnUntraced(function*(
    from: App.App,
    seconds: number,
    input: (tick: number) => App.InputFrame = () => App.noInput,
    safe = true
  ) {
    let app = from
    for (let tick = 0; tick < Math.round(seconds * TICK_RATE); tick++) {
      app = (yield* App.update(app, input(tick))).app
      if (safe && app._tag === "Playing" && app.game.phase._tag === "Active") {
        // A whole number of seconds of grace: the gun is drawn, not blinked off.
        app = App.App.Playing({ ...app, game: { ...app.game, phase: Phase.Active({ grace: 1000 }) } })
      }
    }
    return app
  })

  const change = (app: App.App, game: (game: Game) => Partial<Game>, also: { color?: boolean; paused?: boolean } = {}) => {
    if (app._tag !== "Playing") throw new Error("expected a game in play")
    return App.App.Playing({ ...app, ...also, game: { ...app.game, ...game(app.game) } })
  }

  // --- the screens around the game -----------------------------------------
  const title = App.initial(0)
  yield* save("title-screen", title)
  yield* save("title-screen-high-score", App.initial(48210))
  const instructions = yield* advance(title, 1 / TICK_RATE, () => press("Any"))
  yield* save("instructions-colour-prompt", instructions)
  const ready = yield* advance(instructions, 1 / TICK_RATE, () => press("Yes"))
  yield* save("start-prompt", ready)

  // --- a game ----------------------------------------------------------------
  const started = yield* advance(ready, 1 / TICK_RATE, () => press("Fire"))
  yield* save("cave-being-drawn", yield* advance(started, 0.75))

  const levelOne = yield* advance(started, 14, bot)
  yield* save("level-1-green-cave", levelOne)
  yield* save("monochrome", change(levelOne, () => ({}), { color: false }))
  yield* save("paused", yield* advance(levelOne, 1 / TICK_RATE, () => press("Pause")))

  // A spider that has let go above the gun, a little way into its fall.
  const spider = yield* advance(
    change(levelOne, () => ({ spider: null, spiderTimer: 1 / TICK_RATE, shot: null })),
    0.9,
    () => App.noInput
  )
  yield* save("spider-dropping", spider)

  // The gun is hit by a bomb: the debris a third of a second later.
  const struck = yield* advance(
    change(levelOne, (game) => ({
      phase: Phase.Active({ grace: 0 }),
      bombs: [...game.bombs, { x: game.gunX + 2, y: GUN_Y + 3, vx: 0, vy: 50 }]
    })),
    0.3,
    () => App.noInput,
    false
  )
  yield* save("gun-lost", struck)

  // Later levels: the level is set, and the game is played on until its extra bats are in.
  const later = Effect.fnUntraced(function*(level: number, score: number, guns: number) {
    const nextBonus = (Math.floor(score / EXTRA_GUN_EVERY) + 1) * EXTRA_GUN_EVERY
    const reached = change(levelOne, () => ({ level, levelClock: 0, score, guns, nextBonus, blobTimer: 9999 }))
    return yield* advance(reached, 9, bot)
  })
  const levelTwo = yield* later(2, 31340, 4)
  yield* save(
    "level-2-cyan-cave-blob",
    yield* advance(change(levelTwo, () => ({ blob: { x: 196, y: 92, onFloor: false } })), 0.2, bot)
  )
  yield* save(
    "blob-on-the-floor",
    yield* advance(change(levelTwo, (game) => ({ blob: { x: game.gunX - 60, y: FLOOR_Y - 8, onFloor: true } })), 0.2)
  )
  yield* save("level-5-brown-cave", yield* later(5, 212870, 6))

  // --- the end of a game -------------------------------------------------------
  const lastGun = change(levelTwo, (game) => ({
    phase: Phase.Active({ grace: 0 }),
    guns: 0,
    high: 28210,
    bombs: [...game.bombs, { x: game.gunX + 2, y: GUN_Y + 3, vx: 0, vy: 50 }]
  }))
  yield* save("game-over-high-score", yield* advance(lastGun, 3, () => App.noInput, false))
  const beaten = change(lastGun, () => ({ high: 250000 }))
  yield* save("game-over", yield* advance(beaten, 3, () => App.noInput, false))
})

Effect.runSync(program.pipe(Random.withSeed(process.argv[3] ?? "bit-bat")))
