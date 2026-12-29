/**
 * Draws an `App` into a 320x200 buffer of CGA colour indices (0..3).
 *
 * Sprites are XORed onto the buffer exactly as the original does, which is
 * why a bat turns ghostly when it flies in front of the rock and why the
 * blob, drawn in the cave's own colour, shows up black against it.
 */
import type { App } from "../app/App.ts"
import {
  BOMB_H,
  BOMB_W,
  CAVE_TOP,
  FLOOR_Y,
  GUN_Y,
  SCREEN_H,
  SCREEN_W,
  SHOT_LEN
} from "../domain/constants.ts"
import { type ColorIndex, schemeFor } from "../domain/Level.ts"
import type { Game } from "../domain/Model.ts"
import { CELL, glyphs } from "./Font.ts"
import * as Sprites from "./Sprites.ts"

/** Four colours as 0xRRGGBB. */
export type Palette = readonly [number, number, number, number]

export const palettes = {
  /** CGA palette 0 as it looks in the footage: green / red / brown. */
  green: [0x000000, 0x62dc45, 0xa81f1f, 0xb5601f],
  /** CGA palette 1: cyan / magenta / white. */
  cyan: [0x000000, 0x5fcfbd, 0xb030b0, 0xb8b8b8],
  /** For anyone who answers N to "DO YOU WANT COLOR ?". */
  mono: [0x000000, 0x8a8a8a, 0xc6c6c6, 0xf4f4f4],
  /** Title and instruction screens: blue frame, grey text. */
  text: [0x000000, 0x0000aa, 0x55ffff, 0xc0c0c0]
} as const satisfies Record<string, Palette>

export interface Frame {
  readonly pixels: Uint8Array
  readonly palette: Palette
}

export const makeBuffer = (): Uint8Array => new Uint8Array(SCREEN_W * SCREEN_H)

// --- primitives ------------------------------------------------------------

const rect = (pixels: Uint8Array, x: number, y: number, w: number, h: number, color: ColorIndex) => {
  const x0 = Math.max(0, Math.round(x))
  const y0 = Math.max(0, Math.round(y))
  const x1 = Math.min(SCREEN_W, Math.round(x) + w)
  const y1 = Math.min(SCREEN_H, Math.round(y) + h)
  for (let py = y0; py < y1; py++) pixels.fill(color, py * SCREEN_W + x0, py * SCREEN_W + x1)
}

/** XOR a sprite onto the playfield. */
const blit = (
  pixels: Uint8Array,
  sprite: Sprites.Sprite,
  x: number,
  y: number,
  primary: ColorIndex,
  secondary: ColorIndex = primary
) => {
  const ox = Math.round(x)
  const oy = Math.round(y)
  for (let sy = 0; sy < sprite.height; sy++) {
    const py = oy + sy
    if (py < CAVE_TOP || py >= FLOOR_Y) continue
    for (let sx = 0; sx < sprite.width; sx++) {
      const cell = sprite.cells[sy * sprite.width + sx]!
      const px = ox + sx
      if (cell === 0 || px < 0 || px >= SCREEN_W) continue
      pixels[py * SCREEN_W + px]! ^= cell === 1 ? primary : secondary
    }
  }
}

/** Text on the 40x25 character grid, with an opaque black cell like the BIOS. */
const text = (pixels: Uint8Array, value: string, col: number, row: number, color: ColorIndex) => {
  for (let i = 0; i < value.length; i++) {
    const cx = (col + i) * CELL
    const cy = row * CELL
    if (cx < 0 || cx + CELL > SCREEN_W || cy < 0 || cy + CELL > SCREEN_H) continue
    rect(pixels, cx, cy, CELL, CELL, 0)
    const glyph = glyphs.get(value[i]!)
    if (glyph === undefined) continue
    for (let gy = 0; gy < 7; gy++) {
      const bits = glyph[gy]!
      for (let gx = 0; gx < CELL; gx++) {
        if (bits & (0x80 >> gx)) pixels[(cy + gy) * SCREEN_W + cx + gx] = color
      }
    }
  }
}

const centred = (pixels: Uint8Array, value: string, row: number, color: ColorIndex) =>
  text(pixels, value, Math.floor((40 - value.length) / 2), row, color)

const frame = (pixels: Uint8Array, rows: number, color: ColorIndex) => {
  const h = rows * CELL
  rect(pixels, 0, 0, SCREEN_W, CELL, color)
  rect(pixels, 0, h - CELL, SCREEN_W, CELL, color)
  rect(pixels, 0, 0, CELL, h, color)
  rect(pixels, SCREEN_W - CELL, 0, CELL, h, color)
}

// --- screens ---------------------------------------------------------------

const drawTitle = (pixels: Uint8Array, elapsed: number, high: number) => {
  frame(pixels, 25, 1)
  centred(pixels, "B I T - B A T", 3, 3)
  centred(pixels, "b y", 5, 3)
  centred(pixels, "ALBERT SAVOIA", 7, 3)
  centred(pixels, "A TYPESCRIPT + EFFECT REMAKE", 13, 2)
  if (high > 0) centred(pixels, `HIGH SCORE ${high}`, 16, 3)
  if (Math.floor(elapsed * 2.5) % 2 === 0) centred(pixels, "PRESS ANY KEY", 20, 3)
}

const drawInstructions = (pixels: Uint8Array, prompt: string) => {
  frame(pixels, 20, 1)
  centred(pixels, "INSTRUCTIONS", 3, 3)
  const lines = [
    "PRESS 'DEL` TO MOVE RIGHT.",
    "PRESS 'INS` TO MOVE LEFT.",
    "PRESS SPACE BAR TO FIRE.",
    "PRESS 'P` TO PAUSE.",
    "PRESS 'X` TO EXIT TO SYSTEM."
  ]
  lines.forEach((line, i) => text(pixels, line, 6, 6 + i * 2, 3))
  text(pixels, "(ARROW KEYS OR A/D MOVE TOO)", 6, 16, 2)
  centred(pixels, prompt, 22, 3)
}

const drawGame = (pixels: Uint8Array, game: Game, paused: boolean) => {
  const scheme = schemeFor(game.level)
  const { cave, phase } = game
  const columns = phase._tag === "Reveal" ? Math.min(SCREEN_W, phase.columns) : SCREEN_W

  // Rock, floor line and the glints in the dark.
  for (let x = 0; x < columns; x++) {
    const bottom = cave.ceiling[x]!
    for (let y = CAVE_TOP; y < bottom; y++) pixels[y * SCREEN_W + x] = scheme.cave
    pixels[FLOOR_Y * SCREEN_W + x] = scheme.cave
  }
  for (const star of cave.stars) {
    if (star.x < columns) pixels[star.y * SCREEN_W + star.x] = star.color
  }

  // Enemies.
  if (game.blob !== null) blit(pixels, Sprites.blob, game.blob.x, game.blob.y, scheme.blob)
  if (game.spider !== null) blit(pixels, Sprites.spider, game.spider.x, game.spider.y, scheme.spider, scheme.legs)
  for (const bat of game.bats) {
    const sprite = Math.floor(bat.flap * 7) % 2 === 0 ? Sprites.batUp : Sprites.batDown
    blit(pixels, sprite, bat.x, bat.y, scheme.bat)
  }
  for (const bomb of game.bombs) rect(pixels, bomb.x, bomb.y, BOMB_W, BOMB_H, scheme.bomb)

  // Gun and shot.
  if (game.shot !== null) rect(pixels, game.shot.x, game.shot.y, 1, SHOT_LEN, scheme.gun)
  const blinkOff = phase._tag === "Active" && phase.grace > 0 && Math.floor(phase.grace * 10) % 2 === 1
  if ((phase._tag === "Active" || phase._tag === "Reveal") && !blinkOff) {
    blit(pixels, Sprites.gun, game.gunX, GUN_Y, scheme.gun)
  }

  for (const p of game.particles) {
    const x = Math.round(p.x)
    const y = Math.round(p.y)
    if (x < 0 || x >= SCREEN_W || y < CAVE_TOP || y >= FLOOR_Y) continue
    pixels[y * SCREEN_W + x] = p.kind === "bat"
      ? scheme.bat
      : p.kind === "gun"
      ? scheme.gun
      : p.kind === "spider"
      ? scheme.spider
      : scheme.blob
  }

  // Status lines.
  text(pixels, "SCORE", 0, 0, scheme.text)
  text(pixels, String(game.score), 7, 0, scheme.text)
  text(pixels, "GUNS", 15, 0, scheme.text)
  text(pixels, String(game.guns).padStart(2), 20, 0, scheme.text)
  text(pixels, "HIGH", 26, 0, scheme.text)
  text(pixels, String(game.high), 32, 0, scheme.text)
  text(pixels, "<P>ause", 3, 24, scheme.text)
  text(pixels, "e<X>it", 12, 24, scheme.text)
  text(pixels, "INS/DEL", 20, 24, scheme.text)
  text(pixels, "<SPACE>", 29, 24, scheme.text)

  if (phase._tag === "Over") {
    if (phase.newHigh) centred(pixels, "CONGRATULATIONS YOU HAVE THE HIGH SCORE.", 4, scheme.text)
    centred(pixels, "GAME OVER", 10, scheme.text)
    centred(pixels, "PRESS RETURN TO START A NEW GAME", 12, scheme.text)
    centred(pixels, "PRESS 'X' TO STOP PLAYING", 14, scheme.text)
  } else if (paused) {
    centred(pixels, " PAUSED - PRESS P ", 11, scheme.text)
  }

  return scheme.palette
}

/** Draws the app into `pixels` and returns the frame to present. */
export const render = (app: App, pixels: Uint8Array): Frame => {
  pixels.fill(0)
  switch (app._tag) {
    case "Title":
      drawTitle(pixels, app.elapsed, app.high)
      return { pixels, palette: palettes.text }
    case "Instructions":
      drawInstructions(pixels, "DO YOU WANT COLOR ?  (Y/N)")
      return { pixels, palette: palettes.text }
    case "Ready":
      drawInstructions(pixels, "PRESS SPACE BAR TO START OR 'X' TO EXIT")
      return { pixels, palette: palettes.text }
    case "Playing": {
      const name = drawGame(pixels, app.game, app.paused)
      return { pixels, palette: app.color ? palettes[name] : palettes.mono }
    }
  }
}
