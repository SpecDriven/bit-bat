import { Context, Effect, Layer, Ref } from "effect"

const STORAGE_KEY = "bit-bat/high-score"

/**
 * Where the high score lives between games.
 */
export class HighScores extends Context.Service<HighScores, {
  readonly get: Effect.Effect<number>
  readonly set: (score: number) => Effect.Effect<void>
}>()("bit-bat/services/HighScores") {
  /** Kept only for the lifetime of the layer. */
  static readonly memory = Layer.effect(
    HighScores,
    Effect.gen(function*() {
      const ref = yield* Ref.make(0)
      return HighScores.of({ get: Ref.get(ref), set: (score) => Ref.set(ref, score) })
    })
  )

  /**
   * `localStorage`, falling back to memory: storage can be missing or throw
   * (private windows, sandboxed frames), and that must never break the game.
   */
  static readonly localStorage = Layer.effect(
    HighScores,
    Effect.gen(function*() {
      const fallback = yield* Ref.make(0)

      const get = Effect.try(() => {
        const stored = Number(window.localStorage.getItem(STORAGE_KEY))
        return Number.isSafeInteger(stored) && stored > 0 ? stored : 0
      }).pipe(Effect.catch(() => Ref.get(fallback)))

      const set = (score: number) =>
        Ref.set(fallback, score).pipe(
          Effect.andThen(Effect.try(() => window.localStorage.setItem(STORAGE_KEY, String(score)))),
          Effect.ignore
        )

      return HighScores.of({ get, set })
    })
  )
}
