/**
 * Sprite bitmaps, redrawn by hand in the style of the original.
 *
 *   #  primary colour      +  secondary colour      .  transparent
 */

export interface Sprite {
  readonly width: number
  readonly height: number
  /** 0 = transparent, 1 = primary, 2 = secondary. */
  readonly cells: Uint8Array
}

const sprite = (...rows: ReadonlyArray<string>): Sprite => {
  const width = rows[0]!.length
  const cells = new Uint8Array(width * rows.length)
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) cells[y * width + x] = row[x] === "#" ? 1 : row[x] === "+" ? 2 : 0
  })
  return { width, height: rows.length, cells }
}

export const gun = sprite(
  "...#...",
  "...#...",
  "...#...",
  "#######",
  "#######",
  "#######",
  "#######",
  "#######",
  "#######"
)

/** Wings up, body hanging in the middle. */
export const batUp = sprite(
  ".##.....##.",
  "#..##.##..#",
  ".##.#.#.##.",
  "....###....",
  "....###...."
)

/** Wings swept down. */
export const batDown = sprite(
  "..##...##..",
  ".##.###.##.",
  ".###...###.",
  ".##.....##.",
  "##.......##"
)

export const blob = sprite(
  "..#####..",
  ".#######.",
  "##.###.##",
  "#########",
  "#########",
  "#########",
  ".#######.",
  "..#####.."
)

export const spider = sprite(
  "...###...",
  ".#######.",
  "##.###.##",
  "#########",
  "##+...+##",
  "##+...+##",
  "#.+...+.#",
  "#.+...+.#"
)
