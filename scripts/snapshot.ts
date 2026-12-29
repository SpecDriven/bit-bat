/**
 * Renders a few frames of a seeded, scripted game to PNG files, headless.
 * Handy for checking the look of the game without opening a browser.
 *
 *   npm run snapshot            # writes snapshots/*.png
 */
import { Effect, Random } from "effect"
import { mkdirSync, writeFileSync } from "node:fs"
import { crc32, deflateSync } from "node:zlib"
import * as App from "../src/app/App.ts"
import { SCREEN_H, SCREEN_W, TICK_RATE } from "../src/domain/constants.ts"
import { type Frame, makeBuffer, render } from "../src/render/Renderer.ts"

const SCALE_X = 3
const SCALE_Y = 4

const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}

const png = (frame: Frame) => {
  const width = SCREEN_W * SCALE_X
  const height = SCREEN_H * SCALE_Y
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1)
    for (let x = 0; x < width; x++) {
      const index = frame.pixels[Math.floor(y / SCALE_Y) * SCREEN_W + Math.floor(x / SCALE_X)]!
      raw.writeUIntBE(frame.palette[index & 3]!, row + 1 + x * 3, 3)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0))
  ])
}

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
