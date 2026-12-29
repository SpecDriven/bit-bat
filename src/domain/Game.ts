/**
 * The simulation: one fixed tick of Bit-Bat.
 *
 * `step` is a function from (Game, Controls) to the next Game plus the events
 * the outside world should act on. Its only effect is drawing random numbers
 * from Effect's `Random` service, so a seeded run is fully reproducible.
 */
import { Effect, Random } from "effect"
import * as Cave from "./Cave.ts"
import {
  BAT_H,
  BAT_MAX_X,
  BAT_MIN_X,
  BAT_MIN_Y,
  BAT_POINTS_PER_ROW,
  BAT_W,
  BLOB_H,
  BLOB_POINTS,
  BLOB_W,
  BOMB_H,
  BOMB_W,
  CAVE_TOP,
  DEATH_SECONDS,
  DT,
  EXTRA_GUN_EVERY,
  FLOOR_Y,
  GUN_H,
  GUN_MAX_X,
  GUN_MIN_X,
  GUN_SPEED,
  GUN_W,
  GUN_Y,
  LEVEL_SECONDS,
  RESPAWN_GRACE_SECONDS,
  REVEAL_COLUMNS_PER_TICK,
  SCREEN_W,
  SHOT_LEN,
  SHOT_SPEED,
  SPIDER_H,
  SPIDER_POINTS,
  SPIDER_W,
  START_GUNS
} from "./constants.ts"
import { type LevelParams, paramsFor } from "./Level.ts"
import {
  type Bat,
  type Blob,
  type Bomb,
  type Controls,
  type Game,
  GameEvent,
  type Particle,
  type ParticleKind,
  Phase,
  type Shot,
  type SoundCue,
  type Spider
} from "./Model.ts"

export interface StepResult {
  readonly game: Game
  readonly events: ReadonlyArray<GameEvent>
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

const overlaps = (
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by

const sound = (cue: SoundCue) => GameEvent.Sound({ cue })

/** A fresh game: new cave, full rack of guns, three bats on their way in. */
export const create = Effect.fnUntraced(function*(high: number): Effect.fn.Return<Game> {
  const cave = yield* Cave.generate
  const params = paramsFor(1)
  return {
    cave,
    phase: Phase.Reveal({ columns: 0 }),
    level: 1,
    levelClock: 0,
    score: 0,
    high,
    guns: START_GUNS,
    nextBonus: EXTRA_GUN_EVERY,
    gunX: Math.round((SCREEN_W - GUN_W) / 2),
    shot: null,
    bats: [],
    batSpawns: Array.from({ length: params.batCount }, (_, i) => 0.3 + i * 0.7),
    nextBatId: 1,
    bombs: [],
    spider: null,
    spiderTimer: yield* Random.nextBetween(params.spiderMin, params.spiderMax),
    blob: null,
    blobTimer: 2,
    particles: []
  }
})

const spawnBat = Effect.fnUntraced(function*(id: number, params: LevelParams): Effect.fn.Return<Bat> {
  const dir = (yield* Random.nextBoolean) ? 1 : -1
  return {
    id,
    x: yield* Random.nextBetween(24, SCREEN_W - 40),
    y: BAT_MIN_Y,
    vx: dir * 12,
    vy: 20,
    tvx: dir * 26 * params.batSpeed,
    tvy: 24 * params.batSpeed,
    retarget: yield* Random.nextBetween(0.8, 1.6),
    cooldown: 1 + (yield* Random.nextBetween(params.fireMin, params.fireMax)),
    flap: yield* Random.next
  }
})

/** Bats flutter: they steer towards a heading and re-roll it every so often. */
const flutter = Effect.fnUntraced(function*(bat: Bat, params: LevelParams): Effect.fn.Return<Bat> {
  let { tvx, tvy } = bat
  let retarget = bat.retarget - DT
  if (retarget <= 0) {
    const dir = (yield* Random.next) < 0.5 ? -1 : 1
    tvx = dir * (yield* Random.nextBetween(14, 42)) * params.batSpeed
    tvy = (yield* Random.nextBetween(-26, 26)) * params.batSpeed
    retarget = yield* Random.nextBetween(0.5, 2)
  }
  // Keep them off the roof and above their dive limit.
  if (bat.y < BAT_MIN_Y + 10) tvy = Math.abs(tvy)
  if (bat.y > params.batFloor - 10) tvy = -Math.abs(tvy)

  const blend = Math.min(1, 3.5 * DT)
  let vx = bat.vx + (tvx - bat.vx) * blend
  let vy = bat.vy + (tvy - bat.vy) * blend
  let x = bat.x + vx * DT
  let y = bat.y + vy * DT
  if (x < BAT_MIN_X) {
    x = BAT_MIN_X
    vx = Math.abs(vx)
    tvx = Math.abs(tvx)
  } else if (x > BAT_MAX_X) {
    x = BAT_MAX_X
    vx = -Math.abs(vx)
    tvx = -Math.abs(tvx)
  }
  if (y < BAT_MIN_Y) {
    y = BAT_MIN_Y
    vy = Math.abs(vy)
  } else if (y > params.batFloor) {
    y = params.batFloor
    vy = -Math.abs(vy)
  }
  return { ...bat, x, y, vx, vy, tvx, tvy, retarget, cooldown: bat.cooldown - DT, flap: bat.flap + DT }
})

const burst = Effect.fnUntraced(function*(
  into: Array<Particle>,
  kind: ParticleKind,
  x: number,
  y: number,
  count: number,
  speed: number
): Effect.fn.Return<void> {
  for (let i = 0; i < count; i++) {
    const angle = (yield* Random.next) * Math.PI * 2
    const v = speed * (0.35 + (yield* Random.next) * 0.65)
    into.push({
      x,
      y,
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v - speed * 0.4,
      life: 0.35 + (yield* Random.next) * 0.55,
      kind
    })
  }
})

const drift = (particles: ReadonlyArray<Particle>, into: Array<Particle>) => {
  for (const p of particles) {
    const life = p.life - DT
    const y = p.y + p.vy * DT
    if (life <= 0 || y >= FLOOR_Y) continue
    into.push({ ...p, x: p.x + p.vx * DT, y, vy: p.vy + 90 * DT, life })
  }
}

export const step = Effect.fnUntraced(function*(g: Game, controls: Controls): Effect.fn.Return<StepResult> {
  if (g.phase._tag === "Reveal") {
    const columns = g.phase.columns + REVEAL_COLUMNS_PER_TICK
    return columns >= SCREEN_W
      ? { game: { ...g, phase: Phase.Active({ grace: 0 }) }, events: [sound("Start")] }
      : { game: { ...g, phase: Phase.Reveal({ columns }) }, events: [] }
  }
  if (g.phase._tag === "Over") {
    const particles: Array<Particle> = []
    drift(g.particles, particles)
    return { game: { ...g, particles }, events: [] }
  }

  const events: Array<GameEvent> = []
  const alive = g.phase._tag === "Active"
  const vulnerable = g.phase._tag === "Active" && g.phase.grace <= 0

  // --- level clock ---------------------------------------------------------
  let level = g.level
  let levelClock = g.levelClock + DT
  let blobTimer = g.blobTimer
  if (levelClock >= LEVEL_SECONDS) {
    level += 1
    levelClock = 0
    blobTimer = Math.min(blobTimer, 2)
    events.push(sound("LevelUp"))
  }
  const params = paramsFor(level)

  // --- score ---------------------------------------------------------------
  let score = g.score
  let guns = g.guns
  let nextBonus = g.nextBonus
  const award = (points: number) => {
    score += points
    while (score >= nextBonus) {
      guns += 1
      nextBonus += EXTRA_GUN_EVERY
      events.push(sound("ExtraGun"))
    }
  }

  const particles: Array<Particle> = []
  drift(g.particles, particles)

  // --- gun and shot --------------------------------------------------------
  let gunX = g.gunX
  let shot: Shot | null = g.shot
  if (alive) {
    const dir = (controls.right ? 1 : 0) - (controls.left ? 1 : 0)
    gunX = clamp(gunX + dir * GUN_SPEED * DT, GUN_MIN_X, GUN_MAX_X)
    if (controls.fire && shot === null) {
      shot = { x: Math.round(gunX) + (GUN_W >> 1), y: GUN_Y - SHOT_LEN }
      events.push(sound("Shoot"))
    }
  }
  const shotTravel = SHOT_SPEED * DT
  if (shot !== null && shot === g.shot) {
    // (A shot fired this tick starts moving on the next one.)
    const y = shot.y - shotTravel
    // Rock stops a shot, so stalactites give the bats cover.
    shot = y < CAVE_TOP || Cave.isRock(g.cave, shot.x, y) ? null : { x: shot.x, y }
  }
  const shotHits = (x: number, y: number, w: number, h: number) =>
    shot !== null && overlaps(shot.x, shot.y, 1, SHOT_LEN + shotTravel, x, y, w, h)

  const gunHit = (x: number, y: number, w: number, h: number) =>
    vulnerable && overlaps(x, y, w, h, gunX, GUN_Y + 2, GUN_W, GUN_H - 2)
  let hit = false

  // --- bats ----------------------------------------------------------------
  const bats: Array<Bat> = []
  const batSpawns: Array<number> = []
  const bombs: Array<Bomb> = []
  let nextBatId = g.nextBatId

  for (const timer of g.batSpawns) {
    if (timer - DT > 0) batSpawns.push(timer - DT)
    else bats.push(yield* spawnBat(nextBatId++, params))
  }

  let bombBudget = params.maxBombs - g.bombs.length
  for (const before of g.bats) {
    let bat = yield* flutter(before, params)
    if (shotHits(bat.x, bat.y, BAT_W, BAT_H)) {
      shot = null
      award(BAT_POINTS_PER_ROW * Math.round(bat.y))
      yield* burst(particles, "bat", bat.x + BAT_W / 2, bat.y + BAT_H / 2, 9, 46)
      batSpawns.push(yield* Random.nextBetween(1, 2.6))
      events.push(sound("BatHit"))
      continue
    }
    if (bat.cooldown <= 0) {
      if (alive && bombBudget > 0 && !Cave.isRock(g.cave, bat.x + BAT_W / 2, bat.y + BAT_H)) {
        bombs.push({ x: bat.x + BAT_W / 2 - 1, y: bat.y + BAT_H, vx: 0, vy: params.bombSpeed })
        bombBudget -= 1
        bat = { ...bat, cooldown: yield* Random.nextBetween(params.fireMin, params.fireMax) }
      } else {
        bat = { ...bat, cooldown: yield* Random.nextBetween(0.2, 0.6) }
      }
    }
    bats.push(bat)
  }
  // A new level brings reinforcements.
  for (let missing = params.batCount - bats.length - batSpawns.length; missing > 0; missing--) {
    batSpawns.push(0.5 + missing * 0.8)
  }

  // --- bombs ---------------------------------------------------------------
  const gunCentre = gunX + GUN_W / 2
  for (const bomb of g.bombs) {
    const steer = Math.sign(gunCentre - (bomb.x + 1)) * params.homing * DT
    const vx = alive ? clamp(bomb.vx + steer, -params.homingMax, params.homingMax) : bomb.vx
    const x = bomb.x + vx * DT
    const y = bomb.y + bomb.vy * DT
    if (y + BOMB_H >= FLOOR_Y) continue
    if (gunHit(x, y, BOMB_W, BOMB_H)) {
      hit = true
      continue
    }
    bombs.push({ x, y, vx, vy: bomb.vy })
  }

  // --- spider --------------------------------------------------------------
  let spider: Spider | null = null
  let spiderTimer = g.spiderTimer
  if (g.spider !== null) {
    const y = g.spider.y + params.spiderSpeed * DT
    if (shotHits(g.spider.x, y, SPIDER_W, SPIDER_H)) {
      shot = null
      award(SPIDER_POINTS)
      yield* burst(particles, "spider", g.spider.x + SPIDER_W / 2, y + SPIDER_H / 2, 12, 55)
      events.push(sound("BigHit"))
    } else if (gunHit(g.spider.x, y, SPIDER_W, SPIDER_H)) {
      hit = true
    } else if (y + SPIDER_H < FLOOR_Y) {
      spider = { x: g.spider.x, y }
    }
    if (spider === null) spiderTimer = yield* Random.nextBetween(params.spiderMin, params.spiderMax)
  } else if (alive) {
    spiderTimer -= DT
    if (spiderTimer <= 0) {
      // It lets go of the ceiling somewhere above the gun.
      const x = clamp(gunX - 1 + (yield* Random.nextBetween(-26, 26)), 14, SCREEN_W - 40)
      spider = { x, y: Math.max(CAVE_TOP, Cave.ceilingAt(g.cave, x + SPIDER_W / 2) - SPIDER_H) }
    }
  }

  // --- blob ----------------------------------------------------------------
  let blob: Blob | null = null
  if (g.blob !== null) {
    let x = g.blob.x + params.blobSpeed * DT
    let y = g.blob.y
    let onFloor = g.blob.onFloor
    let gone = false
    if (!onFloor) {
      y += params.blobSink * DT
      if (y >= FLOOR_Y - BLOB_H) {
        y = FLOOR_Y - BLOB_H
        onFloor = true
      }
    }
    if (x >= SCREEN_W) {
      // Off the right edge: come round again, unless it has reached the floor.
      if (onFloor) gone = true
      else x = -BLOB_W
    }
    if (shotHits(x, y, BLOB_W, BLOB_H)) {
      shot = null
      gone = true
      award(BLOB_POINTS)
      yield* burst(particles, "blob", x + BLOB_W / 2, y + BLOB_H / 2, 14, 55)
      events.push(sound("BigHit"))
    } else if (gunHit(x, y, BLOB_W, BLOB_H)) {
      hit = true
      gone = true
    }
    if (gone) blobTimer = yield* Random.nextBetween(16, 30)
    else blob = { x, y, onFloor }
  } else if (params.blobEnabled && alive) {
    blobTimer -= DT
    if (blobTimer <= 0) blob = { x: -BLOB_W, y: CAVE_TOP + 4, onFloor: false }
  }

  // --- the gun's fate ------------------------------------------------------
  let phase: Phase
  let high = g.high
  if (g.phase._tag === "Active") {
    if (hit) {
      phase = Phase.Dying({ timer: DEATH_SECONDS })
      shot = null
      yield* burst(particles, "gun", gunX + GUN_W / 2, GUN_Y + GUN_H / 2, 22, 70)
      events.push(sound("GunLost"))
    } else {
      phase = Phase.Active({ grace: Math.max(0, g.phase.grace - DT) })
    }
  } else {
    const timer = g.phase.timer - DT
    if (timer > 0) {
      phase = Phase.Dying({ timer })
    } else if (guns === 0) {
      const newHigh = score > high
      if (newHigh) {
        high = score
        events.push(GameEvent.HighScore({ score }))
      }
      events.push(sound("GameOver"))
      return {
        game: {
          ...g,
          phase: Phase.Over({ newHigh }),
          level,
          levelClock,
          score,
          high,
          guns,
          nextBonus,
          shot: null,
          bats: [],
          batSpawns: [],
          bombs: [],
          spider: null,
          blob: null,
          particles
        },
        events
      }
    } else {
      guns -= 1
      phase = Phase.Active({ grace: RESPAWN_GRACE_SECONDS })
      bombs.length = 0
    }
  }

  return {
    game: {
      cave: g.cave,
      phase,
      level,
      levelClock,
      score,
      high,
      guns,
      nextBonus,
      gunX,
      shot,
      bats,
      batSpawns,
      nextBatId,
      bombs,
      spider,
      spiderTimer,
      blob,
      blobTimer,
      particles
    },
    events
  }
})
