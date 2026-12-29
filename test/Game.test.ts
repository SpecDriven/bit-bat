import { assert, describe, it } from "@effect/vitest"
import { Effect, Random } from "effect"
import {
  BAT_MAX_X,
  BAT_MIN_X,
  BAT_MIN_Y,
  CAVE_TOP,
  DEATH_SECONDS,
  DT,
  EXTRA_GUN_EVERY,
  FLOOR_Y,
  GUN_MAX_X,
  GUN_MIN_X,
  GUN_SPEED,
  GUN_Y,
  LEVEL_SECONDS,
  REVEAL_COLUMNS_PER_TICK,
  SCREEN_W,
  SHOT_LEN,
  SHOT_SPEED,
  START_GUNS,
  TICK_RATE
} from "../src/domain/constants.ts"
import * as Game from "../src/domain/Game.ts"
import { paramsFor } from "../src/domain/Level.ts"
import { type Controls, type Game as GameState, idle, Phase } from "../src/domain/Model.ts"
import { cues, fire, HANGING, hangingBat, inPlay, parkedBats, run, untouchable } from "./support.ts"

const seeded = Random.withSeed("test-cave")

describe("starting a game", () => {
  it.effect("draws the cave in, then hands over the gun", () =>
    Effect.gen(function*() {
      const start = yield* Game.create(1234)
      assert.strictEqual(start.phase._tag, "Reveal")
      assert.strictEqual(start.guns, START_GUNS)
      assert.strictEqual(start.high, 1234)

      const ticks = Math.ceil(SCREEN_W / REVEAL_COLUMNS_PER_TICK)
      const { game, events } = yield* run(start, ticks)
      assert.strictEqual(game.phase._tag, "Active")
      assert.deepStrictEqual(cues(events), ["Start"])
    }).pipe(seeded))

  it.effect("sends in three bats on level one", () =>
    Effect.gen(function*() {
      const { game } = yield* run(yield* inPlay({ phase: Phase.Active({ grace: 9999 }) }), 5 * TICK_RATE)
      assert.strictEqual(game.bats.length, 3)
    }).pipe(seeded))
})

describe("shooting", () => {
  it.effect("scores ten points per row for a bat, so low bats are worth more", () =>
    Effect.gen(function*() {
      for (const row of [40, 100, 150]) {
        const start = yield* inPlay()
        const { game, events } = yield* run(
          { ...start, bats: [hangingBat(start.gunX - 2, row)] },
          200,
          fire,
          (game) => game.score > 0
        )
        assert.strictEqual(game.score, row * 10)
        assert.isFalse(game.bats.some((bat) => bat.id === HANGING))
        assert.include(cues(events), "BatHit")
      }
    }).pipe(seeded))

  it.effect("allows one shot in the air at a time", () =>
    Effect.gen(function*() {
      const { events } = yield* run(yield* inPlay({ phase: Phase.Active({ grace: 9999 }) }), 20, fire)
      assert.strictEqual(cues(events).filter((cue) => cue === "Shoot").length, 1)
    }).pipe(seeded))

  it.effect("is stopped by rock, so stalactites shelter the bats", () =>
    Effect.gen(function*() {
      const start = yield* inPlay()
      // Find a stalactite hanging over the floor the gun can reach.
      const column = start.cave.ceiling.findIndex((bottom, x) => x > GUN_MIN_X + 8 && x < 120 && bottom > 70)
      assert.isAbove(column, 0, "the test cave has a long stalactite on the left")
      const tip = start.cave.ceiling[column]!
      const sheltered = hangingBat(column - 5, tip - 30)

      const { game } = yield* run({ ...start, gunX: column - 3, bats: [sheltered] }, 90, fire)
      assert.strictEqual(game.score, 0)
      assert.isTrue(game.bats.some((bat) => bat.id === HANGING))
    }).pipe(seeded))

  it.effect("awards an extra gun every 50,000 points", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ score: EXTRA_GUN_EVERY - 500 })
      const { game, events } = yield* run(
        { ...start, bats: [hangingBat(start.gunX - 2, 100)] },
        200,
        fire,
        (game) => game.score > start.score
      )
      assert.strictEqual(game.score, EXTRA_GUN_EVERY + 500)
      assert.strictEqual(game.guns, START_GUNS + 1)
      assert.strictEqual(game.nextBonus, EXTRA_GUN_EVERY * 2)
      assert.include(cues(events), "ExtraGun")
    }).pipe(seeded))

  it.effect("pays 3,000 for a spider and 5,000 for a blob", () =>
    Effect.gen(function*() {
      const start = yield* inPlay()
      const spider = yield* run({ ...start, spider: { x: start.gunX - 1, y: 60 } }, 200, fire, (game) => game.score > 0)
      assert.strictEqual(spider.game.score, 3000)
      assert.isNull(spider.game.spider)

      const level2 = { ...start, level: 2 }
      const blob = yield* run(
        { ...level2, blob: { x: start.gunX - 20, y: 60, onFloor: false } },
        400,
        fire,
        (game) => game.score > 0
      )
      assert.strictEqual(blob.game.score, 5000)
      assert.isNull(blob.game.blob)
    }).pipe(seeded))
})

describe("losing a gun", () => {
  const bombOnGun = (game: GameState) => [{ x: game.gunX + 2, y: GUN_Y + 3, vx: 0, vy: 50 }]

  it.effect("takes one from the rack and gives a moment's grace", () =>
    Effect.gen(function*() {
      const start = yield* inPlay()
      const struck = yield* run({ ...start, bombs: bombOnGun(start) }, 1)
      assert.strictEqual(struck.game.phase._tag, "Dying")
      assert.deepStrictEqual(cues(struck.events), ["GunLost"])

      const after = yield* run(struck.game, Math.ceil(DEATH_SECONDS * TICK_RATE) + 1)
      assert.strictEqual(after.game.guns, START_GUNS - 1)
      assert.strictEqual(after.game.phase._tag, "Active")
      assert.isAbove(after.game.phase._tag === "Active" ? after.game.phase.grace : 0, 0)
      assert.lengthOf(after.game.bombs, 0)
    }).pipe(seeded))

  it.effect("ends the game when it is lost at GUNS 0, and records a new high score", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ guns: 0, score: 4200, high: 1000 })
      const { game, events } = yield* run({ ...start, bombs: bombOnGun(start) }, Math.ceil(DEATH_SECONDS * TICK_RATE) + 2)
      assert.deepStrictEqual(game.phase, Phase.Over({ newHigh: true }))
      assert.strictEqual(game.high, 4200)
      assert.deepStrictEqual(events.filter((event) => event._tag === "HighScore"), [{ _tag: "HighScore", score: 4200 }])
      assert.include(cues(events), "GameOver")
    }).pipe(seeded))

  it.effect("leaves the high score alone when it was not beaten", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ guns: 0, score: 900, high: 1000 })
      const { game, events } = yield* run({ ...start, bombs: bombOnGun(start) }, Math.ceil(DEATH_SECONDS * TICK_RATE) + 2)
      assert.deepStrictEqual(game.phase, Phase.Over({ newHigh: false }))
      assert.strictEqual(game.high, 1000)
      assert.isFalse(events.some((event) => event._tag === "HighScore"))
    }).pipe(seeded))

  it.effect("counts a score equal to the high score as no new one", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ guns: 0, score: 1000, high: 1000 })
      const { game, events } = yield* run({ ...start, bombs: bombOnGun(start) }, Math.ceil(DEATH_SECONDS * TICK_RATE) + 2)
      assert.deepStrictEqual(game.phase, Phase.Over({ newHigh: false }))
      assert.isFalse(events.some((event) => event._tag === "HighScore"))
    }).pipe(seeded))

  it.effect("is not possible during the grace period", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: Phase.Active({ grace: 1 }) })
      const { game } = yield* run({ ...start, bombs: bombOnGun(start) }, 3)
      assert.strictEqual(game.phase._tag, "Active")
    }).pipe(seeded))
})

describe("levels", () => {
  it.effect("step up every 70 seconds and bring one more bat", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ levelClock: LEVEL_SECONDS - DT / 2, phase: Phase.Active({ grace: 9999 }) })
      const first = yield* run(start, 1)
      assert.strictEqual(first.game.level, 2)
      assert.include(cues(first.events), "LevelUp")

      const later = yield* run(first.game, 6 * TICK_RATE)
      assert.strictEqual(later.game.bats.length + later.game.batSpawns.length, paramsFor(2).batCount)
      assert.strictEqual(paramsFor(2).batCount, paramsFor(1).batCount + 1)
    }).pipe(seeded))

  it("get harder, with more bats and faster bombs that home in", () => {
    for (let level = 1; level < 12; level++) {
      const now = paramsFor(level)
      const next = paramsFor(level + 1)
      assert.isAtLeast(next.batCount, now.batCount)
      assert.isAtLeast(next.bombSpeed, now.bombSpeed)
      assert.isAtLeast(next.homing, now.homing)
      assert.isAtMost(next.fireMax, now.fireMax)
    }
    assert.strictEqual(paramsFor(1).homing, 0)
    assert.isFalse(paramsFor(1).blobEnabled)
    assert.isTrue(paramsFor(2).blobEnabled)
  })
})

describe("the simulation", () => {
  it.effect("keeps the gun on the floor between the walls", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: Phase.Active({ grace: 9999 }) })
      const left = yield* run(start, 10 * TICK_RATE, { left: true, right: false, fire: false })
      assert.strictEqual(left.game.gunX, GUN_MIN_X)
      const right = yield* run(left.game, 10 * TICK_RATE, { left: false, right: true, fire: false })
      assert.strictEqual(right.game.gunX, GUN_MAX_X)
    }).pipe(seeded))

  it.effect("is reproducible from a seed", () => {
    const play = Effect.gen(function*() {
      const start = yield* Game.create(0)
      const bot = (tick: number): Controls => ({ left: tick % 200 < 100, right: tick % 200 >= 100, fire: tick % 3 === 0 })
      return (yield* run(start, 40 * TICK_RATE, bot)).game
    })
    return Effect.gen(function*() {
      const a = yield* play.pipe(Random.withSeed("replay"))
      const b = yield* play.pipe(Random.withSeed("replay"))
      const c = yield* play.pipe(Random.withSeed("another"))
      assert.deepStrictEqual(a, b)
      assert.notDeepEqual(a.cave.ceiling, c.cave.ceiling)
    })
  })

  it.effect("stays within its limits over ten minutes of frantic play", () =>
    Effect.gen(function*() {
      let game = yield* Game.create(0)
      let deaths = 0
      for (let tick = 0; tick < 10 * 60 * TICK_RATE; tick++) {
        const controls: Controls = {
          left: (yield* Random.next) < 0.4,
          right: (yield* Random.next) < 0.4,
          fire: (yield* Random.next) < 0.7
        }
        const next: GameState = (yield* Game.step(game, controls)).game
        if (game.phase._tag === "Active" && next.phase._tag === "Dying") deaths++
        game = next
        // Keep the rack stocked so the run lasts the full ten minutes.
        if (game.guns < 2) game = { ...game, guns: 2 }

        const params = paramsFor(game.level)
        assert.isAtMost(game.bats.length + game.batSpawns.length, params.batCount)
        assert.isAtMost(game.bombs.length, params.maxBombs)
        assert.strictEqual(game.score % 10, 0)
        assert.isTrue(game.gunX >= GUN_MIN_X && game.gunX <= GUN_MAX_X)
        for (const bat of game.bats) {
          assert.isTrue(bat.x >= BAT_MIN_X && bat.x <= BAT_MAX_X, `bat x ${bat.x}`)
          assert.isTrue(bat.y >= BAT_MIN_Y && bat.y <= params.batFloor, `bat y ${bat.y}`)
        }
        for (const bomb of game.bombs) assert.isTrue(bomb.y >= CAVE_TOP && bomb.y < FLOOR_Y)
        if (game.shot !== null) assert.isTrue(game.shot.y >= CAVE_TOP && game.shot.y < FLOOR_Y)
      }
      assert.strictEqual(game.level, 9)
      assert.isAbove(game.score, 0)
      assert.isAbove(deaths, 0, "the cave fights back")
    }).pipe(Random.withSeed("soak")))
})

describe("the gun", () => {
  it.effect("starts in the middle of the floor with nothing in the air", () =>
    Effect.gen(function*() {
      const game = yield* Game.create(0)
      assert.strictEqual(game.gunX, 157)
      assert.isNull(game.shot)
      assert.strictEqual(game.score, 0)
      assert.strictEqual(game.level, 1)
    }).pipe(seeded))

  it.effect("moves at 92 pixels a second", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: untouchable })
      const right = yield* run(start, TICK_RATE, { left: false, right: true, fire: false })
      assert.closeTo(right.game.gunX - start.gunX, GUN_SPEED, 1e-6)
      const left = yield* run(start, TICK_RATE / 2, { left: true, right: false, fire: false })
      assert.closeTo(start.gunX - left.game.gunX, GUN_SPEED / 2, 1e-6)
    }).pipe(seeded))

  it.effect("stands still when left and right are held together", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: untouchable })
      const { game } = yield* run(start, 30, { left: true, right: true, fire: false })
      assert.strictEqual(game.gunX, start.gunX)
    }).pipe(seeded))

  it.effect("fires from the muzzle, straight up at 250 pixels a second", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: untouchable })
      const fired = yield* run(start, 1, fire)
      assert.deepStrictEqual(fired.game.shot, { x: start.gunX + 3, y: GUN_Y - SHOT_LEN })
      assert.deepStrictEqual(cues(fired.events), ["Shoot"])

      const { game } = yield* run(fired.game, 12)
      assert.strictEqual(game.shot?.x, start.gunX + 3)
      assert.closeTo(game.shot?.y ?? 0, GUN_Y - SHOT_LEN - SHOT_SPEED * 12 * DT, 1e-6)
    }).pipe(seeded))

  it.effect("keeps firing while the space bar is held, one shot after another", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: untouchable, bats: parkedBats, batSpawns: [] })
      let inTheAir = 0
      let shots = 0
      let game = start
      for (let tick = 0; tick < 2 * TICK_RATE; tick++) {
        const result = yield* Game.step(game, fire)
        const shot = cues(result.events).includes("Shoot")
        // A new shot leaves only on a tick that began with none in the air.
        if (shot) assert.isNull(game.shot)
        if (shot) shots++
        if (result.game.shot !== null) inTheAir++
        game = result.game
      }
      assert.isAtLeast(shots, 3)
      assert.isAbove(inTheAir, TICK_RATE)
    }).pipe(seeded))

  it.effect("loses a shot that misses at the cave roof", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: untouchable, bats: parkedBats, batSpawns: [] })
      let game = (yield* run(start, 1, fire)).game
      const column = game.shot!.x
      let highest = game.shot!.y
      while (game.shot !== null) {
        highest = game.shot.y
        game = (yield* Game.step(game, idle)).game
      }
      // It was last seen in open air, within one tick's travel of the rock.
      assert.isAtLeast(highest, start.cave.ceiling[column]!)
      assert.isBelow(highest - start.cave.ceiling[column]!, SHOT_SPEED * DT + 1)
      assert.strictEqual(game.score, 0)
    }).pipe(seeded))

  it.effect("cannot move or fire while the cave is being drawn", () =>
    Effect.gen(function*() {
      const start = yield* Game.create(0)
      const { game, events } = yield* run(start, 20, { left: false, right: true, fire: true })
      assert.strictEqual(game.phase._tag, "Reveal")
      assert.strictEqual(game.gunX, start.gunX)
      assert.isNull(game.shot)
      assert.lengthOf(game.bats, 0)
      assert.lengthOf(events, 0)
    }).pipe(seeded))
})

describe("while the gun is gone", () => {
  it.effect("the shot in the air goes with it", () =>
    Effect.gen(function*() {
      const start = yield* inPlay()
      const struck = yield* run({
        ...start,
        shot: { x: start.gunX + 3, y: 100 },
        bombs: [{ x: start.gunX + 2, y: GUN_Y + 3, vx: 0, vy: 50 }]
      }, 1)
      assert.strictEqual(struck.game.phase._tag, "Dying")
      assert.isNull(struck.game.shot)
      assert.isAbove(struck.game.particles.filter((particle) => particle.kind === "gun").length, 0)
    }).pipe(seeded))

  it.effect("the bats fly on but drop nothing, no spider lets go, and the controls do nothing", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ phase: Phase.Dying({ timer: DEATH_SECONDS }), spiderTimer: DT / 2 })
      const flying = hangingBat(150, 100, { vx: 20, tvx: 20, cooldown: 0 })
      const { game, events } = yield* run(
        { ...start, bats: [flying, ...parkedBats.slice(0, 2)], batSpawns: [] },
        TICK_RATE,
        { left: false, right: true, fire: true }
      )
      assert.strictEqual(game.phase._tag, "Dying")
      assert.isAbove(game.bats[0]!.x, flying.x + 10)
      assert.lengthOf(game.bombs, 0)
      assert.isNull(game.spider)
      assert.strictEqual(game.gunX, start.gunX)
      assert.isNull(game.shot)
      assert.lengthOf(events, 0)
    }).pipe(seeded))

  it.effect("bombs already falling stop homing and cannot hit anything", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ level: 3, phase: Phase.Dying({ timer: DEATH_SECONDS }) })
      const falling = { x: start.gunX + 2, y: GUN_Y - 20, vx: 5, vy: 60 }
      const { game, events } = yield* run({ ...start, bombs: [falling] }, 10)
      assert.strictEqual(game.bombs[0]!.vx, 5)
      assert.closeTo(game.bombs[0]!.y, falling.y + 10, 1e-6)
      assert.strictEqual(game.phase._tag, "Dying")
      assert.lengthOf(events, 0)
    }).pipe(seeded))
})

describe("game over", () => {
  const lastGun = (game: GameState): GameState => ({
    ...game,
    level: 2,
    guns: 0,
    score: 4200,
    bats: [hangingBat(40, 60), hangingBat(250, 60)],
    spider: { x: 40, y: 80 },
    blob: { x: 250, y: 90, onFloor: false },
    bombs: [{ x: game.gunX + 2, y: GUN_Y + 3, vx: 0, vy: 50 }, { x: 60, y: 60, vx: 0, vy: 50 }]
  })

  it.effect("empties the cave", () =>
    Effect.gen(function*() {
      const { game } = yield* run(lastGun(yield* inPlay()), Math.ceil(DEATH_SECONDS * TICK_RATE) + 2)
      assert.strictEqual(game.phase._tag, "Over")
      assert.lengthOf(game.bats, 0)
      assert.lengthOf(game.batSpawns, 0)
      assert.lengthOf(game.bombs, 0)
      assert.isNull(game.spider)
      assert.isNull(game.blob)
      assert.isNull(game.shot)
      assert.strictEqual(game.guns, 0)
      assert.strictEqual(game.score, 4200)
    }).pipe(seeded))

  it.effect("leaves nothing to play with, only the debris settling", () =>
    Effect.gen(function*() {
      const over = yield* run(lastGun(yield* inPlay()), Math.ceil(DEATH_SECONDS * TICK_RATE) + 2)
      const debris = { x: 100, y: 100, vx: 10, vy: 0, life: 0.2, kind: "gun" as const }
      const first = yield* run({ ...over.game, particles: [debris] }, 1, { left: true, right: false, fire: true })
      assert.lengthOf(first.game.particles, 1)
      assert.isAbove(first.game.particles[0]!.x, debris.x)

      const { game, events } = yield* run(first.game, 5 * TICK_RATE, { left: true, right: false, fire: true })
      assert.deepStrictEqual(game, { ...over.game, particles: [] })
      assert.lengthOf(events, 0)
    }).pipe(seeded))
})

describe("sound cues", () => {
  it.effect("a spider or a blob that is shot plays the big-hit cue, a bat its own", () =>
    Effect.gen(function*() {
      const start = yield* inPlay({ level: 2, bats: parkedBats, batSpawns: [] })
      const scored = (game: GameState) => game.score > 0
      const spider = yield* run({ ...start, spider: { x: start.gunX - 1, y: 60 } }, 200, fire, scored)
      assert.deepStrictEqual(cues(spider.events), ["Shoot", "BigHit"])
      // The blob drifts right while the shot climbs, so it starts a little to the left.
      const blob = yield* run({ ...start, blob: { x: start.gunX - 14, y: 60, onFloor: false } }, 200, fire, scored)
      assert.deepStrictEqual(cues(blob.events), ["Shoot", "BigHit"])
      const bat = yield* run({ ...start, bats: [hangingBat(start.gunX - 2, 60)] }, 200, fire, scored)
      assert.deepStrictEqual(cues(bat.events), ["Shoot", "BatHit"])
    }).pipe(seeded))
})
