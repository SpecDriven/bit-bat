import { Effect, Layer } from "effect"
import * as GameLoop from "./app/GameLoop.ts"
import { AnimationFrames } from "./services/AnimationFrames.ts"
import { Display } from "./services/Display.ts"
import { HighScores } from "./services/HighScores.ts"
import { Input } from "./services/Input.ts"
import { Sound } from "./services/Sound.ts"

/** Everything the game needs from a browser. */
const BrowserLive = Layer.mergeAll(
  AnimationFrames.layer,
  Display.canvas("#screen"),
  HighScores.localStorage,
  Input.layer,
  Sound.layer
)

const main = GameLoop.run.pipe(
  Effect.provide(BrowserLive),
  Effect.catchTag("DisplayError", (error) =>
    Effect.sync(() => {
      const message = document.createElement("p")
      message.textContent = `Bit-Bat could not start: ${error.message}`
      document.body.append(message)
    }))
)

Effect.runFork(main)
