/**
 * Renders a few frames of a seeded, scripted game to PNG files, headless.
 * Handy for checking the look of the game without opening a browser.
 *
 *   npm run snapshot            # writes snapshots/*.png
 */
import { Effect, Random } from "effect"
import { mkdirSync, writeFileSync } from "node:fs"
import * as App from "../src/app/App.ts"
import { TICK_RATE } from "../src/domain/constants.ts"
import { makeBuffer, render } from "../src/render/Renderer.ts"
import { png } from "./png.ts"

const press = (...keys: ReadonlyArray<App.Key>): App.InputFrame => ({ ...App.noInput, pressed: new Set(keys) })

const program = Effect.gen(function*() {
  mkdirSync("snapshots", { recursive: true })
  const pixels = makeBuffer()
  const save = (name: string, app: App.App) =>
    Effect.sync(() => writeFileSync(`snapshots/${name}.png`, png(render(app, pixels))))

  let app = App.initial(0)
  let immortal = true
  const advance = Effect.fnUntraced(function*(seconds: number, input: (tick: number) => App.InputFrame) {
    for (let tick = 0; tick < seconds * TICK_RATE; tick++) {
      app = (yield* App.update(app, input(tick))).app
      // The bot is a poor shot, so keep it supplied until we want it to lose.
      if (immortal && app._tag === "Playing" && app.game.guns < 3) {
        app = App.App.Playing({ ...app, game: { ...app.game, guns: 3 } })
      }
    }
  })

  yield* save("1-title", app)
  yield* advance(0.1, () => press("Any"))
  yield* save("2-instructions", app)
  yield* advance(0.1, () => press("Yes"))
  yield* save("3-ready", app)
  yield* advance(0.02, () => press("Fire"))
  yield* advance(0.6, () => App.noInput)
  yield* save("4-reveal", app)

  // A simple bot: sweep back and forth, firing all the time.
  const bot = (tick: number): App.InputFrame => {
    const sweep = Math.floor(tick / 150) % 2 === 0
    return { left: !sweep, right: sweep, fire: true, pressed: new Set() }
  }
  const stamps: ReadonlyArray<readonly [number, string]> = [[14, "5-level1"], [70, "6-level2"], [75, "7-level3"]]
  for (const [seconds, name] of stamps) {
    yield* advance(seconds, bot)
    yield* save(name, app)
  }
  for (let level = 4; level <= 5; level++) {
    yield* advance(70, bot)
    yield* save(`${4 + level}-level${level}`, app)
  }
  immortal = false
  yield* advance(400, () => App.noInput)
  yield* save("10-game-over", app)
  if (app._tag === "Playing") {
    const { game } = app
    yield* Effect.log(`final: level ${game.level}, score ${game.score}, guns ${game.guns}, phase ${game.phase._tag}`)
  }
})

Effect.runSync(program.pipe(Random.withSeed(process.argv[2] ?? "bit-bat")))
