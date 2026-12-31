import type { GameData } from '../../../types/data-types/hs-player-savedata';

export const ANT_TIMER_WARNING = 'Short ant timer reduces income. Turn off auto-sacrifice and sacrifice after each of the first two C1–10 loops.';

export function checkAntTimer(data: GameData): boolean {
    const ant = data.ants.toggles;
    // Game-time timers can expire in a fraction of a real second at high speed.
    return !!ant.autoSacrificeEnabled && !!ant.autobuyUpgrades && !ant.onlySacrificeMaxRebornELO
        && Number.isFinite(ant.autoSacrificeThreshold) && ant.autoSacrificeThreshold >= 0
        && (ant.autoSacrificeMode === 0 || (ant.autoSacrificeMode === 1 && ant.autoSacrificeThreshold <= 1));
}

export function manualAntSettings(data: GameData): GameData {
    return { ...data, ants: { ...data.ants, toggles: { ...data.ants.toggles, autoSacrificeEnabled: false } } };
}

type AntOutcome = { scoreLog10: number; completions: readonly number[] };

// Require a material gain without sacrificing challenge progress. Both samples
// must come from the same level and schedule, including the final recovery time.
export function manualAntsWorthwhile(auto: AntOutcome, manual: AntOutcome): boolean {
    return Number.isFinite(auto.scoreLog10) && Number.isFinite(manual.scoreLog10)
        && manual.scoreLog10 - auto.scoreLog10 > Math.log10(1.02)
        && auto.completions.length === manual.completions.length
        && auto.completions.every((n, i) => manual.completions[i] >= n);
}
