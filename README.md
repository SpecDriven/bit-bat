# Bit-Bat

A browser remake of **Bit-Bat**, Albert Savoia's 1980s DOS cave shooter, written
in TypeScript on [Effect](https://effect.website) (v4).

You slide a gun along the floor of a bat cave. Bats flutter overhead and drop
bombs; spiders let go of the ceiling above you; from the second level on, blobs
drift across and sink towards the floor. Everything is drawn in four-colour CGA,
320x200, with sprites XORed onto the screen as the original did.

This is an unofficial remake built from watching
[gameplay footage](https://www.youtube.com/watch?v=WxviS9sExFs). No original
code or assets are used; sprites and font were redrawn by hand.

## Run it

```sh
npm install
npm run dev        # play at http://localhost:5173
npm test           # 193 tests
npm run build      # typecheck, then build the site into .cloudflare/output/
npm run deploy     # typecheck, test, build and deploy to Cloudflare
npm run snapshot   # headless PNGs of a scripted game, in snapshots/
npm run spec-screenshots   # the screens the specifications show, in snapshots/specs/
```

## Specifications

What the game does is written down, scenario by scenario, in
[specs-bit-bat](https://github.com/SpecDriven/specs-bit-bat), a
[SpecDriven](https://specdriven.app) repository. Every scenario there links
to the tests in `test/` that automate it, by test title and line, and every
test here is linked from at least one scenario. When a test moves or is
renamed, its links need re-anchoring.

## Deploy

The game is served at <https://bit-bat.specdriven.app> as an assets-only
Cloudflare Worker on a custom domain, the same arrangement as
[lean-mech-watch](https://github.com/SpecDriven/lean-mech-watch).

- `cloudflare.config.ts` names the Worker and its domain.
- `vite.config.ts` loads `@cloudflare/vite-plugin`, so `cf build` (which
  delegates to `vite build`) writes the Build Output that `cf deploy` uploads.
- `public/_headers` sets `nosniff`, a strict referrer policy, and long-lived
  caching for the hashed files under `/assets/`.

Sign in once with `npx cf auth login` (or set `CLOUDFLARE_API_TOKEN`), using an
account that holds the `specdriven.app` zone, then `npm run deploy`.
`npx cf deploy --dry-run` builds and checks without uploading.

## Controls

| Key                               | Action                   |
| --------------------------------- | ------------------------ |
| `Ins` / `Del`, `←` / `→`, `A` / `D` | move left / right        |
| `Space`                           | fire (hold to keep firing) |
| `P`                               | pause                    |
| `X`                               | exit to the title        |
| `Enter`                           | new game after game over |
| `M`                               | mute                     |

On a touch screen, buttons appear under the display.

## Rules

Read off the footage:

- One shot in the air at a time. Rock stops it, so stalactites shelter the bats.
- A bat scores **10 points per screen row** it is on when hit: the lower, the more.
- A spider scores 3,000 and a blob 5,000.
- You start with `GUNS 4`. Losing the gun at `GUNS 0` ends the game.
- An extra gun every 50,000 points.
- Every 70 seconds the level steps up: the palette changes (green, cyan, green,
  cyan, brown, ...), one more bat joins, and bombs fall faster and home in harder.
- The high score is kept in `localStorage`.

## How it is built

```
src/
  domain/      the game itself; no DOM, no clock
    Game.ts      create + step: (Game, Controls) -> Effect<{ game, events }>
    Cave.ts      procedural cave
    Level.ts     difficulty curve and colour schemes
    Model.ts     state types, Phase and GameEvent tagged enums
  app/
    App.ts       screens as a state machine: Title -> Instructions -> Ready -> Playing
    GameLoop.ts  fixed 60 Hz timestep driven by animation frames
  render/      App -> 320x200 buffer of CGA colour indices (pure)
  services/    the outside world, each a Context.Service with a Layer
    AnimationFrames, Display, Input, Sound, HighScores
  main.ts      composes the browser layers and forks the loop
public/_headers        response headers for the deployed site
cloudflare.config.ts   Worker name and custom domain
```

How Effect is used:

- **The simulation is an Effect whose only requirement is randomness.**
  `Game.step` draws from Effect's `Random` service and nothing else, so
  `Random.withSeed("...")` replays a game exactly. The tests and the snapshot
  script rely on this.
- **State is immutable and events are data.** `step` returns the next `Game`
  and a list of `GameEvent`s (`Sound`, `HighScore`). The loop interprets them;
  the domain never touches audio or storage.
- **Every browser API sits behind a service.** `main.ts` provides canvas,
  keyboard, Web Audio, `localStorage` and `requestAnimationFrame` layers;
  `test/App.test.ts` runs the same `GameLoop.run` against scripted ones.
- **Resources are scoped.** Event listeners and the audio context are acquired
  in their layers and released when the scope closes.
- **Failure is typed where it can happen.** A missing canvas is a
  `DisplayError`, handled in `main.ts`; storage errors fall back to memory.

## Fidelity notes

Matched to the video: screen layout and text, the colour schemes and their
order, XOR drawing, starting guns, the 50,000-point bonus, bat scoring by row,
the 70-second level cadence, enemy types and the title / instructions / colour
prompt / game-over flow.

Estimated, because footage only shows so much: exact speeds, bat flight paths,
bomb homing strength, spider and blob spawn timing, and what happens past the
fifth level. Those live in `src/domain/Level.ts` and
`src/domain/constants.ts` and are easy to retune.

Added for modern machines: arrow and `A` / `D` keys, touch buttons, mute, a
brief blink of invulnerability after losing a gun, and sound (the video is
silent on what the PC speaker did).
