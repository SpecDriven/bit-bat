import { Context, Effect, Layer } from "effect"

/**
 * The display's refresh, as an effect that completes on the next frame.
 */
export class AnimationFrames extends Context.Service<AnimationFrames, {
  /** Waits for the next frame and yields its timestamp in milliseconds. */
  readonly next: Effect.Effect<number>
}>()("bit-bat/services/AnimationFrames") {
  static readonly layer = Layer.succeed(
    AnimationFrames,
    AnimationFrames.of({
      next: Effect.callback<number>((resume) => {
        const id = requestAnimationFrame((time) => resume(Effect.succeed(time)))
        return Effect.sync(() => cancelAnimationFrame(id))
      })
    })
  )
}
