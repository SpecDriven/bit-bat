/**
 * The browser-facing layers, run against stand-ins for `window`, `document`,
 * `localStorage` and Web Audio.
 */
import { afterEach, assert, describe, it, vi } from "@effect/vitest"
import { Effect } from "effect"
import type { Key } from "../src/app/App.ts"
import type { SoundCue } from "../src/domain/Model.ts"
import { makeBuffer, palettes } from "../src/render/Renderer.ts"
import { Display } from "../src/services/Display.ts"
import { HighScores } from "../src/services/HighScores.ts"
import { Input } from "../src/services/Input.ts"
import { Sound } from "../src/services/Sound.ts"

afterEach(() => {
  vi.unstubAllGlobals()
})

// --- keyboard and touch ------------------------------------------------------

type Listener = (event: Record<string, unknown>) => void

/** A `window` that only knows about event listeners. */
const fakeWindow = () => {
  const listeners = new Map<string, Set<Listener>>()
  const prevented: Array<string> = []
  const dispatch = (type: string, event: Record<string, unknown> = {}) => {
    const label = String(event["code"] ?? type)
    for (const listener of listeners.get(type) ?? []) listener({ preventDefault: () => prevented.push(label), ...event })
  }
  vi.stubGlobal("window", {
    addEventListener: (type: string, listener: Listener) => {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener))
    },
    removeEventListener: (type: string, listener: Listener) => void listeners.get(type)?.delete(listener)
  })
  return {
    prevented,
    listening: () => [...listeners.values()].reduce((count, set) => count + set.size, 0),
    keyDown: (code: string, modifiers: Record<string, boolean> = {}) => dispatch("keydown", { code, ...modifiers }),
    keyUp: (code: string) => dispatch("keyup", { code }),
    blur: () => dispatch("blur"),
    pointer: (type: "pointerdown" | "pointerup" | "pointercancel", target: unknown) => dispatch(type, { target })
  }
}

/** An on-screen button, `<button data-keys="...">`, or with no keys the page around the buttons. */
const fakeButton = (keys?: string) => {
  class FakeElement {
    readonly dataset = keys === undefined ? {} : { keys }
    closest() {
      return keys === undefined ? null : this
    }
  }
  vi.stubGlobal("Element", FakeElement)
  return new FakeElement()
}

const withInput = <A>(body: (input: Input["Service"], page: ReturnType<typeof fakeWindow>) => Effect.Effect<A>) => {
  const page = fakeWindow()
  return Effect.gen(function*() {
    return yield* body(yield* Input, page)
  }).pipe(Effect.provide(Input.layer), Effect.map((result) => ({ result, page })))
}

const sorted = (pressed: ReadonlySet<Key>) => [...pressed].sort()

describe("the keyboard", () => {
  /** The code a browser reports for a key, and what the game takes it for. */
  const bindings = [
    ["Insert", "Left"],
    ["ArrowLeft", "Left"],
    ["KeyA", "Left"],
    ["Numpad0", "Left"],
    ["Delete", "Right"],
    ["ArrowRight", "Right"],
    ["KeyD", "Right"],
    ["NumpadDecimal", "Right"],
    ["Space", "Fire"],
    ["KeyP", "Pause"],
    ["KeyX", "Exit"],
    ["Enter", "Enter"],
    ["NumpadEnter", "Enter"],
    ["KeyY", "Yes"],
    ["KeyN", "No"],
    ["KeyM", "Mute"]
  ] as const

  it.effect.each(bindings)("reads %s as %s", ([code, key]) =>
    withInput((input, page) =>
      Effect.gen(function*() {
        page.keyDown(code)
        const down = yield* input.poll
        assert.deepStrictEqual(sorted(down.pressed), ["Any", key].sort())
        assert.deepStrictEqual(
          { left: down.left, right: down.right, fire: down.fire },
          { left: key === "Left", right: key === "Right", fire: key === "Fire" }
        )
        page.keyUp(code)
        const up = yield* input.poll
        assert.deepStrictEqual({ ...up, pressed: [...up.pressed] }, { left: false, right: false, fire: false, pressed: [] })
      })
    ))

  it.effect("counts any other key as a key press and nothing more", () =>
    withInput((input, page) =>
      Effect.gen(function*() {
        page.keyDown("KeyQ")
        page.keyDown("F5")
        const frame = yield* input.poll
        assert.deepStrictEqual({ ...frame, pressed: [...frame.pressed] }, { left: false, right: false, fire: false, pressed: ["Any"] })
      })
    ))

  it.effect("reports a key held down as one press, however long it repeats", () =>
    withInput((input, page) =>
      Effect.gen(function*() {
        page.keyDown("Space")
        page.keyDown("Space")
        const first = yield* input.poll
        assert.deepStrictEqual(sorted(first.pressed), ["Any", "Fire"])
        page.keyDown("Space")
        page.keyDown("Space")
        const second = yield* input.poll
        assert.lengthOf([...second.pressed], 0)
        assert.isTrue(second.fire)
        // Let go and press again: that is a new press.
        page.keyUp("Space")
        page.keyDown("Space")
        assert.deepStrictEqual(sorted((yield* input.poll).pressed), ["Any", "Fire"])
      })
    ))

  it.effect("gathers everything pressed between two polls", () =>
    withInput((input, page) =>
      Effect.gen(function*() {
        page.keyDown("KeyY")
        page.keyUp("KeyY")
        page.keyDown("Space")
        page.keyUp("Space")
        const frame = yield* input.poll
        assert.deepStrictEqual(sorted(frame.pressed), ["Any", "Fire", "Yes"])
        assert.isFalse(frame.fire)
      })
    ))

  it.effect("moves both ways at once when two movement keys are down", () =>
    withInput((input, page) =>
      Effect.gen(function*() {
        page.keyDown("ArrowLeft")
        page.keyDown("KeyD")
        const both = yield* input.poll
        assert.isTrue(both.left && both.right)
        // Two keys for the same direction: letting one go keeps moving.
        page.keyUp("KeyD")
        page.keyDown("Insert")
        page.keyUp("ArrowLeft")
        const one = yield* input.poll
        assert.isTrue(one.left && !one.right)
      })
    ))

  it.effect("leaves keys pressed with Cmd, Ctrl or Alt to the browser", () =>
    withInput((input, page) =>
      Effect.gen(function*() {
        page.keyDown("KeyX", { metaKey: true })
        page.keyDown("KeyP", { ctrlKey: true })
        page.keyDown("ArrowLeft", { altKey: true })
        const frame = yield* input.poll
        assert.deepStrictEqual({ ...frame, pressed: [...frame.pressed] }, { left: false, right: false, fire: false, pressed: [] })
        assert.lengthOf(page.prevented, 0)
      })
    ))

  it.effect("keeps the game's keys and the arrow keys from scrolling the page", () =>
    withInput((_, page) =>
      Effect.sync(() => {
        for (const code of ["Space", "ArrowLeft", "ArrowUp", "ArrowDown", "Enter", "KeyQ", "Tab", "F5"]) page.keyDown(code)
        assert.deepStrictEqual(page.prevented, ["Space", "ArrowLeft", "ArrowUp", "ArrowDown", "Enter"])
      })
    ))

  it.effect("lets go of every held key when the window loses focus", () =>
    withInput((input, page) =>
      Effect.gen(function*() {
        page.keyDown("ArrowRight")
        page.keyDown("Space")
        assert.isTrue((yield* input.poll).right)
        page.blur()
        const frame = yield* input.poll
        assert.deepStrictEqual({ left: frame.left, right: frame.right, fire: frame.fire }, { left: false, right: false, fire: false })
      })
    ))

  it.effect("stops listening when the game is shut down", () =>
    Effect.gen(function*() {
      const { result, page } = yield* withInput((_, page) => Effect.sync(() => page.listening()))
      assert.strictEqual(result, 6)
      assert.strictEqual(page.listening(), 0)
    }))
})

describe("the touch buttons", () => {
  /** Each button's `data-keys`, and what a touch on it presses. */
  const buttons = [
    ["Left", ["Any", "Left"]],
    ["Right", ["Any", "Right"]],
    ["Fire Yes Enter", ["Any", "Enter", "Fire", "Yes"]],
    ["Pause", ["Any", "Pause"]],
    ["Exit", ["Any", "Exit"]]
  ] as const

  it.effect.each(buttons)("the %s button presses its keys for as long as it is touched", ([keys, pressed]) =>
    withInput((input, page) =>
      Effect.gen(function*() {
        const button = fakeButton(keys)
        page.pointer("pointerdown", button)
        const down = yield* input.poll
        assert.deepStrictEqual(sorted(down.pressed), [...pressed])
        assert.deepStrictEqual(
          { left: down.left, right: down.right, fire: down.fire },
          { left: keys === "Left", right: keys === "Right", fire: keys.includes("Fire") }
        )
        assert.deepStrictEqual(page.prevented, ["pointerdown"])
        const held = yield* input.poll
        assert.lengthOf([...held.pressed], 0)
        assert.strictEqual(held.fire, keys.includes("Fire"))
        page.pointer("pointerup", button)
        const up = yield* input.poll
        assert.deepStrictEqual({ left: up.left, right: up.right, fire: up.fire }, { left: false, right: false, fire: false })
      })
    ))

  it.effect("are all let go when the finger lifts or the touch is cancelled away from them", () =>
    withInput((input, page) =>
      Effect.gen(function*() {
        for (const end of ["pointerup", "pointercancel"] as const) {
          page.pointer("pointerdown", fakeButton("Right"))
          page.pointer("pointerdown", fakeButton("Fire Yes Enter"))
          const down = yield* input.poll
          assert.isTrue(down.right && down.fire)
          page.pointer(end, fakeButton())
          const up = yield* input.poll
          assert.isFalse(up.right || up.fire)
        }
      })
    ))

  it.effect("ignore a touch anywhere else on the page", () =>
    withInput((input, page) =>
      Effect.gen(function*() {
        page.pointer("pointerdown", fakeButton())
        const frame = yield* input.poll
        assert.lengthOf([...frame.pressed], 0)
        assert.lengthOf(page.prevented, 0)
      })
    ))
})

// --- the high score ----------------------------------------------------------

const fakeStorage = (initial: Record<string, string> = {}) => {
  const items = new Map(Object.entries(initial))
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value)
    }
  })
  return items
}

const withScores = <A>(body: (scores: HighScores["Service"]) => Effect.Effect<A>) =>
  Effect.gen(function*() {
    return yield* body(yield* HighScores)
  }).pipe(Effect.provide(HighScores.localStorage))

describe("the stored high score", () => {
  it.effect("is read from the browser's storage", () => {
    fakeStorage({ "bit-bat/high-score": "48210" })
    return withScores((scores) =>
      Effect.gen(function*() {
        assert.strictEqual(yield* scores.get, 48210)
      })
    )
  })

  it.effect("is written under bit-bat/high-score and read back on the next visit", () => {
    const items = fakeStorage()
    return Effect.gen(function*() {
      yield* withScores((scores) => scores.set(51000))
      assert.deepStrictEqual([...items], [["bit-bat/high-score", "51000"]])
      // A new visit: a new layer over the same storage.
      assert.strictEqual(yield* withScores((scores) => scores.get), 51000)
    })
  })

  it.effect("is zero on a first visit", () => {
    fakeStorage()
    return withScores((scores) =>
      Effect.gen(function*() {
        assert.strictEqual(yield* scores.get, 0)
      })
    )
  })

  /** What could be found in storage that is not a positive whole number. */
  const notScores = ["abc", "-500", "1200.5", "", "NaN", "Infinity", "1e400"]

  it.effect.each(notScores)("reads a stored %s as no high score", (stored) => {
    fakeStorage({ "bit-bat/high-score": stored })
    return withScores((scores) =>
      Effect.gen(function*() {
        assert.strictEqual(yield* scores.get, 0)
      })
    )
  })

  it.effect("is kept in memory for the visit when storage refuses to work", () => {
    const refuse = () => {
      throw new Error("The operation is insecure.")
    }
    vi.stubGlobal("window", { localStorage: { getItem: refuse, setItem: refuse } })
    return withScores((scores) =>
      Effect.gen(function*() {
        assert.strictEqual(yield* scores.get, 0)
        yield* scores.set(7300)
        assert.strictEqual(yield* scores.get, 7300)
      })
    )
  })

  it.effect("is kept in memory when there is no storage at all", () =>
    // Nothing is stubbed: there is no `window` here, as in a sandboxed frame without storage.
    withScores((scores) =>
      Effect.gen(function*() {
        assert.strictEqual(yield* scores.get, 0)
        yield* scores.set(900)
        assert.strictEqual(yield* scores.get, 900)
      })
    ))
})

// --- sound ---------------------------------------------------------------------

interface Voice {
  type: string
  frequency: number
  volume: number
  start: number
  stop: number
}

const fakeAudio = (state: "running" | "suspended" = "running") => {
  const voices: Array<Voice> = []
  const made = { contexts: 0, resumed: 0, closed: 0 }
  class FakeAudioContext {
    readonly currentTime = 10
    readonly destination = {}
    state = state
    constructor() {
      made.contexts++
    }
    resume() {
      made.resumed++
      return Promise.resolve()
    }
    close() {
      made.closed++
      return Promise.resolve()
    }
    createGain() {
      return { gain: { value: 1 }, connect: () => this.destination }
    }
    createOscillator() {
      const voice: Voice = { type: "", frequency: 0, volume: 0, start: 0, stop: 0 }
      voices.push(voice)
      return {
        set type(value: string) {
          voice.type = value
        },
        frequency: {
          set value(hz: number) {
            voice.frequency = hz
          }
        },
        connect: (gain: { gain: { value: number }; connect: () => unknown }) => {
          voice.volume = gain.gain.value
          return gain
        },
        start: (at: number) => void (voice.start = at),
        stop: (at: number) => void (voice.stop = at)
      }
    }
  }
  vi.stubGlobal("AudioContext", FakeAudioContext)
  return { voices, made }
}

const withSound = <A>(body: (sound: Sound["Service"]) => Effect.Effect<A>) =>
  Effect.gen(function*() {
    return yield* body(yield* Sound)
  }).pipe(Effect.provide(Sound.layer))

const allCues: ReadonlyArray<SoundCue> = ["Start", "Shoot", "BatHit", "BigHit", "GunLost", "LevelUp", "ExtraGun", "GameOver"]

describe("sound", () => {
  it.effect("plays each cue as a run of square-wave notes, one at a time", () => {
    const audio = fakeAudio()
    return withSound((sound) =>
      Effect.gen(function*() {
        yield* sound.play("Shoot")
        assert.deepStrictEqual(audio.voices.map((voice) => [voice.type, voice.frequency]), [["square", 990], ["square", 740]])
        // The second note starts when the first one stops.
        assert.closeTo(audio.voices[0]!.start, 10, 1e-9)
        assert.closeTo(audio.voices[0]!.stop, 10.025, 1e-9)
        assert.closeTo(audio.voices[1]!.start, 10.025, 1e-9)
        assert.closeTo(audio.voices[1]!.stop, 10.055, 1e-9)
        assert.isTrue(audio.voices.every((voice) => voice.volume > 0 && voice.volume < 0.1))
      })
    )
  })

  /** Each cue, how many notes it is, and whether they climb or fall. */
  const jingles = [
    ["Start", 3, "up"],
    ["Shoot", 2, "down"],
    ["BatHit", 3, "down"],
    ["BigHit", 4, "up"],
    ["GunLost", 7, "down"],
    ["LevelUp", 4, "up"],
    ["ExtraGun", 4, "up"],
    ["GameOver", 4, "down"]
  ] as const

  it.effect.each(jingles)("the %s cue is %i notes going %s", ([cue, notes, direction]) => {
    const audio = fakeAudio()
    return withSound((sound) =>
      Effect.gen(function*() {
        yield* sound.play(cue)
        const pitches = audio.voices.map((voice) => voice.frequency)
        assert.lengthOf(pitches, notes)
        const ordered = [...pitches].sort((a, b) => direction === "up" ? a - b : b - a)
        assert.deepStrictEqual(pitches, ordered)
      })
    )
  })

  it.effect("is silent while muted and back when unmuted", () => {
    const audio = fakeAudio()
    return withSound((sound) =>
      Effect.gen(function*() {
        assert.isTrue(yield* sound.toggleMute)
        for (const cue of allCues) yield* sound.play(cue)
        assert.lengthOf(audio.voices, 0)
        assert.isFalse(yield* sound.toggleMute)
        yield* sound.play("Shoot")
        assert.lengthOf(audio.voices, 2)
      })
    )
  })

  it.effect("starts the browser's audio on the first cue, and wakes it if the browser suspended it", () => {
    const audio = fakeAudio("suspended")
    return Effect.gen(function*() {
      yield* withSound((sound) =>
        Effect.gen(function*() {
          assert.strictEqual(audio.made.contexts, 0)
          yield* sound.play("Start")
          yield* sound.play("Shoot")
          assert.strictEqual(audio.made.contexts, 1)
          assert.strictEqual(audio.made.resumed, 2)
        })
      )
      // Shutting the game down gives the audio back.
      assert.strictEqual(audio.made.closed, 1)
    })
  })

  it.effect("stays quiet, and the game goes on, in a browser without audio", () =>
    // Nothing is stubbed: there is no AudioContext here.
    withSound((sound) =>
      Effect.gen(function*() {
        for (const cue of allCues) yield* sound.play(cue)
      })
    ))

  it.effect("stays quiet, and the game goes on, when the browser refuses audio", () => {
    vi.stubGlobal(
      "AudioContext",
      class {
        constructor() {
          throw new Error("NotAllowedError")
        }
      }
    )
    return withSound((sound) =>
      Effect.gen(function*() {
        for (const cue of allCues) yield* sound.play(cue)
      })
    )
  })
})

// --- the screen ----------------------------------------------------------------

const fakeDocument = (options: { canvas?: boolean; context?: boolean } = {}) => {
  const drawn: Array<ReadonlyArray<unknown>> = []
  const image = { data: new Uint8ClampedArray(320 * 200 * 4) }
  let put = 0
  class FakeCanvas {
    width = 300
    height = 150
    getContext(kind: string) {
      if (kind !== "2d" || options.context === false) return null
      return {
        imageSmoothingEnabled: true,
        createImageData: () => image,
        putImageData: () => void put++,
        drawImage: (...args: ReadonlyArray<unknown>) => void drawn.push(args),
        canvas: this
      }
    }
  }
  const screen = new FakeCanvas()
  const contexts: Array<{ imageSmoothingEnabled: boolean }> = []
  const getContext = screen.getContext.bind(screen)
  screen.getContext = (kind: string) => {
    const context = getContext(kind)
    if (context !== null) contexts.push(context)
    return context
  }
  const offscreen: Array<FakeCanvas> = []
  vi.stubGlobal("HTMLCanvasElement", FakeCanvas)
  vi.stubGlobal("document", {
    querySelector: (selector: string) => selector === "#screen" && options.canvas !== false ? screen : null,
    createElement: () => {
      const canvas = new FakeCanvas()
      offscreen.push(canvas)
      return canvas
    }
  })
  return { screen, offscreen, contexts, image, drawn, puts: () => put }
}

const withDisplay = <A>(selector: string, body: (display: Display["Service"]) => Effect.Effect<A>) =>
  Effect.gen(function*() {
    return yield* body(yield* Display)
  }).pipe(Effect.provide(Display.canvas(selector)))

describe("the display", () => {
  it.effect("stretches the 320x200 screen onto a 1600x1200 canvas with hard-edged pixels", () => {
    const page = fakeDocument()
    return withDisplay("#screen", (display) =>
      Effect.gen(function*() {
        assert.deepStrictEqual([page.screen.width, page.screen.height], [1600, 1200])
        assert.deepStrictEqual([page.offscreen[0]!.width, page.offscreen[0]!.height], [320, 200])
        assert.isFalse(page.contexts[0]!.imageSmoothingEnabled)

        yield* display.present({ pixels: makeBuffer(), palette: palettes.green })
        assert.strictEqual(page.puts(), 1)
        assert.deepStrictEqual(page.drawn, [[page.offscreen[0], 0, 0, 1600, 1200]])
      })
    )
  })

  it.effect("paints each pixel in its palette colour", () => {
    const page = fakeDocument()
    return withDisplay("#screen", (display) =>
      Effect.gen(function*() {
        const pixels = makeBuffer()
        pixels.set([0, 1, 2, 3])
        const rgba = (pixel: number) => [...page.image.data.slice(pixel * 4, pixel * 4 + 4)]

        yield* display.present({ pixels, palette: palettes.green })
        assert.deepStrictEqual([0, 1, 2, 3].map(rgba), [
          [0x00, 0x00, 0x00, 0xff],
          [0x62, 0xdc, 0x45, 0xff],
          [0xa8, 0x1f, 0x1f, 0xff],
          [0xb5, 0x60, 0x1f, 0xff]
        ])
        // The same pixels under another palette: nothing but the colours changes.
        yield* display.present({ pixels, palette: palettes.cyan })
        assert.deepStrictEqual([1, 2, 3].map(rgba), [
          [0x5f, 0xcf, 0xbd, 0xff],
          [0xb0, 0x30, 0xb0, 0xff],
          [0xb8, 0xb8, 0xb8, 0xff]
        ])
      })
    )
  })

  it.effect("fails with a message when the page has no screen to draw on", () => {
    fakeDocument({ canvas: false })
    return Effect.gen(function*() {
      const error = yield* withDisplay("#screen", () => Effect.void).pipe(Effect.flip)
      assert.strictEqual(error._tag, "DisplayError")
      assert.strictEqual(error.message, "No <canvas> matches \"#screen\"")
    })
  })

  it.effect("fails with a message when the browser cannot draw in 2D", () => {
    fakeDocument({ context: false })
    return Effect.gen(function*() {
      const error = yield* withDisplay("#screen", () => Effect.void).pipe(Effect.flip)
      assert.strictEqual(error.message, "2D canvas is not available")
    })
  })
})

describe("the four palettes", () => {
  it("are black plus three colours each", () => {
    assert.deepStrictEqual(palettes, {
      green: [0x000000, 0x62dc45, 0xa81f1f, 0xb5601f],
      cyan: [0x000000, 0x5fcfbd, 0xb030b0, 0xb8b8b8],
      mono: [0x000000, 0x8a8a8a, 0xc6c6c6, 0xf4f4f4],
      text: [0x000000, 0x0000aa, 0x55ffff, 0xc0c0c0]
    })
  })
})
