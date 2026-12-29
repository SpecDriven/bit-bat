import { Context, Effect, Layer } from "effect"
import type { SoundCue } from "../domain/Model.ts"

/** [frequency in Hz, duration in seconds] */
type Note = readonly [number, number]

/** PC-speaker style jingles: one square-wave voice, one note at a time. */
const jingles: Record<SoundCue, ReadonlyArray<Note>> = {
  Start: [[262, 0.07], [392, 0.07], [523, 0.11]],
  Shoot: [[990, 0.025], [740, 0.03]],
  BatHit: [[240, 0.04], [170, 0.05], [110, 0.07]],
  BigHit: [[440, 0.05], [660, 0.05], [880, 0.05], [1320, 0.09]],
  GunLost: [[420, 0.07], [350, 0.07], [290, 0.07], [230, 0.07], [180, 0.08], [130, 0.09], [90, 0.14]],
  LevelUp: [[523, 0.08], [659, 0.08], [784, 0.08], [1047, 0.15]],
  ExtraGun: [[784, 0.07], [988, 0.07], [1175, 0.07], [1568, 0.14]],
  GameOver: [[392, 0.2], [330, 0.2], [262, 0.2], [196, 0.36]]
}

export class Sound extends Context.Service<Sound, {
  readonly play: (cue: SoundCue) => Effect.Effect<void>
  /** Flips mute and returns the new state. */
  readonly toggleMute: Effect.Effect<boolean>
}>()("bit-bat/services/Sound") {
  /** Web Audio. The context is created lazily, on the first cue after a key press. */
  static readonly layer = Layer.effect(
    Sound,
    Effect.gen(function*() {
      let context: AudioContext | undefined
      let muted = false

      yield* Effect.addFinalizer(() => Effect.promise(async () => context?.close()))

      const play = (cue: SoundCue) =>
        Effect.sync(() => {
          if (muted || typeof AudioContext === "undefined") return
          try {
            context ??= new AudioContext()
            if (context.state === "suspended") void context.resume()
            let at = context.currentTime
            for (const [frequency, duration] of jingles[cue]) {
              const oscillator = context.createOscillator()
              const gain = context.createGain()
              oscillator.type = "square"
              oscillator.frequency.value = frequency
              gain.gain.value = 0.035
              oscillator.connect(gain).connect(context.destination)
              oscillator.start(at)
              oscillator.stop(at + duration)
              at += duration
            }
          } catch {
            // Audio is a nicety; a browser that refuses it should not stop the game.
          }
        })

      const toggleMute = Effect.sync(() => (muted = !muted))

      return Sound.of({ play, toggleMute })
    })
  )

  /** For tests and headless runs. */
  static readonly silent = Layer.succeed(Sound, Sound.of({ play: () => Effect.void, toggleMute: Effect.succeed(true) }))
}
