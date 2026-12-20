# Hepteract optimiser handoff · 20 December 2026

**Paused during implementation at the developer's request.** Start on `codex/hepteract-optimiser-handoff` in Ferlieloi/synergism-hypersynergy. The base is Live master `c785ae5` (package 2.15.2a). Compare with current Live before editing and preserve the branch changes. Nothing was released. The developer requested a checkpoint push only. Future commits, merges and releases need separate instructions. Keep the release bundle untouched.

**Last outstanding request** — “For the corruption optimiser, you can add this same warning for ant sacrifices if they are on and way too short. If auto sac is off, you can assume the player will occasionally manually sacrifice during their push. Then you can continue by connecting the corruption optimiser with the hepteract optimiser”

Read [the design and player strategies](hepteract-optimiser.md), [C15 and farm measurements](prototype/README.md), [the controlled corruption study](corr-iteration/README.md), [the mod predictor rules](../../../docs/features/corruption-predictor.md) and [the offline harness guide](../../harness/README.md). This handoff supersedes older “where to resume” notes. The original workspace had two nested Live checkouts plus ignored research scripts. This branch consolidates the C15 harness changes and predictor changes into a single checkout. The experiment files here run directly from Git. No other worktree is required. Input paths now refer to this checkout. Only the original corruption predictor belongs to the mod. The purchase and farm experiments run in Node, separately from Heater.

## What is already working

- The mod's [corruption search](../../../src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-search.ts) uses Method B. From the best detailed candidate it checks higher levels while they improve, respecting the bound and maximum. Starting at corruption 0 on S291 the old search chose 55. The new one chose the native winner 63. Keep both page and quickbar paths. Do not silently change a player's settings.
- High corruption overestimation was traced to spending crumbs after the game would have sacrificed them, and carrying talisman materials and Constant Upgrade 9 credit across resets. The shared growth model now models that ordering, resets, potions and replenishment. On the controlled 219 s S291 run at 64 the predicted payout relative to 63 changed from 74.62% to 28.92%, matching the game. Level 65 paid zero. Details and limits are in the linked studies.
- The [fast C15 prototype](prototype/hs-c15-settled.ts) uses a native no-buy reference per save and duration. It simulates alternatives locally. Distinguish the visit score from the credited record. C1–10 loops and warm-up sacrifices precede long score sacrifices pre-AOAG. No score sacrifices post-AOAG. AOAG is never bought inside C15. Judge purchase rankings and lost income, especially around cutoffs. The suggested 2% score error was a rough guide.
- [Manual purchases](prototype/hs-c15-forges.ts) cover the seven non-Quark forges, expansion costs, secondary resources and ordered Platonic steps including Abyss funding. Prior checks matched 43 manual sequences on 10 saves. The [runner](estimate-fast-c15.cjs) currently uses [calibrated income](prototype/hs-c15-income.ts) based on a fixed passive control farm. It compares with holding and pushing. It cannot rank when that farm pays zero. The [active farm](prototype/hs-c15-farm.ts) independently supports fixed levels or a search. These two paths are **still separate**. PU15 and PU20 transitions require special verification. Earlier post-AOAG controls mostly favoured holding.
- The experiment builds via [test-c15-production.cjs](prototype/test-c15-production.cjs) and [read-overlay.cjs](prototype/read-overlay.cjs). The overlay combines the real prediction loop with experimental files, including its own production and prediction-model variants. Exact signature and loop strings matter. Keep both copies in sync where appropriate. The native harness and a few research probes also insert hooks using exact source text.

## Resume here, in order

1. **Finish ordinary ant-sacrifice behaviour.** The shared predictor now requests a manual sacrifice in the gap after C10 on each of the first two passes when ready and auto is off. Growth handles automatic sacrifices before simultaneous autobuy and manual ones after. The production layers forward the flag. An optional `onGrowth` callback exposes the mutable projection for pricing. Check the final stage and completions carefully. These are work in progress. No page or quickbar warning is wired up yet. The farm's existing warning only considers zero-second real-time auto. Earlier off captures ran with no manual sacrifices. Preserve a way to replay that control in tests and add the manual policy as a separate case. Do not change C15 push logic.
2. **Recommend only when helpful.** Proposed approach, still unimplemented. At the selected level compare the saved timer and the occasional manual strategy on identical detailed rebuilds in the worker, using cloned toggles and the same duration. Avoid reusing a stale observed score. Compare actual projected target payout including the ant-dependent cube bank and C9 effects. C10 alone misses large differences. Check target-specific effects and time units. Respect eligibility, upgrade autobuy and ELO restrictions. Use the existing farm's experimental margin of more than 2% improvement with no lost C1–10 completions as a starting point. Do not hardcode a universal timer cutoff from one save. Suppress advice when already off or uncertain. Add a short warning to both predictor surfaces without hiding the applied level or blocking a valid result on advice failure. Update assumptions, pure tests and feature notes. Check one- and two-worker paths.
3. **Connect purchases to active farming.** First compare holding with a few explicit manual plans, each with its own projected C15 record and post-push state. Inspect `reference(id,30)` and `prepareManualC15`. A candidate starting point for the next ordinary run is the control's pre-exit `hold` with revised forge balances, Platonic levels and credited record, normal challenge state and the original ordinary ant settings from `start`. The control disables auto during C15. Verify reset timing, earned resources, ascension count, runes, campaign progress and any exit reward against native replays before trusting this projection. Account for the outgoing payout exactly once and use the actual wallet at each purchase. The existing runner spends from existing stock before C15. Avoid counting a pending ascension again or adding calibrated farm income on top of active income.
4. Compare net hepteracts over equal elapsed time including push time. Handle a zero passive control with a valid active rebuild, especially S250. Test independent full corruption searches for hold and small candidate sets, including neighbours around the C10 cutoff. Then reuse search work for a shortlist and check for missed winners. Full searches take seconds per plan. Keep the fixed reference for comparison. Validate against native paid branches before and after AOAG. Track near ties and regret, unsupported plans, partial completions, post-AOAG shard precision limits and extrapolation beyond the simulated sweep. A complete multi-ascension planner and UI are later tasks.
5. The final goal before AOAG is shortest real time to acquire the rune. After AOAG maximise long-term net hepteracts. C15 is instrumental. Include waiting, holding, no push, partial fills, saving for thresholds, manual upgrades and loadout swaps. Recommend the next ascension time passively, at least 60 seconds total except the final AOAG reset. Recompute on actual ascension. Use event-based refreshes and optional alerts. Exalts come later. See the design for details on Omega, P4x2–4, Hyperflux, reserves and orbs.

## Latest native evidence

The 60 s ordinary sweep uses 25 ms ticks and three 500 ms passes followed by 4100 ms per challenge, plus 100 ms gaps. Manual sacrifices were at 6 and 12 seconds. All runs used isolated copies and protected progression, with no cube opening or hepteract buying. These are independent runs from the same starting save per comparison.

| Save | Level | Sacrifice policy | C10 | Hepteracts |
|---|---:|---|---:|---:|
| S291 2aca985 | 63 | 0 s | 150 | 6.35735e37 |
| same | 63 | 0.1 s | 150 | 6.66758e37 |
| same | 63 | 0.5 s | 150 | 6.89724e37 |
| same | 63 | 1 s | 150 | 6.91102e37 |
| same | 63 | manual | 150 | 6.91098e37 |
| same | 64 | 0 s | 109 | 1.81969e37 |
| same | 64 | manual | 137 | 4.78525e37 |
| S293 483d704 | 61 | manual | 132 | 1.66212e32 |
| S293 9a08e30 | 59 | manual | 91 | 1.06753e30 |

The manual policy beat 0.1 s by about 3.65% at 63. The 0.5 s timer was within 0.2%. Seven new comparisons (four manual runs plus three nonzero timers) matched C10 and had at most about 1.54% payout error before packaging. Recheck after finishing the worker and overlay changes. Previous browser checks expected 63, 60 and 58 from the three saves above. These checks exercise worker searches, not UI clicks.

## Reproducing on a different device

Use the repository root, Node with npm dependencies installed, and a compatible Chrome for native replays. Read the harness guide first. No game network or GitHub API calls during tests. Never work on a live player's tab. The following focused checks need no private saves and passed on the consolidated branch before push.

```sh
node scripts/experiments/hepteract/prototype/typecheck.cjs
node scripts/experiments/hepteract/prototype/test-c15-production.cjs
node scripts/experiments/hepteract/corr-iteration/unit.cjs
node scripts/tests/test-c15-candidates.cjs
node scripts/tests/test-c15-income.cjs
node scripts/tests/test-c15-push-policy.cjs
node scripts/tests/test-c15-replay.cjs
```

The full suite, build, and fresh native replays were not rerun at the pause. After implementation run `npx tsc --noEmit`, `npm run build` and `npm test`. Check the changed files and leave compiled bundles out. No manual in-game test checklist is requested.

**Private inputs stay off Git.** To reproduce the original benchmarks, transfer the selected original saves privately and the matching offline game assets if available. The old outer checkout held `local/game/out.js` and `local/game/replay-assets/<bundle hash>/`. The manual reference pins Synergism 4.4.2 with SHA-256 `79f17eb136fdfc72f6de23f511a657a49b7f6602b4bb0d38263d4c3a94dfb25f`. A current download may differ. Never bypass the hash check to claim comparable results. Regenerate the private index using the actual save locations, since paths can change. IDs are seven-character SHA-256 prefixes of decoded save text as read by the harness. Useful pre-AOAG cases are 2aca985, 483d704 and bcb2aba. Try ccf9a65 after AOAG. S290 was an Exalt. Earlier ordinary saves are still welcome.

Example commands below assume matching inputs. Use UTF-8 without a BOM for the redirected index. Optional existing native outputs belong under `local/harness-out/corr-iteration/` and `local/harness-out/c15-validation/`. Captures may contain whole saves. Keep them private. Source hashes changed during relocation so expect to regenerate manual caches. Probe one case before a large batch.

```sh
node scripts/experiments/hepteract/list-c15-saves.cjs local/saves > local/c15-save-index.jsonl
node scripts/experiments/hepteract/corr-iteration/native.cjs 2aca985 63 4100
node scripts/experiments/hepteract/corr-iteration/manual-ants.cjs 2aca985 63 4100 manual
node scripts/experiments/hepteract/corr-iteration/manual-ants.cjs 2aca985 63 4100 0.1
node scripts/experiments/hepteract/estimate-farm.cjs local/harness-out/corr-iteration/2aca985-63-4100.json 60 63
node scripts/experiments/hepteract/estimate-fast-c15.cjs 483d704 30 scripts/experiments/hepteract/paid-pre-c15.json 3600
node scripts/experiments/hepteract/estimate-fast-c15.cjs ccf9a65 30 scripts/experiments/hepteract/paid-post-c15.json 3600
```

For the wider tests, inspect inputs in `prototype/check-farm.cjs --search`, `check-forges.cjs`, `check-manual-income.cjs`, `check-sweep.cjs`, `c15-hyperflux-check.cjs` and `corr-iteration/browser-growth.cjs` before running. They rely on specific captures. The browser check needs 2aca985-0-full, 483d704-0-short and 9a08e30-0-short. The older ablation and historical worker comparisons can depend on pre-change source. If inputs are missing, continue with the pure checks and implementation, clearly separate new evidence from historical numbers and request only the missing private inputs needed for native validation.
