import { Context, Data, Effect, Layer } from "effect"
import { SCREEN_H, SCREEN_W } from "../domain/constants.ts"
import type { Frame } from "../render/Renderer.ts"

export class DisplayError extends Data.TaggedError("DisplayError")<{
  readonly message: string
}> {}

/**
 * Somewhere to put a finished frame.
 */
export class Display extends Context.Service<Display, {
  readonly present: (frame: Frame) => Effect.Effect<void>
}>()("bit-bat/services/Display") {
  /**
   * Presents onto a `<canvas>`.
   *
   * CGA pixels are not square (320x200 fills a 4:3 tube), so the frame is
   * first scaled by whole numbers, 5x across and 6x down, to 1600x1200. The
   * browser can then fit that to the page without uneven pixel rows.
   */
  static readonly canvas = (selector: string) =>
    Layer.effect(
      Display,
      Effect.gen(function*() {
        const canvas = document.querySelector(selector)
        if (!(canvas instanceof HTMLCanvasElement)) {
          return yield* new DisplayError({ message: `No <canvas> matches "${selector}"` })
        }
        canvas.width = SCREEN_W * 5
        canvas.height = SCREEN_H * 6
        const screen = canvas.getContext("2d")
        const source = document.createElement("canvas")
        source.width = SCREEN_W
        source.height = SCREEN_H
        const context = source.getContext("2d")
        if (screen === null || context === null) {
          return yield* new DisplayError({ message: "2D canvas is not available" })
        }
        screen.imageSmoothingEnabled = false

        const image = context.createImageData(SCREEN_W, SCREEN_H)
        const rgba = new Uint32Array(image.data.buffer)
        const lookup = new Uint32Array(4)

        const present = (frame: Frame) =>
          Effect.sync(() => {
            for (let i = 0; i < 4; i++) {
              const rgb = frame.palette[i]!
              // ImageData is little-endian RGBA, i.e. 0xAABBGGRR as a uint32.
              lookup[i] = 0xff000000 | ((rgb & 0xff) << 16) | (rgb & 0xff00) | (rgb >>> 16)
            }
            const { pixels } = frame
            for (let i = 0; i < pixels.length; i++) rgba[i] = lookup[pixels[i]! & 3]!
            context.putImageData(image, 0, 0)
            screen.drawImage(source, 0, 0, canvas.width, canvas.height)
          })

        return Display.of({ present })
      })
    )
}
