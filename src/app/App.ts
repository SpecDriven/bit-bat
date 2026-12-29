/**
 * The screens around the game, as a small state machine:
 *
 *   Title -> Instructions (colour? Y/N) -> Ready (space to start) -> Playing
 *
 * with X ("exit to system") leading back to the title from anywhere.
 */
import { Data, Effect } from "effect"
import { DT } from "../domain/constants.ts"
import * as Game from "../domain/Game.ts"
import type { Controls, Game as GameState, GameEvent } from "../domain/Model.ts"

export type Key = "Left" | "Right" | "Fire" | "Pause" | "Exit" | "Enter" | "Yes" | "No" | "Mute" | "Any"

/** One tick's worth of input: what is held, and what was pressed since last time. */
export interface InputFrame extends Controls {
  readonly pressed: ReadonlySet<Key>
}

export const noInput: InputFrame = { left: false, right: false, fire: false, pressed: new Set() }

export type App = Data.TaggedEnum<{
  Title: { readonly elapsed: number; readonly high: number }
  Instructions: { readonly high: number }
  Ready: { readonly high: number; readonly color: boolean }
  Playing: { readonly game: GameState; readonly color: boolean; readonly paused: boolean }
}>
export const App = Data.taggedEnum<App>()

export interface Update {
  readonly app: App
  readonly events: ReadonlyArray<GameEvent>
}

const TITLE_SECONDS = 5

const stay = (app: App): Update => ({ app, events: [] })

export const initial = (high: number): App => App.Title({ elapsed: 0, high })

export const update = Effect.fnUntraced(function*(app: App, input: InputFrame): Effect.fn.Return<Update> {
  const pressed = (key: Key) => input.pressed.has(key)

  switch (app._tag) {
    case "Title": {
      const elapsed = app.elapsed + DT
      return pressed("Any") || elapsed >= TITLE_SECONDS
        ? stay(App.Instructions({ high: app.high }))
        : stay(App.Title({ elapsed, high: app.high }))
    }

    case "Instructions": {
      if (pressed("Yes")) return stay(App.Ready({ high: app.high, color: true }))
      if (pressed("No")) return stay(App.Ready({ high: app.high, color: false }))
      return stay(app)
    }

    case "Ready": {
      if (pressed("Exit")) return stay(initial(app.high))
      if (pressed("Fire")) {
        const game = yield* Game.create(app.high)
        return stay(App.Playing({ game, color: app.color, paused: false }))
      }
      return stay(app)
    }

    case "Playing": {
      const { game } = app
      if (pressed("Exit")) return stay(initial(game.high))
      if (game.phase._tag === "Over") {
        if (pressed("Enter")) {
          const next = yield* Game.create(game.high)
          return stay(App.Playing({ game: next, color: app.color, paused: false }))
        }
      } else if (pressed("Pause")) {
        return stay(App.Playing({ game, color: app.color, paused: !app.paused }))
      }
      if (app.paused) return stay(app)
      const result = yield* Game.step(game, input)
      return { app: App.Playing({ game: result.game, color: app.color, paused: false }), events: result.events }
    }
  }
})
