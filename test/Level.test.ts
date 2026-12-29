import { assert, describe, it } from "@effect/vitest"
import { paramsFor, schemeFor } from "../src/domain/Level.ts"

describe("the difficulty curve", () => {
  /** level, bats, bomb px/s, homing px/s2, homing cap px/s, bombs in the air, spider px/s */
  const curve = [
    [1, 3, 52, 0, 0, 3, 58],
    [2, 4, 59, 16, 9, 5, 67],
    [3, 5, 66, 32, 18, 7, 76],
    [4, 6, 73, 48, 27, 9, 85],
    [5, 7, 80, 64, 36, 11, 94],
    [6, 8, 87, 80, 45, 13, 103],
    [7, 8, 94, 96, 54, 14, 112],
    [8, 8, 101, 110, 60, 14, 120],
    [9, 8, 108, 110, 60, 14, 120]
  ] as const

  it.each(curve)("level %i has %i bats, bombs at %i px/s homing at %i up to %i px/s, %i in the air, spiders at %i px/s", (level, bats, bombSpeed, homing, homingMax, maxBombs, spiderSpeed) => {
    const params = paramsFor(level)
    assert.strictEqual(params.batCount, bats)
    assert.strictEqual(params.bombSpeed, bombSpeed)
    assert.strictEqual(params.homing, homing)
    assert.strictEqual(params.homingMax, homingMax)
    assert.strictEqual(params.maxBombs, maxBombs)
    assert.strictEqual(params.spiderSpeed, spiderSpeed)
  })

  /** level, shortest and longest wait between a bat's bombs, shortest and longest wait for a spider */
  const waits = [
    [1, 1.5, 4.2, 22, 36],
    [2, 1.38, 3.9, 18.5, 31],
    [3, 1.26, 3.6, 15, 26],
    [5, 1.02, 3, 8, 16],
    [7, 0.78, 2.4, 5, 9],
    [10, 0.6, 1.6, 5, 9]
  ] as const

  it.each(waits)("level %i bats wait %f to %f s between bombs and spiders %f to %f s", (level, fireMin, fireMax, spiderMin, spiderMax) => {
    const params = paramsFor(level)
    assert.closeTo(params.fireMin, fireMin, 1e-9)
    assert.closeTo(params.fireMax, fireMax, 1e-9)
    assert.closeTo(params.spiderMin, spiderMin, 1e-9)
    assert.closeTo(params.spiderMax, spiderMax, 1e-9)
  })

  it("lets bats dive lower on later levels, down to row 166", () => {
    assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 12].map((level) => paramsFor(level).batFloor), [150, 154, 158, 162, 166, 166, 166])
  })

  it("makes blobs faster and heavier level by level", () => {
    assert.isFalse(paramsFor(1).blobEnabled)
    for (let level = 2; level < 12; level++) {
      assert.isTrue(paramsFor(level).blobEnabled)
      assert.isAtLeast(paramsFor(level + 1).blobSpeed, paramsFor(level).blobSpeed)
      assert.isAtLeast(paramsFor(level + 1).blobSink, paramsFor(level).blobSink)
    }
    assert.closeTo(paramsFor(2).blobSpeed, 29, 1e-9)
    assert.closeTo(paramsFor(2).blobSink, 3.7, 1e-9)
    assert.strictEqual(paramsFor(9).blobSpeed, 50)
    assert.strictEqual(paramsFor(9).blobSink, 8)
  })

  it("stops getting harder at level ten", () => {
    assert.notDeepEqual(paramsFor(9), paramsFor(10))
    for (const level of [11, 15, 40]) assert.deepStrictEqual(paramsFor(level), paramsFor(10))
  })
})

describe("colour schemes", () => {
  it("repeat every five levels", () => {
    for (let level = 1; level <= 5; level++) {
      assert.strictEqual(schemeFor(level + 5), schemeFor(level))
      assert.strictEqual(schemeFor(level + 10), schemeFor(level))
    }
  })

  it("draw the brown cave with green bats, gun and text", () => {
    const brown = schemeFor(5)
    assert.deepStrictEqual(
      { palette: brown.palette, cave: brown.cave, bat: brown.bat, gun: brown.gun, text: brown.text, blob: brown.blob },
      { palette: "green", cave: 3, bat: 1, gun: 1, text: 1, blob: 3 }
    )
    // Everywhere else the cave is colour 1, bats colour 2, gun and text colour 3.
    for (const level of [1, 2, 3, 4]) {
      const scheme = schemeFor(level)
      assert.deepStrictEqual([scheme.cave, scheme.bat, scheme.gun, scheme.text], [1, 2, 3, 3])
    }
  })
})
