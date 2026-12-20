// Appended to the Live prediction module by read-overlay.cjs.
export interface C15ProductionScore {
    coinsThisAscensionLog10: number;
    score: number;
    record: number;
}

export interface C15ProductionRun extends CorruptionProductionRun {
    score: () => C15ProductionScore;
    atProductionCaps: () => boolean;
    growthInputs: () => { crystal: number; mythos: number; speed: number };
}

export interface C15ProductionModel {
    createProductionRun: () => C15ProductionRun;
    completions: readonly number[];
}

export interface C15ProductionTransition {
    seconds: number;
    challenge: number;
    completions: readonly number[];
}

/** Estimate coin production during a hold, with optional externally scheduled lower challenge resets. */
export function predictC15Coins(model: C15ProductionModel, seconds: number,
    transitions: readonly C15ProductionTransition[] = []): C15ProductionScore {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid Challenge 15 estimate duration.');
    const run = model.createProductionRun();
    let elapsed = 0;
    let completions = model.completions;
    let resetAt = 0;
    let steps = 0;
    const advance = (until: number) => {
        while (until - elapsed > 1e-9) {
            if (++steps > 100_000) throw new RangeError('Challenge 15 estimate exceeded the supported number of steps.');
            const step = Math.min(until - elapsed, elapsed - resetAt < 2 ? STARTUP_TICK_SECONDS : 0.25);
            run.advance(step, completions);
            elapsed += step;
        }
    };
    for (const transition of transitions) {
        if (!Number.isFinite(transition.seconds) || transition.seconds < elapsed || transition.seconds > seconds
            || transition.completions.length < 11 || !transition.completions.every(n => Number.isSafeInteger(n) && n >= 0)
            || !Number.isInteger(transition.challenge) || transition.challenge < 0 || transition.challenge > 10)
            throw new RangeError('Invalid Challenge 15 lower challenge transition.');
        advance(transition.seconds);
        run.enter(transition.challenge);
        completions = transition.completions;
        resetAt = elapsed;
    }
    advance(seconds);
    return run.score();
}
