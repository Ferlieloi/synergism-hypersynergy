# Test harnesses

Scripts that run the mod outside a player's browser: the real game headless in Chrome, or the mod's formulas in node.
They are for checking a change before an in-game test, reproducing a player's report on their save, and timing things.
They never replace the in-game test.

Everything they write goes to `local/harness-out/` (git-ignored).

## Setup

- Node 22 or later (the scripts use Node's built-in `WebSocket` and `fetch`), `npm install` at the repo root.
- Google Chrome. Set `CHROME_PATH` if it isn't at the usual place.
- `node scripts/tools/update-game.cjs`: clones the official game source into `local/game/SynergismOfficial-master`
  (on the first run, pulls on later runs) and downloads the live bundle to `local/game/out.js`. The harnesses serve
  the game from there. Run it again after a game update.
- `npm run build` (or the dev server running): the harnesses inject `build/hypersynergism.js`. With the dev server in
  watch mode, a source edit rebuilds it under a run that is going on.
- A save: an HS backup (`.json`, from the mod panel) is best: it holds the mod's settings and strategies, and since
  59f71ca3 the heater data with the PseudoCoin levels and quark bonus. A game export (`.txt`) works where noted.
- Optional, `local/account/`: your own answers to synergism.cc's 3 account requests, as `stripe-upgrades.json`
  (`/stripe/upgrades`), `quark-bonus.json` (`/api/v1/quark-bonus`) and `users-me.json` (`/api/v1/users/me`), copied
  from the browser's network tab while logged in. With them the game has your PseudoCoin levels and quark bonus;
  without them, ambrosia speeds come out several times lower. They are personal data: they stay in `local/`.
  **On another player's backup**, your answers give the game your levels (and your ambrosia loadout slot count, which
  a strategy's slot setting may exceed): build theirs with `account-from-backup.cjs` and run with `HS_ACCOUNT_DIR`.

## No traffic to synergism.cc

Every Chrome these scripts start has `synergism.cc`, `*.synergism.cc` and `api.github.com` mapped to nothing
(`lib/chrome.cjs`): the game's dev asked for less traffic, and GitHub's API allows 60 requests per hour per IP, shared
with your own browser. The game-server harnesses also stop every synergism.cc request inside Chrome and answer only the
3 account requests from `local/account/`. Keep it that way in any new script.

## The scripts

| Script | What it does |
|---|---|
| `game-smoke.cjs [save]` | Real game, patched, + save + mod. Reports patches that failed, page exceptions, requests that tried to leave localhost, a screenshot. `PATCH=0` unpatched (a bookmarklet player), `MOD=0` game only. **Copy it into `local/` to start a one-off test.** |
| `autosing-run.cjs <backup> [sings] [minutes]` | Autosing on a backup: restores its mod data, imports the save, starts autosing, samples every second. Output in `local/harness-out/autosing/<TAG>/`: `console.log`, `samples.jsonl`, `modal.txt` (the run panel's figures), `timings.json` (the recorder's: the run turns on "Record step timings" unless `STEP_TIMINGS=0`), `end.png`. Env in the file's header (`TAG`, `DEBUG=0`, `SETTINGS`, `STRATEGIES`, `HEAT=1`…). |
| `autosing-sweep.cjs <backup> <target>...` | One `autosing-run` per singularity target (heat at the target, then 10 timed singularities); prints each target's figures. |
| `account-from-backup.cjs <backup> [name]` | The 3 account answers from a backup's heater data (PseudoCoin levels, quark bonus), in `local/harness-out/account/<name>`. Prints the `HS_ACCOUNT_DIR=` to put before a run. |
| `autosing-watch.cjs <tag>` | Prints a running autosing run's key lines; exits when it ends. Use it rather than `tail -f`, which locks the log on Windows. |
| `loader-https.cjs` | The browser loader on the real game page (pseudo-corp.github.io), run at document-start as Tampermonkey does. `PATCHER=local` (the repo's `patcher.js`) or `live` (jsDelivr). |
| `node-run.mjs <entry.ts> [args]` | Bundles a TypeScript entry that imports the mod's code (`@repo/...` = `src/mod`) for node, with browser-only modules stubbed, and runs it. The entry names its stubs in a comment: `// harness-stubs: gds`, `heater` or a regex. |
| `node/gds-on-save.ts <save> [overrides]` | `HSGameDataAPI` on a save: ambrosia per hour, luck. Copy it to check another figure. |
| `node/heater-bench.ts <backup> <branch[+branch]>` | One heat in node on a backup's heater data, with per-stage times and peak memory. `SWAP=hs-heater-optimizer-engine.ts=<copy>` compares a modified engine on the same input. |
| `hepteract-distributor.cjs <save>` | Presses the real Hepteract Distributor on the real game, on states set through the dev tools: an expansion paid back to the unit, a partial step ending the plan, a normal run. Prints each check, exits 1 if one fails. The save needs Chronos, Hyperrealism, Challenge and Abyss unlocked, outside Exalts 3 and 7. |
| `c15-push.cjs <save> <seconds> [candidates.json]` | Replays a timed C15 push and compares the hold baseline with forge purchases. See [Comparing C15 pushes](#comparing-c15-pushes). |
| `gds-player-keys.cjs` | After a game update: vanilla `Player` keys against the mod's `GameDataFields`. |
| `gds-vs-game.cjs <save> [--write]` | The real game's Stats for nerds at full precision on about 50 states of a save, for `scripts/tests/test-gds-formulas.cjs`. Rewrites the served bundle to report raw values, here only. 3 minutes. How to use it: `docs/game/updating.md`. |

Typical times: a game load with a save and the mod, 25 s; one autosing singularity on a S260 save, about 7 s; a full
heat on a S260 save in node, about 100 s.

## Comparing C15 pushes

Run `node scripts/tools/update-game.cjs --replay-assets` once to cache the deployed game bundle, its HTML, CSS and English translation. After a game update, run the command again. The replay itself runs offline in an isolated Chrome profile and accepts a game export or HS backup. For account bonuses, use the matching `HS_ACCOUNT_DIR` described under Setup.

```sh
node scripts/harness/c15-push.cjs save.txt 30
node scripts/harness/c15-push.cjs save.txt 30 plans.json
node scripts/harness/c15-push.cjs save.txt 30 plans.json --strategy=saved-auto
node scripts/harness/c15-push.cjs save.txt 30 plans.json --no-final-sac
node scripts/harness/c15-push.cjs save.txt 30 plans.json --score-sac-ms=10000
node scripts/harness/c15-push.cjs save.txt 120 plans.json --tick-ms=25 --stop-at-plateau
node scripts/harness/c15-push.cjs save.txt 30 plans.json --tick-ms=25
```

Each entry in `plans.json` assigns raw hepteracts to native forge Auto Craft at the start of the comparison. Its name identifies it in the JSON output. The baseline holds the same stock. Each branch starts from a fresh copy of the same save, with the same randomness seed and real-time budget. Use a save from before C15 to compare buying and entering. A save already in C15 resumes its current visit, so a changed forge is a what-if for that state. Time spent arranging or funding the purchases is outside the push window. For example, this file compares two ways to spend a trillion raw hepteracts.

```json
[
  {"name":"Accelerator","spend":{"accelerator":1e12}},
  {"name":"Accelerator plus Challenge","spend":{"accelerator":5e11,"challenge":5e11}}
]
```

The forge keys are `chronos`, `hyperrealism`, `challenge`, `abyss`, `accelerator`, `acceleratorBoost` and `multiplier`. Check `spent`, `remaining` and the resulting forge balances because native crafting rounds down and can expand a forge. The tool warns about positive budgets that spent nothing and lists those forges in `zeroSpendForges`. The optional `balances` field sets hypothetical unit balances for sensitivity checks. Use `spend` for a purchase comparison.

The default `staged` strategy starts with C10 through C6, then C1 through C5, because reincarnation challenges can reset the lower tier. It gives this pass up to 30% of the visit. If challenges still have room for completions, it schedules up to two warm-up sacrifices in the first half, executing a due sacrifice on the next eligible game update. When a sacrifice yields resources or raises Immortal ELO, the strategy revisits unfinished challenges up to 65% of the visit.

The remaining time is for coin production. Before Antiquities (AOAG), the default attempts one late score sacrifice. It aims to leave 10% of the scoring phase for recovery, bounded to 1–10 seconds. It waits at least one second and skips attempts within 250 ms of the end. Score sacrifices stop as soon as the rune has a positive level, including purchases during the push. These timings are heuristics. Use `--score-sac-ms=10000` to compare the previous repeating ten-second schedule. The Node API accepts `policyOptions` with `lowerChallengeMilliseconds`, `warmupSacrificeMilliseconds` and `scoreSacrificeMilliseconds` to try other timings.

Use `--no-final-sac` to measure the contribution of those later sacrifices with the same preparation. Use `--strategy=saved-auto` to compare against the save's own challenge and sacrifice settings. The simulator pauses auto-ascension and automatic forge/orb spending. The `push` result lists each challenge attempt, starting and ending completions, the time of each successful sacrifice and score checkpoints.

With fixed timing, `--stop-at-plateau` treats the duration as a maximum. After active play ends, three checkpoints must have capped lower challenges, the same positive AOAG level and visit scores within one part per billion of the latest score. The simulation exits at the end of that batch. Read `push.plateauAt` in milliseconds and `end.elapsedSeconds` for the actual visit duration. Later upgrades or changes in automation can still raise a score. Repeat without early stopping to check.

Read `end.score` for the score produced in this visit and `exit.recordedScore` for the record the game credits. A better push can still fall below the save's previous record. Use `exit.hepteractRewardMultiplier` for the direct C15 hepteract reward after leaving the challenge.

The wallet after crafting is `remaining`. Entering C15 can pay out the previous ascension using the newly purchased forges. The game reports this amount as `entryHepteractsEarned` (zero when resuming C15). It is already included in `start.stock`. Similarly, `exit.hepteractsEarned` is the payout included in `exit.stock`. A large wallet may round away a small payout. Estimating total future hepteracts also requires the subsequent farming duration and ascension income.

The default clock simulates a game tick every 5 ms. A loaded browser can take larger ticks and complete fewer challenges during a short push. The score and even the order of two purchases can change. To use the same observed timing for each candidate, capture a visit from the save, then replay its trace. Compare the capture with the replay baseline using the same strategy. Their lower challenge attempts, sacrifices, ending score and exit reward should agree.

```sh
node scripts/harness/c15-capture.cjs save.txt 30 --strategy=staged > timing.json
node scripts/harness/c15-push.cjs save.txt 30 plans.json --trace=timing.json
node scripts/harness/c15-push.cjs save.txt 30 plans.json --trace=timing.json --no-final-sac
```

Use the full capture file to check that the game build matches. A raw event array has no build information. Game 4.4.2 records both Quark ledger updates as a single `quarks` event each second and checks for a new day at local midnight. Game 4.4.1 polls for a new day every 30 seconds.

### Comparing future hepteracts

```sh
node scripts/harness/c15-push.cjs save.txt 30 plans.json --tick-ms=25 --farm-seconds=30 --horizon-seconds=3600
```

Start outside ascension challenges with a working automatic lower-challenge sweep. Use actual spending and a fixed tick duration dividing both the push and farm sample. Allow at least the push plus one sample in the horizon. Each plan, including holding, gets a second run with the same purchases followed by a normal ascension that skips C15. The simulator restores the saved challenge sweep, retry and ant sacrifice toggles for farming. It measures one ordinary ascension per branch with automatic ascensions and forge/orb purchases disabled. A missing C10 completion or zero farm payout leaves the comparison unranked.

`income.rankedPlans` compares gross entry and exit payouts minus actual spend plus measured hepteracts per second for the remaining horizon. `push` distinguishes entering C15 from farming immediately. `netGain` is relative to farming immediately with no purchase. `breakEvenSeconds` is the earliest projected time a completed plan catches that baseline, or null if it never does. When the comparison is complete, a null `bestPlan` means immediate farming without a purchase wins or ties. The rate assumes the measured run repeats unchanged, including fractional cycles. Check other farm lengths and tick durations before relying on close rankings. The projection omits later purchases, progression, wallet saturation and changes in loadouts.

## Concurrent runs and stalled browsers

- In parallel (including from another coding chat), use different `PORT`, `HTTP_PORT` and `TAG` values where the script supports them. Fixed-profile scripts must run sequentially, or use separate worktrees. A worktree isolates output and profiles, not TCP ports or CPU/RAM. The C15 simulator already uses ephemeral ports and per-run profiles. Never run two fresh launches against the same profile.
- If a run stalls, check the `[harness]` lines on stderr: browser PID, DevTools port, navigation, game readiness, file import and mod injection. DevTools errors name the failed command and its request ID without printing request data. Only stop a process you own, by PID.
- Page discovery and WebSocket startup share a 30-second budget (`HS_CDP_STARTUP_MS`). DevTools requests have a 60-second default limit (`HS_CDP_REQUEST_MS`); increase it deliberately for slow runs. `waitFor` and `waitGameReady` also enforce their own deadlines. A disconnect rejects pending commands immediately, and a protocol error is reported rather than treated as success.
- Concurrent browser runs may still slow each other down, especially benchmarks. Run them sequentially for comparable timing. The debug-port preflight detects an occupied port, but is not a reservation: do not launch two runs with the same port at the same time.

## Pitfalls

- **A leftover Chrome on a debug port** gets driven instead of the new one: the scripts refuse to start then. Stop it
  by its PID (never by a name pattern: the developer's own Chrome has the same name). The scripts kill their whole
  Chrome tree at the end; a script killed from outside (a timeout) can leave one behind.
- **For a one-off run use `launchChrome({ port })` and call `chrome.kill()` in `finally`.** The isolated Chrome
  profile goes under `local/harness-out/temporary-profiles/`. The next temporary run at least 24 hours after Chrome
  closes removes it. For an interrupted run the timer starts at launch. Active test and browser processes protect
  their profiles. No scheduled task or background service runs between tests.
  Keep logs, screenshots and save exports outside the profile.
- **To inspect a run later**, set `HS_KEEP_PROFILE=1` for that run or put a `.keep` file in `chrome.profile`
  before it expires. The harness prints the retained path when the variable is set. Remove `.keep` to allow expiry.
- **A wait loop must throw when it gives up.** One that goes on silently lets a test "pass" on a game that never loaded.
  `waitGameReady` throws.
- **With synergism.cc blocked, the game asks a PseudoCoin Confirm at load** and keeps the loading screen until it is
  answered. `waitGameReady` answers it.
- **`importSave` skips the game's offline progress** (`offlinetick` set to now in the save; 1 s to import, against over
  3 minutes on a save a week old). `{ offline: true }`, or `OFFLINE=1` in `game-smoke` and `autosing-run`, keeps it, for
  a test of offline progress itself. Runs since this change start without offline gains: compare them with older
  autosing figures with care.
- **For a reusable profile**, pass an explicit `profile` path. Its contents survive closing Chrome and the age check.
  Two Chromes cannot share it at once. The game runs offline progress on the last save before importing another,
  so a stuck save can block the next run. Pass `fresh: true` only to empty that explicit profile before launch.
- **To test a state, change the live player on one save** (`game.PLAYER`) rather than loading another save; another save
  only to reproduce a player's report, or for values the game recomputes at load (below).
- **`injectMod` loads the mod after the game, as the userscript.** Steam starts it before the save loads: to
  reproduce that, load a save once (it stays in the profile), then `Page.addScriptToEvaluateOnNewDocument` with a
  `DOMContentLoaded` listener that adds the `/mod.js` script tag, and navigate again. Compare both starts through
  `cdp.logs` (`Runtime.enable` first; the Log tab draws its lines only while it's shown).
- **`injectMod` sets `HS_LOADER_INITIALIZED`**: the mod takes itself for a userscript, even on `PATCH=0`. For a
  bookmarklet player, add the `/mod.js` script tag without that flag (it changes `HSPlatform` and subtab memory).
- **The "Hypersynergism loaded" notification covers the top of the header** for a few seconds: wait before clicking there.
- **Headless Chrome formats numbers in the system's locale** (`6,336e93` in French). Parse displayed numbers with that
  in mind, or read the player object (`game.PLAYER`) instead.
- **The game resets some values at load**: C1–C10 completions are set to their caps, Exalt completions are recomputed
  from `highestSingularityCompleted`. A test save that changes them must change what the game recomputes them from.
- **Console lines from before the last navigation** are replayed by `Runtime.enable`; `cdp.logs` keeps only those after
  `cdp.navigate()`.
- **Debug lines reach the console only once "Show debug logs" is applied**, during the settings sync at startup, in
  `hs-settings.json`'s order: a debug line logged earlier (the minibars' first "Minibar sizes") is missing from
  `cdp.logs`, though the Log tab has it. Don't count such a line from the console.
- **The harness's Chrome never throttles timers** (`lib/chrome.cjs`), so a run can't show what a hidden tab does. To time one: a headed Chrome without those flags, no focus emulation, the game tab behind a second tab opened with `/json/new`. `/json/activate` and `Page.bringToFront` raise the window and take the keyboard from whoever is typing.
- **The heater's Import All uses the clipboard**: `autosing-run.cjs` grants the permission and emulates focus.
- **A `:hover` state can't be screenshotted**: force it with an extra style.
- **Under about 1000 px of width the game switches to its mobile layout**: the scripts use 1400–1600.
- **GDS formulas change between builds.** For a player's report, run their build: `git worktree add --detach <dir> <commit>`.
- **An https page can't reach `http://127.0.0.1`** (Chrome's local network protection): `loader-https.cjs` keeps the
  jsDelivr URL and answers it with the local `patcher.js` through CDP `Fetch.fulfillRequest` (works for a synchronous
  XHR too).
- **A save's `headerLayouts` never string-equals the live one**: the patcher's strip leaves empty `[]` slots the saved
  copy doesn't have. Compare `hidden` or the changed module instead.
- **Settings > Load from file** is `#settingstab` then `#switchSettingSubTab1` (subtab memory may open another subtab).
- **A count of processes matching a command line also counts the shell doing the search.**
- **Check a node run against the player's other loadout slots**: without PseudoCoin/quark data, the ambrosia, cube and
  octeract slots still matched exactly; quarks, Obtainium and Offerings were a few levels off.
- **A few fields of a backup's base64 `save`** can be read without the file: decode a copied fragment at offsets 0–3.
- **To find what changes a player field, and when**: put a setter on it on the live player (`Object.defineProperty`,
  enumerable, the value in a closure) that logs each change with `performance.now()`, the delta and a few lines of
  `new Error().stack`. The live player stays the same object through resets, so the setter lasts the whole run. To
  tie a change to an autosing step: `__HS_autosingTimings.steps.length` is the index of the step running (a step is
  recorded when it ends), but what follows the AOAG phase (Quark loadout, export, final Ascend) shows as the singularity's last
  recorded step + 1.

## Building blocks (`lib/`)

- `env.cjs`: paths (`paths.repo`, `gameDir`, `gameBundle`, `modBuild`, `patcher`, `accountDir`), `outDir()`, Chrome's path.
- `chrome.cjs`: `launchChrome({ port, profile?, width?, height? })` → `{ pid, port, profile, kill }`.
- `cdp.cjs`: `connectCdp(port)` → `send`, `on(method | 'log')`, `evaluate`, `waitFor`, `navigate`, `click` (trusted:
  `event.isTrusted` is true), `mouse`, `setFiles`, `screenshot`, `logs`.
- `game.cjs`: `startGameServer`, `interceptGameServer`, `waitGameReady`, `answerDialog`, `readSaveFile`, `decodeSave`,
  `importSave`, `restoreModData`, `injectMod`, `PLAYER` (the live player object's expression).
- `node-stubs.cjs`: the esbuild stubs to run the mod's code in node (`PRESETS`, `loadStubs`), for `node-run.mjs` and tests.

## Without the real game

**The mod's UI alone** (a layout or CSS check before an in-game test): an entry that imports the renderer and its styles
class, injects the CSS in a `<style>`, builds sample data by hand and sets `innerHTML`; bundle it with the repo's
esbuild (`format: 'iife'`, `tsconfig` given explicitly: a stray `tsconfig.json` in a parent or Temp folder breaks
esbuild's lookup) and a plugin stubbing `hs-core/hs-ui` (or the import pulls the whole mod in). The page:
`<base href>` pointing at the game source folder (`local/game/SynergismOfficial-master/`) so `Pictures/...` load, body
font "Segoe UI" (the game's default on Windows), dark background. The game's look: `<link rel="stylesheet"
href="Synergism.css">` plus the blocks needed cut out of the game's `index.html` (balanced `<div>` extraction); the
theme's text colours don't come with it. Without the game's CSS, buttons differ (`button { font-size: 0.75em;
min-height: 30px }` in the game) and widths are approximate: say so. Screenshot with
`chrome --headless=new --disable-gpu --allow-file-access-from-files --hide-scrollbars --force-device-scale-factor=2
--window-size=W,H --screenshot=<png> <page>` (from Git Bash, prefix `MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"` or
the arguments are rewritten); measure by having the page write widths into a `data-` attribute read back with
`--dump-dom`, or through `lib/cdp.cjs`.

**Mod classes on a fake game page** (behaviour with real clicks): a small fake page served over http (not `file://`,
so `localStorage` and reloads behave), the real classes bundled in, driven with `lib/cdp.cjs`: `click` gives trusted
events, so code checking `event.isTrusted` or `window.event` can be tested; `evaluate` with a `setTimeout` stands for
mod code. Stub `hs-logger`, `hs-module-registry` and `settings/hs-settings` (an esbuild `onResolve` plugin);
`hs-gamestate`, `hs-global`, `hs-storage`, `hs-elementhooker` and `hs-utils` bundle as they are. Used for subtab
memory, the strategy editor windows (fake `Modal`), the timed export (an OPFS folder for the picked one) and the dev
tools (`--dump-dom` doesn't wait for IndexedDB: use CDP).
