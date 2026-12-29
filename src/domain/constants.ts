/**
 * Screen geometry and tuning constants.
 *
 * The original runs in CGA 320x200 four-colour graphics. Everything in the
 * domain is expressed in those pixels so the renderer can stay a 1:1 blit.
 */

export const SCREEN_W = 320
export const SCREEN_H = 200

/** First playfield row (below the HUD text line). */
export const CAVE_TOP = 10
/** Row of the floor line. The gun stands on it. */
export const FLOOR_Y = 190

export const TICK_RATE = 60
export const DT = 1 / TICK_RATE

// --- gun -------------------------------------------------------------------
export const GUN_W = 7
export const GUN_H = 9
export const GUN_Y = FLOOR_Y - GUN_H
export const GUN_MIN_X = 8
export const GUN_MAX_X = 304
export const GUN_SPEED = 92
export const SHOT_LEN = 4
export const SHOT_SPEED = 250

// --- enemies ---------------------------------------------------------------
export const BAT_W = 11
export const BAT_H = 5
export const BAT_MIN_X = 8
export const BAT_MAX_X = SCREEN_W - BAT_W - 8
export const BAT_MIN_Y = CAVE_TOP + 2
export const SPIDER_W = 9
export const SPIDER_H = 8
export const BLOB_W = 9
export const BLOB_H = 8
export const BOMB_W = 2
export const BOMB_H = 3

// --- rules (read off the video) --------------------------------------------
/** "GUNS" shown at the start. Losing a gun at GUNS 0 ends the game. */
export const START_GUNS = 4
export const EXTRA_GUN_EVERY = 50_000
/** A bat is worth ten points per screen row: the lower, the better. */
export const BAT_POINTS_PER_ROW = 10
export const SPIDER_POINTS = 3_000
export const BLOB_POINTS = 5_000
/** The cave changes colour and gets busier roughly every 70 seconds. */
export const LEVEL_SECONDS = 70

// --- pacing ----------------------------------------------------------------
export const REVEAL_COLUMNS_PER_TICK = 4
export const DEATH_SECONDS = 1.8
export const RESPAWN_GRACE_SECONDS = 1.5
