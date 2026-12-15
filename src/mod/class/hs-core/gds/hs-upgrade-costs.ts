import type { HSGameDataAPI } from './hs-gamedata-api';
import { goldenQuarkUpgradeMaxLevels, octeractUpgradeMaxLevels, redAmbrosiaUpgradeCalculationCollection } from './hs-gamedata-tables';
import {
    purpleAmbrosiaUpgradeData, purpleReactorUpgradeData, synthesisUpgradeData,
    PURPLE_AMBROSIA_UPGRADE_KEYS, SYNTHESIS_UPGRADE_KEYS,
} from './hs-gamedata-api-purple';

export interface UpgradeCostRow {
    translation: string;
    level: number;
    max: number;
    cost: number;
    detail?: string;
    extra?: Record<string, number>;
}

export interface UpgradeCostGroup {
    label: string;
    rows: UpgradeCostRow[];
}

function keys<T extends object>(table: T) {
    return Object.keys(table) as Array<keyof T>;
}

function cumulativeRow(translation: string, level: number, max: number, cumulative: (n: number) => number): UpgradeCostRow {
    return { translation, level, max, cost: level >= max ? 0 : cumulative(max) - cumulative(level) };
}

function category(name: string, groups: UpgradeCostGroup[], rates?: ReturnType<HSGameDataAPI['calculatePurpleAmbrosiaCraftCosts']>) {
    const rows = groups.flatMap(group => group.rows);
    const extra: Record<string, number> = {};
    for (const row of rows) {
        for (const [currency, cost] of Object.entries(row.extra ?? {})) {
            if (cost > 0) extra[currency] = (extra[currency] ?? 0) + cost;
        }
    }
    return {
        name, groups, extra, rates, count: rows.length,
        maxed: rows.filter(row => row.level >= row.max).length,
        total: rows.reduce((sum, row) => sum + row.cost, 0),
    };
}

export type UpgradeCostCategory = ReturnType<typeof category>;

// Take one snapshot for the whole window. Purchased levels exclude free levels and Exalt suppression.
export function upgradeCosts(api: HSGameDataAPI): UpgradeCostCategory[] {
    const { goldenQuark, octeract, ambrosia, purple } = api;
    const golden = keys(goldenQuarkUpgradeMaxLevels)
        // Retired in the Quarks update, still present in legacy saves.
        .filter(key => key !== 'offeringAutomatic' || !api.getGameData()?.quarkLedger)
        .map(key => cumulativeRow(`singularity.data.${key}`, goldenQuark.getGQUpgradeLevel(key),
            goldenQuark.computeGQUpgradeMaxLevel(key), n => goldenQuark.getGQUpgradeCumulativeCost(key, n)));
    const oct = keys(octeractUpgradeMaxLevels).map(key => {
        const { maxLevel, costFormula } = octeractUpgradeMaxLevels[key];
        const row = cumulativeRow(`octeract.data.${key}`, octeract.getOcteractUpgradeLevel(key), maxLevel, costFormula);
        if (key === 'octeractImprovedFree') {
            row.detail = 'Uses the higher of paid plus free Golden Quark levels and their product raised to the free-level exponent.';
        }
        return row;
    });
    const red = keys(redAmbrosiaUpgradeCalculationCollection).map(key => {
        const { level, maxLevel, cost } = ambrosia.getRedUpgradeCosts(key);
        return { translation: `redAmbrosia.data.${key}`, level, max: maxLevel, cost };
    });
    const categories = [
        category('Golden Quarks', [{ label: 'Upgrades', rows: golden }]),
        category('Octeracts', [{ label: 'Upgrades', rows: oct }]),
        category('Red Ambrosia', [{ label: 'Upgrades', rows: red }]),
    ];
    if (!ambrosia.isPurpleUnlocked()) return categories;

    const zodiac = PURPLE_AMBROSIA_UPGRADE_KEYS.map(key => {
        const { maxLevel, costFormula } = purpleAmbrosiaUpgradeData[key];
        return cumulativeRow(`purpleAmbrosia.data.${key}`, purple.getPurpleAmbrosiaUpgradeLevel(key), maxLevel, costFormula);
    });
    const enchantments = keys(ambrosia.ambrosiaUpgradeCalculationCollection).map(key => {
        const { level, maxLevel, cost, type } = ambrosia.getEnchantmentProgress(key);
        return {
            ...cumulativeRow(`ambrosia.data.${key}`, level, maxLevel, cost),
            detail: type === 'freeLevels' ? 'Grants extra module levels while active.' : 'Reduces the Blueberry cost to activate this module.',
        };
    });
    const synthesis = SYNTHESIS_UPGRADE_KEYS.map(key => {
        const { maxLevel, cumulativeCost } = synthesisUpgradeData[key];
        const level = purple.getSynthesisUpgradeLevel(key);
        const current: Record<string, number> = cumulativeCost(level);
        const { purpleAmbrosia, ...other } = cumulativeCost(maxLevel);
        const extra: Record<string, number> = {};
        for (const [currency, amount] of Object.entries(other)) extra[currency] = amount - current[currency];
        return {
            translation: `purpleReactor.synthesis.upgrades.${key}`, level, max: maxLevel,
            cost: purpleAmbrosia - current.purpleAmbrosia, extra,
        };
    });
    const honey = keys(purpleReactorUpgradeData).map(key => {
        const { maxLevel, costFormula } = purpleReactorUpgradeData[key];
        return cumulativeRow(`purpleReactor.upgrades.${key}`, purple.getPurpleReactorUpgradeLevel(key), maxLevel, costFormula);
    });
    return [
        ...categories,
        category('Purple Ambrosia', [
            { label: 'Zodiac upgrades', rows: zodiac },
            { label: 'Enchantments', rows: enchantments },
            { label: 'Synthesis upgrades', rows: synthesis },
        ], api.calculatePurpleAmbrosiaCraftCosts()),
        category('Purple Honey', [{ label: 'Reactor upgrades', rows: honey }]),
    ];
}
