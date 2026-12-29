import { Effect } from "effect"
import { DT } from "../domain/constants.ts"
import type { GameEvent } from "../domain/Model.ts"
import { makeBuffer, render } from "../render/Renderer.ts"
import { AnimationFrames } from "../services/AnimationFrames.ts"
import { Display } from "../services/Display.ts"
import { HighScores } from "../services/HighScores.ts"
import { Input } from "../services/Input.ts"
import { Sound } from "../services/Sound.ts"
import * as App from "./App.ts"

/** Never simulate more than this much time for one displayed frame. */
const MAX_FRAME_SECONDS = 0.1

/**
 * The main loop: wait for a frame, run as many fixed 60 Hz ticks as the
 * elapsed time calls for, act on the events they raise, draw.
 *
 * Runs until interrupted.
 */
export const run = Effect.gen(function*() {
  const frames = yield* AnimationFrames
  const input = yield* Input
  const display = yield* Display
  const sound = yield* Sound
  const scores = yield* HighScores

  const handle = (event: GameEvent) =>
    event._tag === "Sound" ? sound.play(event.cue) : scores.set(event.score)

  const pixels = makeBuffer()
  let app = App.initial(yield* scores.get)
  let previous = yield* frames.next
  let owed = 0
  // Presses wait here until a tick consumes them. On a display faster than
  // 60 Hz many frames run no tick at all, and a press must not be lost.
  let pending: ReadonlySet<App.Key> = App.noInput.pressed

  while (true) {
    const now = yield* frames.next
    owed += Math.min(MAX_FRAME_SECONDS, Math.max(0, now - previous) / 1000)
    previous = now

    const polled = yield* input.poll
    if (polled.pressed.has("Mute")) yield* sound.toggleMute
    if (polled.pressed.size > 0) pending = new Set([...pending, ...polled.pressed])

    while (owed >= DT) {
      const result = yield* App.update(app, { ...polled, pressed: pending })
      app = result.app
      for (const event of result.events) yield* handle(event)
      owed -= DT
      pending = App.noInput.pressed
    }

    yield* display.present(render(app, pixels))
  }
})
