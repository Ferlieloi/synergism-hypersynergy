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

// When cheapest-first automation is active, a capped R200 is evidence that
// the player could pay for the cheaper research lost on ascension.
export function recoveredResearch(start: GameData): GameData['researches'] {
    const levels = start.researches;
    if (!start.autoResearchToggle || !(start.autoResearch > 0) || start.autoResearchMode !== 'cheapest'
        || !(start.cubeUpgrades[9] === 1 || start.highestSingularityCount > 10)
        || !start.cubeUpgrades[47] || !(levels[200] >= 100000)) return levels;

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
