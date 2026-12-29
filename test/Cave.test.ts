import { assert, describe, it } from "@effect/vitest"
import { Effect, Random } from "effect"
import * as Cave from "../src/domain/Cave.ts"
import { CAVE_TOP, FLOOR_Y, GUN_MAX_X, GUN_MIN_X, GUN_W, GUN_Y, SCREEN_W } from "../src/domain/constants.ts"

const seeds = ["a", "b", "c", "d", "e", "f", "g", "h"]

describe("cave generation", () => {
  it.effect.each(seeds)("seed %s makes a playable cave", (seed) =>
    Effect.gen(function*() {
      const cave = yield* Cave.generate
      assert.lengthOf(cave.ceiling, SCREEN_W)
      for (const bottom of cave.ceiling) {
        assert.isTrue(Number.isInteger(bottom) && bottom >= CAVE_TOP && bottom <= FLOOR_Y)
      }
      // Solid walls at both edges, a high vault in the middle.
      assert.strictEqual(cave.ceiling[0], FLOOR_Y)
      assert.strictEqual(cave.ceiling[SCREEN_W - 1], FLOOR_Y)
      assert.isBelow(Math.min(...cave.ceiling.slice(120, 220)), 30)
      // Nothing hangs low enough to touch the gun anywhere it can stand.
      for (let x = GUN_MIN_X; x < GUN_MAX_X + GUN_W; x++) assert.isBelow(cave.ceiling[x]!, GUN_Y)
      // Stars sit in open air.
      for (const star of cave.stars) assert.isFalse(Cave.isRock(cave, star.x, star.y))
    }).pipe(Random.withSeed(seed)))

  it.effect("is the same cave for the same seed", () =>
    Effect.gen(function*() {
      const a = yield* Cave.generate.pipe(Random.withSeed("x"))
      const b = yield* Cave.generate.pipe(Random.withSeed("x"))
      const c = yield* Cave.generate.pipe(Random.withSeed("y"))
      assert.deepStrictEqual(a, b)
      assert.notDeepEqual(a.ceiling, c.ceiling)
    }))
})
