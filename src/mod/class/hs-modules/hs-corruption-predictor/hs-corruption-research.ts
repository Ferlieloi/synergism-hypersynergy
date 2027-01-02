import type { GameData } from '../../../types/data-types/hs-player-savedata';

// Research.ts, ascensionResetResearches and researchMaxLevels. A missing
// persistent research is not evidence that the player can afford it.
const RESET_RESEARCH: readonly [number, readonly number[]][] = [
    [1, [134, 147, 159, 174, 189]],
    [2, [116]],
    [3, [177]],
    [4, [63]],
    [5, [62, 64, 65]],
    [6, [178]],
    [7, [97, 98]],
    [10, [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 26, 27, 28, 29, 30, 33, 34, 35, 36, 37, 38,
        51, 52, 53, 54, 55, 76, 81, 90, 101, 103, 104, 106, 107, 117, 118, 126,
        127, 128, 129, 131, 132, 133, 141, 142, 143, 144, 146, 149, 156, 157, 158, 161, 162, 163, 164, 171, 172, 173, 176, 179]],
    [12, [31, 32, 102]],
    [15, [139, 154, 184, 199]],
    [20, [24, 25, 56, 57, 58, 59, 60, 85, 86, 87, 88, 89, 91, 92, 93, 94, 96, 108, 186, 187, 188, 191]],
    [25, [21, 22, 23, 109, 110, 121, 122, 123, 136, 148, 151, 166, 181, 196]],
    [50, [193, 194]],
    [100000, [169]],
];

// R200 persists across ascension, so this is a ceiling on recovered levels.
export function canRecoverResearch(start: GameData): boolean {
    return !!start.autoResearchToggle && start.autoResearch > 0 && start.autoResearchMode === 'cheapest'
        && (start.cubeUpgrades[9] === 1 || start.highestSingularityCount > 10)
        && !!start.cubeUpgrades[47] && start.researches[200] >= 100000;
}

export function recoveredResearch(start: GameData): GameData['researches'] {
    const levels = start.researches;
    if (!canRecoverResearch(start)) return levels;

    let result: number[] | undefined;
    for (const [cap, indices] of RESET_RESEARCH) {
        for (const i of indices) {
            if (!(levels[i] < cap)) continue;
            result ??= levels.slice();
            result[i] = cap;
        }
    }
    return result ?? levels;
}

// Research.ts. These ascension-reset purchases affect global speed through
// Speed blessings, spirits or direct multipliers. Levels cost a constant
// base amount times the same Illiteracy / shop / Singularity factor.
const SPEED_RESEARCH = [
    [121, 1e21], [134, 8e25], [136, 4e26], [151, 2e30], [164, 8e33], [166, 3e34],
    [174, 1e38], [181, 3e41], [189, 1e45], [194, 6e47], [196, 6e48],
] as const;

export function speedResearchCostLog(levels: readonly number[]): number {
    return Math.log10(SPEED_RESEARCH.reduce((sum, [i, price]) => sum + levels[i] * price, 0));
}

// Only mutate the candidate's private copy. Return the next log10 threshold
// so subsequent growth updates can skip this loop while levels stay unchanged.
export function projectSpeedResearch(levels: number[], caps: readonly number[], availableLog: number): number {
    let spent = 0;
    let next = Infinity;
    for (const [i, price] of SPEED_RESEARCH) {
        // Prices are sorted. Nothing later fits after a partial purchase.
        if (next !== Infinity) {
            levels[i] = 0;
            continue;
        }
        let low = 0;
        let high = Number.isSafeInteger(caps[i]) ? caps[i] : 0;
        // Compare in log space so a cached threshold buys the matching
        // level even when raising 10 to that log would round down.
        while (low < high) {
            const mid = low + Math.ceil((high - low) / 2);
            if (Math.log10(spent + mid * price) <= availableLog) low = mid;
            else high = mid - 1;
        }
        levels[i] = low;
        if (low < caps[i]) next = Math.log10(spent + (low + 1) * price);
        spent += low * price;
    }
    return next;
}
