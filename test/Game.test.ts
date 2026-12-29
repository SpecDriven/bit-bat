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
  GUN_Y,
  LEVEL_SECONDS,
  REVEAL_COLUMNS_PER_TICK,
  SCREEN_W,
  START_GUNS,
  TICK_RATE
} from "../src/domain/constants.ts"
import * as Game from "../src/domain/Game.ts"
import { paramsFor } from "../src/domain/Level.ts"
import { type Bat, type Controls, type Game as GameState, type GameEvent, idle, Phase } from "../src/domain/Model.ts"

const seeded = Random.withSeed("test-cave")

/** A game already in play, with the random spawners parked unless a test wants them. */
const inPlay = (overrides: Partial<GameState> = {}) =>
  Game.create(0).pipe(
    Effect.map((game): GameState => ({
      ...game,
      phase: Phase.Active({ grace: 0 }),
      spiderTimer: 9999,
      blobTimer: 9999,
      ...overrides
    }))
  )

/** A bat that hangs motionless. */
const HANGING = 999
const hangingBat = (x: number, y: number): Bat => ({
  id: HANGING,
  x,
  y,
  vx: 0,
  vy: 0,
  tvx: 0,
  tvy: 0,
  retarget: 9999,
  cooldown: 9999,
  flap: 0
})

const run = Effect.fnUntraced(function*(
  start: GameState,
  ticks: number,
  controls: Controls | ((tick: number) => Controls) = idle,
  until: (game: GameState) => boolean = () => false
) {
  let game = start
  const events: Array<GameEvent> = []
  for (let tick = 0; tick < ticks && !until(game); tick++) {
    const result = yield* Game.step(game, typeof controls === "function" ? controls(tick) : controls)
    game = result.game
    events.push(...result.events)
  }
  return { game, events }
})

const cues = (events: ReadonlyArray<GameEvent>) => events.flatMap((event) => event._tag === "Sound" ? [event.cue] : [])

const fire: Controls = { left: false, right: false, fire: true }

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

  it("get harder: more bats, faster bombs that home in", () => {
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
