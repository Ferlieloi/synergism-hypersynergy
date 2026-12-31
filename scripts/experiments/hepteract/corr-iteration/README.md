# Corruption search from a weak starting level

Local experiment on Live 2.15.2a (c785ae5), offline Synergism 4.4.2, Hepteracts objective. The initial experiment below predates the implementation. The Live working tree now uses Method B. The release bundle is unchanged. The replay and predictor both use offline account defaults. These timings and payouts apply to the tested save and strategy.

## Method B implementation

The page, quickbar and standalone search now follow the detailed winner uphill to the first non-improvement, an unbeatable next-level bound or the legal maximum. There is no 12-probe test cutoff. A second worker may speculatively score one extra level. Scores are examined in order. The [production comparison](production-check.cjs) uses the cached experimental results as its reference. The [browser check](browser-method-b.cjs) exercises the actual search with Chrome workers using frozen inputs for both page and quickbar modes. It does not click the UI.

On S291 at zero, two-worker page time was 4.1 s before and 7.4 s after. Both page and quickbar selected 63. On the S293 control the page took about 3.1 s either way and selected 60. These are individual runs under load. The historical worker-check script below requires the old source.

## Reproduction

The original save is S291 pre-AOAG, ID `2aca985` in the local save index. It starts at 53. Use a copy. Turn off automatic opening of all four cube types, all forge and Orb buying, automatic cube and Platonic upgrades, automatic tesseract building purchases, Auto Ascend, Auto-climb and automatic challenge cycling. Leave the existing research, rune and ant automation in place. Enable retry. Start a real ascension at 0. No currency balances or upgrade levels are edited.

In Ascension → Corruptions choose Hepteracts. Each full ordinary run visits C1 through C10 in order three times for 0.5 seconds per challenge, then once for 20 seconds each. Leave 0.1 seconds between visits. Once capped, spend remaining time outside the challenge. The game runs at 25 ms per tick for 219 seconds. For quick screening only, use a 2.5-second last pass per challenge, 44 seconds total. Use the offline captures for exact timing.

- At 0 the original search returns 55. After actually running 55 it returns 56. This improves the payout but still undershoots. Starting at 20 in the shorter replay also returns 55.
- To reproduce a single rerun that lands on the best tested level, start at 0, do the full sweep at 61, then calculate. Expect 62. Ascend at 62 and repeat the sweep. The predictor now returns 63. This sequential replay is separate from measuring payouts.
- For fair comparisons start every branch from an identical level-0 state. Ascend to the test level, complete the same sweep and measure the actual hepteracts awarded at reset. Never use a payout from a chain of increasingly strong runs as evidence of improvement.

Recorded payouts (local output corr-iteration/comparison.json) peak at 63 in both the full 55–65 test and the shorter 55–66 test. The complete level-0 checkpoints match across branches. The replay checks blessings, upgrades, all forge balances and expansions, Orbs, C11–14 and C15 record throughout, plus the raw wallet at each reset. Normal rebuild progress such as changes in ant sacrifices is allowed. No cubes were opened or hepteracts purchased.

| Corruption | C9 | C10 | Hepteracts per 219 s |
|---:|---:|---:|---:|
| 55 | 150 | 150 | 1.13634e38 |
| 56 | 150 | 150 | 1.25126e38 |
| 62 | 150 | 150 | 2.24227e38 |
| 63 | 150 | 150 | 2.46901e38 |
| 64 | 120 | 109 | 7.14129e37 |
| 65 | 85 | 0 | 0 |

## Cause and two tests

The fast scan holds the input runes and ants fixed. It ranked 54, 53 and 52 first at zero. The [Live search](../../../../src/mod/class/hs-modules/hs-corruption-predictor/hs-corruption-search.ts) tests the top three and their immediate neighbours in detail, plus a qualifying observation. It stopped at 55 despite predicting full completions there. The more expensive growth model already predicts full completions at 63 from the same zero state. At 64 it overestimates C10 but still detects the drop.

[Isolation test](isolate.cjs) gave the zero state only the observed capped completions at 62. Its prediction rose to 63. Removing that observation from the actual rebuilt level-62 state returned 55. This isolates the shortlist effect on this save. Some old saves also have low legal maxima. Newly unlocked levels are a different issue. Here the legal maximum stayed at 135.

1. [Projected rebuild](project.cjs) captures the original detailed growth simulation in memory, passes its runes, blessing and spirit EXP, ants, completions and level into another search, then checks the proposed level from the original state. Repeat each projection from the original state. Stop at a repeat or after four passes. This tests the shortlist proposal with projected observations. It is an approximation, since research and talisman progression are held fixed. From both 0 and 20 the sequence was 55 → 62 → 63 → 63.
2. [Neighbour extension](worker-check.cjs) runs the original search and bundled worker with Node message adapters. An in-memory test extension keeps scoring higher neighbours against the original input while the result improves, reusing existing details. It stops at a decline, an unbeatable next-level bound, the legal maximum or a test budget of 12 extra levels. From 0 and 20 it checked 56 through 64 and chose 63. This avoids passing a simulated observation off as a measured run. Prefer this simpler approach for broader testing. There is no guarantee of finding a second peak beyond a decline.

Both methods preserved the original picks on six other zero-start saves in the short test. Native neighbour checks on two of those S293 saves confirmed 60 over 59 and 61, and 58 over 57 and 59. The other four only establish unchanged recommendations. Test additional early and post-AOAG cases, speed, non-hepteract targets, lower-side misses and Exalt restrictions before integration. No production code changes were made.

## Local checks

Run from the repository root. The first command checks the stored runs. The following commands rerun the model experiments with those captures. All private scripts and captures are git-ignored. The longer runs may take minutes.

```
node scripts/experiments/hepteract/corr-iteration/verify.cjs
node scripts/experiments/hepteract/corr-iteration/isolate.cjs
node scripts/experiments/hepteract/corr-iteration/project.cjs 2aca985-0-full 2aca985-20-short
node scripts/experiments/hepteract/corr-iteration/production-check.cjs 2aca985-0-full 2aca985-0,61-full 2aca985-0,61,62-full
node scripts/experiments/hepteract/corr-iteration/browser-method-b.cjs
```

[Native runner](native.cjs) takes a save ID, comma-separated levels and full or short. Each invocation starts an isolated game from the original save. For example, use `node scripts/experiments/hepteract/corr-iteration/native.cjs 2aca985 0,61,62 full` followed by `node scripts/experiments/hepteract/corr-iteration/predict.cjs 2aca985-0,61,62-full`. To regenerate the zero checkpoint alone use `0 full`. The stored zero-only model input was extracted from the first stage of the 0,55 replay.
