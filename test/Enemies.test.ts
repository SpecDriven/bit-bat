import { assert, describe, it } from "@effect/vitest"
import { Effect, Random } from "effect"
import * as Cave from "../src/domain/Cave.ts"
import {
  BAT_H,
  BAT_MIN_Y,
  BAT_W,
  BLOB_H,
  BLOB_W,
  CAVE_TOP,
  DT,
  FLOOR_Y,
  GUN_Y,
  LEVEL_SECONDS,
  SCREEN_W,
  SPIDER_H,
  SPIDER_W,
  START_GUNS,
  TICK_RATE
} from "../src/domain/constants.ts"
import * as Game from "../src/domain/Game.ts"
import { paramsFor } from "../src/domain/Level.ts"
import { type Game as GameState, idle } from "../src/domain/Model.ts"
import { cues, fire, HANGING, hangingBat, inPlay, parkedBats, run, stalactite, untouchable } from "./support.ts"

const seeded = Random.withSeed("test-cave")

/** Level one with its three bats parked, so that only what a test adds is on the move. */
const quiet = (overrides: Partial<GameState> = {}) => inPlay({ bats: parkedBats, batSpawns: [], ...overrides })

describe("bats", () => {
  it.effect("fly in one after another from the roof at the start of a game", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: untouchable })
      assert.deepStrictEqual(start.batSpawns, [0.3, 1, 1.7])
      for (const [seconds, bats] of [[0.2, 0], [0.5, 1], [1.2, 2], [1.9, 3]] as const) {
        const { game } = yield* run(start, Math.round(seconds * TICK_RATE))
        assert.lengthOf(game.bats, bats, `after ${seconds} s`)
      }
      // A bat is first seen at the top of the cave, already heading down.
      const first = yield* run(start, TICK_RATE, idle, (game) => game.bats.length > 0)
      assert.strictEqual(first.game.bats[0]!.y, BAT_MIN_Y)
      assert.isAbove(first.game.bats[0]!.vy, 0)
    }).pipe(seeded))

  it.effect("are replaced one to 2.6 seconds after being shot", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ phase: untouchable })
      const target = hangingBat(start.gunX - 2, 100, { id: 1 })
      const shot = yield* run(
        { ...start, bats: [target, ...parkedBats.slice(0, 2)], nextBatId: 2 },
        200,
        fire,
        (game) => game.score > 0
      )
      assert.lengthOf(shot.game.bats, 2)
      assert.lengthOf(shot.game.batSpawns, 1)
      assert.isAtLeast(shot.game.batSpawns[0]!, 1)
      assert.isAtMost(shot.game.batSpawns[0]!, 2.6)

      const early = yield* run(shot.game, TICK_RATE - 1)
      assert.lengthOf(early.game.bats, 2)
      const later = yield* run(shot.game, Math.ceil(2.6 * TICK_RATE) + 1, idle, (game) => game.bats.length === 3)
      assert.lengthOf(later.game.bats, 3)
      const newcomer = later.game.bats.find((bat) => bat.id !== HANGING)
      assert.strictEqual(newcomer?.id, 2)
      assert.strictEqual(newcomer?.y, BAT_MIN_Y)
    }).pipe(seeded))

  it.effect("burst into debris that falls and fades", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ phase: untouchable })
      const shot = yield* run(
        { ...start, bats: [hangingBat(start.gunX - 2, 100), ...parkedBats.slice(0, 2)] },
        200,
        fire,
        (game) => game.score > 0
      )
      assert.lengthOf(shot.game.particles, 9)
      assert.isTrue(shot.game.particles.every((particle) => particle.kind === "bat"))
      const { game } = yield* run(shot.game, TICK_RATE)
      assert.lengthOf(game.particles, 0)
    }).pipe(seeded))
})

describe("bombs", () => {
  it.effect("are dropped straight down from under a bat whose wait is over", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ phase: untouchable })
      const bomber = hangingBat(100, 90, { cooldown: DT / 2 })
      const dropped = yield* run({ ...start, bats: [bomber, ...parkedBats.slice(0, 2)] }, 1)
      assert.deepStrictEqual(dropped.game.bombs, [{
        x: bomber.x + BAT_W / 2 - 1,
        y: bomber.y + BAT_H,
        vx: 0,
        vy: paramsFor(1).bombSpeed
      }])
      // The bat then waits again, as long as the level says.
      assert.isAtLeast(dropped.game.bats[0]!.cooldown, paramsFor(1).fireMin)
      assert.isAtMost(dropped.game.bats[0]!.cooldown, paramsFor(1).fireMax)

      const { game } = yield* run(dropped.game, TICK_RATE)
      assert.lengthOf(game.bombs, 1)
      assert.strictEqual(game.bombs[0]!.x, bomber.x + BAT_W / 2 - 1)
      assert.closeTo(game.bombs[0]!.y, bomber.y + BAT_H + paramsFor(1).bombSpeed, 1e-6)
    }).pipe(seeded))

  it.effect("are held back while the level's limit is already in the air", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ phase: untouchable })
      const falling = Array.from({ length: paramsFor(1).maxBombs }, (_, i) => ({ x: 200 + i * 10, y: 60, vx: 0, vy: 52 }))
      const bomber = hangingBat(100, 90, { cooldown: DT / 2 })
      const { game } = yield* run({ ...start, bombs: falling, bats: [bomber, ...parkedBats.slice(0, 2)] }, 1)
      assert.lengthOf(game.bombs, paramsFor(1).maxBombs)
      // It tries again in a fraction of a second.
      assert.isAtLeast(game.bats[0]!.cooldown, 0.2)
      assert.isAtMost(game.bats[0]!.cooldown, 0.6)
    }).pipe(seeded))

  it.effect("are not dropped by a bat that is over rock", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ phase: untouchable })
      const column = stalactite(start.cave)
      assert.isAbove(column, 0, "the test cave has a long stalactite on the left")
      const bomber = hangingBat(column - BAT_W / 2, 30, { cooldown: DT / 2 })
      assert.isTrue(Cave.isRock(start.cave, bomber.x + BAT_W / 2, bomber.y + BAT_H))
      const { game } = yield* run({ ...start, bats: [bomber, ...parkedBats.slice(0, 2)] }, 1)
      assert.lengthOf(game.bombs, 0)
      assert.isAtMost(game.bats[0]!.cooldown, 0.6)
    }).pipe(seeded))

  it.effect("fall straight on level one and steer towards the gun from level two", () =>
    Effect.gen(function*() {
      const bomb = (x: number) => ({ x, y: 40, vx: 0, vy: 50 })
      const one = yield* quiet({ phase: untouchable })
      const straight = yield* run({ ...one, bombs: [bomb(60), bomb(260)] }, TICK_RATE)
      assert.deepStrictEqual(straight.game.bombs.map((b) => b.x), [60, 260])

      const two = paramsFor(2)
      const start = yield* quiet({ phase: untouchable, level: 2 })
      const first = yield* run({ ...start, bombs: [bomb(60), bomb(260)] }, 1)
      // Left of the gun it is pulled right, right of the gun it is pulled left.
      assert.closeTo(first.game.bombs[0]!.vx, two.homing * DT, 1e-9)
      assert.closeTo(first.game.bombs[1]!.vx, -two.homing * DT, 1e-9)

      const { game } = yield* run(first.game, TICK_RATE)
      // The sideways speed is capped, and the fall is not sped up.
      assert.strictEqual(game.bombs[0]!.vx, two.homingMax)
      assert.strictEqual(game.bombs[1]!.vx, -two.homingMax)
      assert.isAbove(game.bombs[0]!.x, 60)
      assert.isBelow(game.bombs[1]!.x, 260)
      assert.closeTo(game.bombs[0]!.y, 40 + 50 * (TICK_RATE + 1) * DT, 1e-6)
    }).pipe(seeded))

  it.effect("vanish at the floor when they miss", () =>
    Effect.gen(function*() {
      const start = yield* quiet()
      const { game, events } = yield* run({ ...start, bombs: [{ x: 40, y: FLOOR_Y - 8, vx: 0, vy: 52 }] }, 10)
      assert.lengthOf(game.bombs, 0)
      assert.strictEqual(game.phase._tag, "Active")
      assert.strictEqual(game.guns, START_GUNS)
      assert.lengthOf(events, 0)
    }).pipe(seeded))
})

describe("spiders", () => {
  it.effect("let go of the roof above the gun when their wait is over", () =>
    Effect.gen(function*() {
      for (const gunX of [20, 157, 300]) {
        const start = yield* quiet({ gunX, spiderTimer: DT / 2 })
        const { game } = yield* run(start, 1)
        const spider = game.spider
        assert.isNotNull(spider)
        if (spider === null) return
        assert.isAtLeast(spider.x, Math.max(14, gunX - 27))
        assert.isAtMost(spider.x, Math.min(SCREEN_W - 40, gunX + 25))
        assert.strictEqual(
          spider.y,
          Math.max(CAVE_TOP, Cave.ceilingAt(start.cave, spider.x + SPIDER_W / 2) - SPIDER_H)
        )
      }
    }).pipe(seeded))

  it.effect("drop straight down, faster on later levels", () =>
    Effect.gen(function*() {
      for (const level of [1, 4]) {
        const start = yield* quiet({ level, phase: untouchable, spider: { x: 60, y: 40 } })
        const { game } = yield* run(start, TICK_RATE)
        assert.strictEqual(game.spider?.x, 60)
        assert.closeTo(game.spider?.y ?? 0, 40 + paramsFor(level).spiderSpeed, 1e-6)
      }
      assert.isAbove(paramsFor(4).spiderSpeed, paramsFor(1).spiderSpeed)
    }).pipe(seeded))

  it.effect("cost a gun when they land on it", () =>
    Effect.gen(function*() {
      const start = yield* quiet()
      const { game, events } = yield* run(
        { ...start, spider: { x: start.gunX - 1, y: GUN_Y - SPIDER_H - 6 } },
        30,
        idle,
        (game) => game.phase._tag === "Dying"
      )
      assert.strictEqual(game.phase._tag, "Dying")
      assert.isNull(game.spider)
      assert.deepStrictEqual(cues(events), ["GunLost"])
      assert.strictEqual(game.score, 0)
    }).pipe(seeded))

  it.effect("are gone at the floor when they miss, and the next waits its turn", () =>
    Effect.gen(function*() {
      const start = yield* quiet()
      const { game, events } = yield* run({ ...start, spider: { x: 40, y: FLOOR_Y - SPIDER_H - 3 } }, 10)
      assert.isNull(game.spider)
      assert.strictEqual(game.phase._tag, "Active")
      assert.lengthOf(events, 0)
      assert.isAtLeast(game.spiderTimer, paramsFor(1).spiderMin - 10 * DT)
      assert.isAtMost(game.spiderTimer, paramsFor(1).spiderMax)
    }).pipe(seeded))

  it.effect("come one at a time", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ phase: untouchable, spider: { x: 60, y: 40 }, spiderTimer: DT / 2 })
      const { game } = yield* run(start, 30)
      assert.strictEqual(game.spider?.x, 60)
      assert.strictEqual(game.spiderTimer, DT / 2)
    }).pipe(seeded))
})

describe("blobs", () => {
  it.effect("stay away on level one", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ phase: untouchable, blobTimer: DT / 2 })
      const { game } = yield* run(start, 5 * TICK_RATE)
      assert.isNull(game.blob)
    }).pipe(seeded))

  it.effect("drift in from the left under the roof from level two", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ level: 2, phase: untouchable, blobTimer: DT / 2 })
      const { game } = yield* run(start, 1)
      assert.deepStrictEqual(game.blob, { x: -BLOB_W, y: CAVE_TOP + 4, onFloor: false })
    }).pipe(seeded))

  it.effect("arrive within two seconds of a new level", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: untouchable, levelClock: LEVEL_SECONDS - DT / 2, blobTimer: 25 })
      const stepped = yield* run(start, 1)
      assert.strictEqual(stepped.game.level, 2)
      assert.isAtMost(stepped.game.blobTimer, 2)
      const { game } = yield* run(stepped.game, 2 * TICK_RATE + 1, idle, (game) => game.blob !== null)
      assert.isNotNull(game.blob)
    }).pipe(seeded))

  it.effect("drift right and sink a little as they go", () =>
    Effect.gen(function*() {
      const two = paramsFor(2)
      const start = yield* quiet({ level: 2, phase: untouchable, blob: { x: 40, y: 60, onFloor: false } })
      const { game } = yield* run(start, TICK_RATE)
      assert.closeTo(game.blob?.x ?? 0, 40 + two.blobSpeed, 1e-6)
      assert.closeTo(game.blob?.y ?? 0, 60 + two.blobSink, 1e-6)
      assert.isFalse(game.blob?.onFloor)
    }).pipe(seeded))

  it.effect("come round again from the left until they reach the floor", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ level: 2, phase: untouchable, blob: { x: SCREEN_W - 0.2, y: 60, onFloor: false } })
      const { game } = yield* run(start, 1)
      assert.strictEqual(game.blob?.x, -BLOB_W)
      assert.isAbove(game.blob?.y ?? 0, 60)
    }).pipe(seeded))

  it.effect("settle on the floor, slide off to the right and are gone", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ level: 2, blob: { x: 312, y: FLOOR_Y - BLOB_H - 0.01, onFloor: false } })
      const landed = yield* run(start, 1)
      assert.strictEqual(landed.game.blob?.y, FLOOR_Y - BLOB_H)
      assert.isTrue(landed.game.blob?.onFloor)

      const { game, events } = yield* run(landed.game, TICK_RATE, idle, (game) => game.blob === null)
      assert.isNull(game.blob)
      assert.strictEqual(game.phase._tag, "Active")
      assert.strictEqual(game.score, 0)
      assert.lengthOf(events, 0)
      // The next one is 16 to 30 seconds away.
      assert.isAtLeast(game.blobTimer, 16)
      assert.isAtMost(game.blobTimer, 30)
    }).pipe(seeded))

  it.effect("cost a gun when they reach it", () =>
    Effect.gen(function*() {
      const start = yield* quiet({ level: 2 })
      const { game, events } = yield* run(
        { ...start, blob: { x: start.gunX - BLOB_W - 3, y: FLOOR_Y - BLOB_H, onFloor: true } },
        TICK_RATE,
        idle,
        (game) => game.phase._tag === "Dying"
      )
      assert.strictEqual(game.phase._tag, "Dying")
      assert.isNull(game.blob)
      assert.deepStrictEqual(cues(events), ["GunLost"])
    }).pipe(seeded))
})

describe("the rack of guns", () => {
  it.effect("is counted down once per gun lost, whatever hit it", () =>
    Effect.gen(function*() {
      const start = yield* quiet()
      // A bomb and a spider arrive on the same tick: still one gun.
      const { game } = yield* run(
        {
          ...start,
          bombs: [{ x: start.gunX + 2, y: GUN_Y + 3, vx: 0, vy: 50 }],
          spider: { x: start.gunX - 1, y: GUN_Y - 2 }
        },
        3 * TICK_RATE,
        idle,
        (game) => game.guns < START_GUNS
      )
      assert.strictEqual(game.guns, START_GUNS - 1)
      assert.strictEqual(game.phase._tag, "Active")
      assert.isTrue(game.bats.every((bat) => bat.id === HANGING))
    }).pipe(seeded))

  it.effect("starts at four", () =>
    Effect.gen(function*() {
      assert.strictEqual((yield* Game.create(0)).guns, 4)
    }).pipe(seeded))
})
