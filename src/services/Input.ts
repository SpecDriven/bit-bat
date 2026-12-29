import { Context, Effect, Layer } from "effect"
import type { InputFrame, Key } from "../app/App.ts"

/**
 * Keyboard (and touch-button) state, sampled once per frame.
 */
export class Input extends Context.Service<Input, {
  /** What is held right now, plus everything pressed since the last poll. */
  readonly poll: Effect.Effect<InputFrame>
}>()("bit-bat/services/Input") {
  /** Listens on `window`; listeners are removed when the layer's scope closes. */
  static readonly layer = Layer.effect(
    Input,
    Effect.gen(function*() {
      const held = new Set<string>()
      let pressed = new Set<Key>()

      const press = (source: string, keys: ReadonlyArray<Key>) => {
        if (!held.has(source)) {
          for (const key of keys) pressed.add(key)
          pressed.add("Any")
        }
        held.add(source)
      }
      const release = (source: string) => held.delete(source)

      const onKeyDown = (event: KeyboardEvent) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return
        const keys = bindings[event.code]
        if (keys !== undefined || event.code.startsWith("Arrow")) event.preventDefault()
        press(event.code, keys ?? [])
      }
      const onKeyUp = (event: KeyboardEvent) => release(event.code)
      const onBlur = () => held.clear()

      // On-screen buttons: <button data-keys="Fire Yes Enter">.
      const buttonKeys = (target: EventTarget | null): ReadonlyArray<Key> | undefined => {
        const button = target instanceof Element ? target.closest<HTMLElement>("[data-keys]") : null
        return button?.dataset["keys"]?.split(" ") as ReadonlyArray<Key> | undefined
      }
      const onPointerDown = (event: PointerEvent) => {
        const keys = buttonKeys(event.target)
        if (keys === undefined) return
        event.preventDefault()
        press(`pointer:${keys.join("+")}`, keys)
      }
      const onPointerUp = (event: PointerEvent) => {
        const keys = buttonKeys(event.target)
        if (keys === undefined) {
          for (const source of held) if (source.startsWith("pointer:")) held.delete(source)
        } else {
          release(`pointer:${keys.join("+")}`)
        }
      }

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          window.addEventListener("keydown", onKeyDown)
          window.addEventListener("keyup", onKeyUp)
          window.addEventListener("blur", onBlur)
          window.addEventListener("pointerdown", onPointerDown)
          window.addEventListener("pointerup", onPointerUp)
          window.addEventListener("pointercancel", onPointerUp)
        }),
        () =>
          Effect.sync(() => {
            window.removeEventListener("keydown", onKeyDown)
            window.removeEventListener("keyup", onKeyUp)
            window.removeEventListener("blur", onBlur)
            window.removeEventListener("pointerdown", onPointerDown)
            window.removeEventListener("pointerup", onPointerUp)
            window.removeEventListener("pointercancel", onPointerUp)
          })
      )

      const isHeld = (key: Key) => {
        for (const source of held) {
          if (source.startsWith("pointer:") ? source.slice(8).split("+").includes(key) : bindings[source]?.includes(key)) {
            return true
          }
        }
        return false
      }

      const poll = Effect.sync((): InputFrame => {
        const frame = { left: isHeld("Left"), right: isHeld("Right"), fire: isHeld("Fire"), pressed }
        pressed = new Set()
        return frame
      })

      return Input.of({ poll })
    })
  )
}

/**
 * INS / DEL are the original keys. Arrows and A / D are added because few
 * keyboards still have an Insert key under the left hand.
 */
const bindings: Record<string, ReadonlyArray<Key>> = {
  Insert: ["Left"],
  ArrowLeft: ["Left"],
  KeyA: ["Left"],
  Numpad0: ["Left"],
  Delete: ["Right"],
  ArrowRight: ["Right"],
  KeyD: ["Right"],
  NumpadDecimal: ["Right"],
  Space: ["Fire"],
  KeyP: ["Pause"],
  KeyX: ["Exit"],
  Enter: ["Enter"],
  NumpadEnter: ["Enter"],
  KeyY: ["Yes"],
  KeyN: ["No"],
  KeyM: ["Mute"]
}
