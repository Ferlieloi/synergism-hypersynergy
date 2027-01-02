export const CORRUPTION_SWEEP = [0.5, 0.5, 0.5, 20] as const;
export const CORRUPTION_GAP_SECONDS = 0.1;
const LIMITED_COMPLETION_SWEEP = [2, 2, 2, 30] as const;
const TAX_LOG_BASE = Math.log10(1.01);
const BASE_REQUIREMENTS = [0, 10, 20, 60, 100, 200, 125, 500, 7500, 2e8, 2.5e9];
const AUTO_TRANSCENSION_REQUIREMENT_POWERS = [1.25, 1.6, 1.7, 1.45, 2];
const STARTUP_TICK_SECONDS = 0.025;

export interface CorruptionPredictionModel {
    maxLevel: number;
    caps: number[];
    c10Reduction: number;
    reincarnationReduction: number;
    transcensionReduction: number;
    c9c10Scaling: number;
    hyperchallenge: (level: number) => number;
    rewardLog10: (level: number, completions: readonly number[]) => number;
    createProductionRun: (level: number) => CorruptionProductionRun;
    createDetailedProductionRun?: (level: number) => CorruptionProductionRun;
    startingCompletions?: readonly number[];
    manualSacrifices?: boolean;
    completionsPerTick?: number;
    singleCompletionPerTick?: boolean;
    resetOnCompletion?: boolean;
    autoTranscension?: readonly boolean[];
    retainTranscensionCompletions?: boolean;
    observed?: { level: number; completions: readonly number[] };
}

export interface CorruptionProductionRun {
    enter: (challenge: number) => void;
    advance: (seconds: number, completions: readonly number[], manualSacrifice?: boolean) => void;
    amount: (challenge: number) => number;
}

export interface CorruptionPrediction {
    level: number;
    completions: number[];
    scoreLog10: number;
    observed?: true;
    /** Longest uninterrupted C9 visit that earned completions in the detailed sweep. */
    c9VisitSeconds?: number;
}

export function c9Advice(best: CorruptionPrediction, autoExitSeconds?: number): string {
    if (best.observed || !best.c9VisitSeconds) return '';
    // Allow one tick of timer overshoot. A slow clear can also take longer
    // in the game than in the model, so avoid promising a precise duration.
    if (autoExitSeconds !== undefined && best.c9VisitSeconds > autoExitSeconds + STARTUP_TICK_SECONDS + 1e-9)
        return 'Auto Challenge may exit C9 too soon. If C9 stalls, pause Auto after C10 and try one uninterrupted C9 run.';
    return best.c9VisitSeconds > CORRUPTION_SWEEP[0] + 1e-9
        ? 'If C9 stalls, try one longer, uninterrupted C9 run after C10.' : '';
}

/** Singularity perks can seed some challenges above the active cap, which only limits new completions. */
export function corruptionCompletionCeilings(caps: readonly number[], startingCompletions?: readonly number[]): number[] {
    return caps.map((cap, challenge) => Math.max(cap, startingCompletions?.[challenge] ?? 0));
}

export function cappedCoinRateLog10(tax: number, flat: number, speedLog10: number): number {
    if (!(tax > 0) || !Number.isFinite(tax + flat + speedLog10)) throw new Error('Invalid production inputs');
    const vertex = 275 / (TAX_LOG_BASE * tax);
    const rounding = Math.floor(vertex) - 1 - vertex;
    return 137.5 / (TAX_LOG_BASE * tax) - TAX_LOG_BASE * tax * rounding ** 2 / 550
        + flat + speedLog10 + Math.log10(40);
}

export function challengeRequirementLog10(model: Pick<CorruptionPredictionModel,
    'c10Reduction' | 'c9c10Scaling' | 'reincarnationReduction' | 'transcensionReduction' | 'hyperchallenge'>, challenge: number, completion: number, level: number): number {
    if (challenge <= 5) return BASE_REQUIREMENTS[challenge] * model.transcensionReduction
        * (1 + Math.min(completion, 99)) ** 2 * 10 ** (Math.max(0, completion - 99) / 15);
    const base = BASE_REQUIREMENTS[challenge] - (challenge === 10 ? model.c10Reduction : 0);
    return base * model.reincarnationReduction * (1 + Math.min(completion, 24)) ** 2
        * 10 ** (Math.max(0, completion - 24) * (challenge >= 9 ? model.c9c10Scaling : 1) / 12)
        * (challenge === 10 ? model.hyperchallenge(level) : 1);
}

function affordable(model: CorruptionPredictionModel, challenge: number, amountLog10: number, level: number): number {
    let low = 0;
    let high = model.caps[challenge];
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (challengeRequirementLog10(model, challenge, mid - 1, level) <= amountLog10) low = mid;
        else high = mid - 1;
    }
    return low;
}

export function predictCorruptionLevel(model: CorruptionPredictionModel, level: number, resolution = 1,
    detailed = false, visits?: readonly number[], interval = 0.25, extraC9 = 0): CorruptionPrediction {
    if (!Number.isInteger(resolution) || resolution < 1 || resolution > 16) throw new Error('Unsupported prediction resolution');
    if (!(interval > 0) || !Number.isFinite(interval) || !Number.isFinite(extraC9) || extraC9 < 0)
        throw new Error('Unsupported prediction interval');
    const completions = model.startingCompletions ? [...model.startingCompletions] : new Array<number>(11).fill(0);
    const highest = [...completions];
    const run = (detailed ? model.createDetailedProductionRun ?? model.createProductionRun : model.createProductionRun)(level);
    const completionsPerTick = model.completionsPerTick ?? Infinity;
    const challengeCompletionsPerTick = model.singleCompletionPerTick ? 1 : completionsPerTick;
    const sweep = visits ?? (Number.isFinite(completionsPerTick) ? LIMITED_COMPLETION_SWEEP : CORRUPTION_SWEEP);
    let c9VisitSeconds = 0;
    let pass = 0;
    for (const budget of sweep) {
        pass++;
        for (let challenge = 1; challenge <= 10; challenge++) {
            // The post-AOAG adviser can test a single longer C9. Keep the
            // standalone search and all the other challenge budgets intact.
            const duration = challenge === 9 && pass === sweep.length ? budget + extraC9 : budget;
            let elapsed = 0;
            if (completions[challenge] < model.caps[challenge]) {
                const reincarnation = challenge >= 6 && model.autoTranscension !== undefined;
                run.enter(challenge);
                if (reincarnation) completions.fill(0, 1, 6);
                let lastResetAt = 0;
                let nearUpgrade = false;
                while (elapsed < duration && completions[challenge] < model.caps[challenge]) {
                    const previousElapsed = elapsed;
                    // Buying coin upgrade 13 can turn a stalled C9 into a full
                    // clear in just a few ticks. Refine the remainder of this
                    // visit when the balance comes within a factor of ten.
                    const startup = elapsed - lastResetAt < 1;
                    if (!startup && !nearUpgrade && detailed && challenge === 9 &&
                        completions[9] <= 1 && completions[10] >= model.caps[10]) {
                        const coins = run.amount(9);
                        nearUpgrade = coins >= 124 && coins < 125;
                    }
                    const step = startup || nearUpgrade ? STARTUP_TICK_SECONDS : interval;
                    const seconds = Math.min(duration - elapsed, step / resolution);
                    run.advance(seconds, completions);
                    elapsed += seconds;
                    const ticks = Math.floor((elapsed + 1e-9) / STARTUP_TICK_SECONDS)
                        - Math.floor((previousElapsed + 1e-9) / STARTUP_TICK_SECONDS);
                    if (reincarnation) {
                        for (let i = 1; i <= 5; i++) {
                            if (!model.autoTranscension?.[i - 1] || completions[i] >= highest[i]) continue;
                            const amount = run.amount(i) / AUTO_TRANSCENSION_REQUIREMENT_POWERS[i - 1];
                            const limit = Number.isFinite(completionsPerTick)
                                ? Math.min(highest[i], completions[i] + ticks * completionsPerTick) : highest[i];
                            completions[i] = Math.max(completions[i], Math.min(limit, affordable(model, i, amount, level)));
                        }
                    }
                    const amount = run.amount(challenge);
                    if (!Number.isFinite(amount) && amount !== -Infinity) throw new Error('Invalid production estimate');
                    const previous = completions[challenge];
                    const completionLimit = Number.isFinite(challengeCompletionsPerTick)
                        ? previous + (model.resetOnCompletion ? Math.min(1, ticks) : ticks) * challengeCompletionsPerTick
                        : model.caps[challenge];
                    const next = Math.min(affordable(model, challenge, amount, level), completionLimit);
                    if (next <= previous) continue;
                    if (detailed && challenge === 9) c9VisitSeconds = Math.max(c9VisitSeconds, elapsed);
                    completions[challenge] = next;
                    highest[challenge] = Math.max(highest[challenge], next);
                    if (model.resetOnCompletion && next < model.caps[challenge] && elapsed < duration) {
                        run.enter(challenge);
                        lastResetAt = elapsed;
                        if (reincarnation) completions.fill(0, 1, 6);
                    }
                }
                run.enter(0);
                if (reincarnation) {
                    for (let i = 1; i <= 5; i++) completions[i] = model.retainTranscensionCompletions ? highest[i] : 0;
                }
            }
            // A capped challenge spends the rest of its visit outside the challenge. Keep progressing between visits.
            let remaining = duration - elapsed + CORRUPTION_GAP_SECONDS;
            while (remaining > 1e-9) {
                const seconds = Math.min(remaining, interval / resolution);
                // Try one manual sacrifice after each of the first two loops.
                // Keep the last two passes uninterrupted for the final push.
                run.advance(seconds, completions, model.manualSacrifices !== false && challenge === 10 && pass <= 2 && remaining - seconds <= 1e-9);
                remaining -= seconds;
            }
        }
    }
    const scoreLog10 = completions[10] > 0 ? model.rewardLog10(level, completions) : -Infinity;
    if (model.observed?.level === level) {
        const observedScore = model.rewardLog10(level, model.observed.completions);
        if (observedScore > scoreLog10) {
            return { level, completions: [...model.observed.completions], scoreLog10: observedScore, observed: true };
        }
    }
    const result: CorruptionPrediction = { level, completions, scoreLog10 };
    if (c9VisitSeconds > 0.1) result.c9VisitSeconds = c9VisitSeconds;
    return result;
}

export function validateCorruptionModel(model: CorruptionPredictionModel): void {
    if (!Number.isInteger(model.maxLevel) || model.maxLevel < 0 || model.maxLevel > 10000
        || model.caps.length !== 11 || model.caps.some(n => !Number.isInteger(n) || n < 0 || n > 10000)
        || !(model.c9c10Scaling > 0) || !(model.c10Reduction < BASE_REQUIREMENTS[10])
        || !(model.reincarnationReduction > 0) || !(model.transcensionReduction > 0)) {
        throw new Error('Unsupported challenge limits or scaling');
    }
}

export function scoreCorruptionLevels(model: CorruptionPredictionModel, levels: Iterable<number>, detailed = false): CorruptionPrediction[] {
    const results: CorruptionPrediction[] = [];
    for (const level of levels) {
        const result = predictCorruptionLevel(model, level, 1, detailed);
        if (Number.isNaN(result.scoreLog10) || result.scoreLog10 === Infinity) throw new Error('Invalid reward estimate');
        results.push(result);
    }
    return results;
}

export function rankCorruptionResults(results: CorruptionPrediction[]): CorruptionPrediction[] {
    return results.filter(result => result.scoreLog10 > -Infinity)
        .sort((a, b) => b.scoreLog10 - a.scoreLog10 || a.level - b.level);
}

export function shortlistCorruptionLevels(ranked: CorruptionPrediction[], maxLevel: number, observedLevel?: number): number[] {
    const shortlist = new Set<number>();
    for (const { level } of ranked.slice(0, 3)) {
        for (let neighbor = Math.max(0, level - 1); neighbor <= Math.min(maxLevel, level + 1); neighbor++) {
            shortlist.add(neighbor);
        }
    }
    if (observedLevel !== undefined && observedLevel >= 0 && observedLevel <= maxLevel) shortlist.add(observedLevel);
    return [...shortlist].sort((a, b) => a - b);
}

/** The quick scan freezes runes and ants, so even the highest level on its
 * shortlist can cap C10 after growth. Keep climbing from the detailed winner.
 * Request missing levels in worker-sized batches, but compare in level order
 * so a second worker can't jump over a dip or break a tie differently. */
export function* refineCorruptionWinner(shortlist: number[], details: CorruptionPrediction[], fallback: CorruptionPrediction,
    maxLevel: number, ceiling: (level: number) => number, batchSize = 1
): Generator<number[], CorruptionPrediction, CorruptionPrediction[]> {
    // The page can also have a comparison-only level. Reuse it if we reach it.
    const candidates = details.filter(result => shortlist.includes(result.level));
    let best = rankCorruptionResults(candidates)[0];
    if (!best) return fallback;

    const scored = new Map(details.map(result => [result.level, result]));
    while (best.level < maxLevel) {
        const next = best.level + 1;
        if (!scored.has(next)) {
            const levels: number[] = [];
            for (let level = next; level <= maxLevel && levels.length < batchSize; level++) {
                if (scored.has(level) || ceiling(level) <= best.scoreLog10) break;
                levels.push(level);
            }
            if (!levels.length) break;
            const results = yield levels;
            for (const result of results) scored.set(result.level, result);
        }
        const neighbor = scored.get(next);
        if (!neighbor || neighbor.scoreLog10 <= best.scoreLog10) break;
        best = neighbor;
    }
    return best;
}

export function findOptimalCorruption(model: CorruptionPredictionModel): CorruptionPrediction | null {
    validateCorruptionModel(model);
    const levels = Array.from({ length: model.maxLevel + 1 }, (_, level) => level);
    const ranked = rankCorruptionResults(scoreCorruptionLevels(model, levels));
    if (!model.createDetailedProductionRun || !ranked.length) return ranked[0] ?? null;
    const shortlist = shortlistCorruptionLevels(ranked, model.maxLevel, model.observed?.level);
    const details = scoreCorruptionLevels(model, shortlist, true);
    const caps = corruptionCompletionCeilings(model.caps, model.startingCompletions);
    const search = refineCorruptionWinner(shortlist, details, ranked[0], model.maxLevel,
        level => model.rewardLog10(level, caps));
    let step = search.next();
    while (!step.done) step = search.next(scoreCorruptionLevels(model, step.value, true));
    return step.value;
}
