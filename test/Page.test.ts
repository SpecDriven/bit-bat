/**
 * The page the game is served in: what `index.html` promises the code, and
 * what happens when the page cannot give the game a screen.
 */
import { afterEach, assert, describe, it, vi } from "@effect/vitest"
import { readFileSync } from "node:fs"

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8")

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe("the page", () => {
  it("has one screen for the game to draw on, kept at four by three", () => {
    assert.lengthOf(html.match(/<canvas\b/g) ?? [], 1)
    assert.match(html, /<canvas id="screen"[^>]*aria-label="Bit-Bat game screen"/)
    assert.match(html, /canvas\s*\{[^}]*aspect-ratio:\s*4 \/ 3/)
    assert.match(html, /<script type="module" src="\/src\/main\.ts">/)
  })

  it("has the five touch buttons, each naming the keys it presses", () => {
    const buttons = [...html.matchAll(/<button type="button"[^>]*data-keys="([^"]*)" aria-label="([^"]*)"/g)]
    assert.deepStrictEqual(buttons.map((button) => [button[1], button[2]]), [
      ["Left", "Move left"],
      ["Right", "Move right"],
      ["Fire Yes Enter", "Fire, or confirm"],
      ["Pause", "Pause"],
      ["Exit", "Exit to title"]
    ])
  })

  it("shows the touch buttons instead of the key hints on a touch screen only", () => {
    assert.match(html, /\.pad\s*\{\s*display:\s*none;/)
    assert.match(html, /@media \(pointer: coarse\)\s*\{\s*\.pad\s*\{\s*display:\s*flex;\s*\}\s*\.keys\s*\{\s*display:\s*none;\s*\}\s*\}/)
  })

  it("lists the keys under the screen and says what the game is", () => {
    const text = html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/&larr;/g, "←")
      .replace(/&rarr;/g, "→").replace(/&middot;/g, "·").replace(/\s+/g, " ")
    assert.include(text, "Click the screen first. ← → or Ins / Del or A / D move · Space fire · P pause · X exit · M mute")
    assert.include(text, "An unofficial remake of Albert Savoia's 1980s DOS game, written in TypeScript with Effect.")
    assert.match(html, /<title>Bit-Bat<\/title>/)
  })

  it("says so on the page when the game cannot start", async () => {
    const said: Array<string> = []
    vi.stubGlobal("HTMLCanvasElement", class {})
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} })
    vi.stubGlobal("document", {
      // A page whose screen has gone missing.
      querySelector: () => null,
      createElement: () => ({ textContent: "" }),
      body: { append: (message: { textContent: string }) => void said.push(message.textContent) }
    })
    await import("../src/main.ts")
    await vi.waitFor(() => assert.lengthOf(said, 1))
    assert.strictEqual(said[0], "Bit-Bat could not start: No <canvas> matches \"#screen\"")
  })
})
