import type { AmbrosiaUpgradeNames } from '../../../types/data-types/hs-gamedata-api-types';
import type { BlueberryLoadout, GameData } from '../../../types/data-types/hs-player-savedata';
import type { PlatonicUpgradeQuote } from '../../../types/hs-game-bridge';
import { AMBROSIA_BLUEBERRY_COSTS } from '../../hs-core/gds/hs-ambrosia-blueberry-costs';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import { HSSettings } from '../../hs-core/settings/hs-settings';
import type { AscensionIncomeSnapshot } from './hs-ascension-income';

const CUBE_TYPES = ['cubes', 'tesseracts', 'hypercubes', 'platonics', 'hepteracts'] as const;
const PAYOUT_KEYS = ['wowCubes', 'wowTesseracts', 'wowHypercubes', 'wowPlatonicCubes', 'wowHepteracts'] as const;
const MIND_DIVISOR = 1_000_000;
const MAX_PAYOUT = 1e300;
const CUBE_MODULES = ['ambrosiaTutorial', 'ambrosiaCubes1', 'ambrosiaQuarkCube1', 'ambrosiaLuckCube1',
    'ambrosiaCubes2', 'ambrosiaCubes3', 'ambrosiaCubes4'] as const;

export const EXALT10_CUBE_LOADOUT = 'platonicExalt10CubeLoadout';
export const EXALT10_COST_CONTROL = 'hs-setting-platonic-exalt10-cost-loadout';

export function readLoadout(data: GameData, slot: unknown): Readonly<BlueberryLoadout> | undefined {
    if (typeof slot !== 'string' || !/^(?:[1-9]|1[0-6])$/.test(slot)) return;
    const tree = data.blueberryLoadouts?.[slot];
    return tree && Object.values(tree).some(level => typeof level === 'number' && level > 0) ? tree : undefined;
}

export function cubeLoadoutHasESR2(data: GameData): boolean {
    const tree = readLoadout(data, HSSettings.getSetting(EXALT10_CUBE_LOADOUT).getValue());
    return (tree?.ambrosiaSingReduction2 ?? 0) > 0;
}

/** Projects the investments the game would write when loading this saved tree. */
export function snapshotForLoadout(api: HSGameDataAPI, data: GameData, tree: Readonly<BlueberryLoadout>): HSGameDataAPI {
    const ambrosiaUpgrades = { ...data.ambrosiaUpgrades };
    let spentBlueberries = 0;
    let spentAmbrosia = 0;
    for (const key of Object.keys(AMBROSIA_BLUEBERRY_COSTS) as AmbrosiaUpgradeNames[]) {
        const config = api.ambrosia.ambrosiaUpgradeCalculationCollection[key];
        const level = Math.min(config.maxLevel, Math.max(0, Math.floor(tree[key] ?? 0)));
        let cost = 0;
        for (let n = 0; n < level; n++) cost += config.costFormula(n, config.costPerLevel);

        const blueberries = level > 0
            ? Math.max(0, AMBROSIA_BLUEBERRY_COSTS[key] - api.ambrosia.getAmbrosiaUpgradeBlueberryCostReduction(key)) : 0;
        ambrosiaUpgrades[key] = { ...ambrosiaUpgrades[key], ambrosiaInvested: cost, blueberriesInvested: blueberries };
        spentBlueberries += blueberries;
        spentAmbrosia += cost;
    }
    return api.createCalculationSnapshot({ ...data, ambrosiaUpgrades, spentBlueberries, ambrosia: data.lifetimeAmbrosia - spentAmbrosia });
}

// A tree switch changes free levels immediately. The game keeps the paid
// level until a rune purchase, even if the new tree changes levels per OOM.
export function ascentCubeFactor(api: HSGameDataAPI, data: GameData): number {
    const paid = data.runeLevels?.[5];
    if (paid == null) return api.rune.getRuneEffects('infiniteAscent').cubeMult;
    const def = api.rune.runes.infiniteAscent;
    if (!def.isUnlocked(data)) return 1;
    const level = (paid + api.rune.getRuneFreeLevels('infiniteAscent')) * def.effectiveLevelMult();
    return (def.effects(level) as { cubeMult: number }).cubeMult;
}

// Anchor absolute rewards to the live payout and model the factors that change when the Ambrosia tree changes.
export function cubeLoadoutLogFactors(api: HSGameDataAPI, data: GameData): number[] {
    const shop = (key: string, effect: string) => Number(api.quarkShop.getShopUpgradeEffects(key, effect));
    const mob = api.ambrosia.getAmbrosiaUpgradeEffects;
    const speed = api.calculateAscensionSpeedMult();
    const aquarius = speed >= 1 ? api.purple.getPurpleAmbrosiaUpgradeEffects('aquarius', 'infiniteTranscriptionExponent') : 0;
    const oneMind = api.goldenQuark.getGQUpgradeEffect('oneMind', 'unlocked') > 0;
    const common = [
        ...CUBE_MODULES.map(key => mob(key).cubes),
        mob('ambrosiaHyperflux').hyperFlux,
        ascentCubeFactor(api, data),
        1 / api.calculateSingularityDebuff('Cubes'),
        shop('seasonPassY', 'globalCubeMult'), shop('seasonPassZ', 'globalCubeMult'), shop('seasonPassInfinity', 'globalCubeMult'),
        shop('shopPanthema', 'cubeMult'), shop('shopCashGrabUltra', 'cubesMult'), shop('shopEXUltra', 'cubeMult'),
    ].reduce((sum, factor) => sum + Math.log(factor), 0)
        + (oneMind ? (1 + aquarius) * Math.log(speed) : 0);

    const effective = api.corruption.getAscensionEffectiveCorruptionLevel();
    const shopFactors = [shop('seasonPass', 'wowCubeMult'), shop('seasonPass', 'wowTesseractMult'),
        shop('seasonPass2', 'wowHypercubeMult'), shop('seasonPass2', 'wowPlatonicMult'), shop('seasonPass3', 'wowHepteractMult')];
    const level = api.corruption.getAscensionCorruptionLevel();
    return CUBE_TYPES.map((cube, index) => {
        if (!api.corruption.isCorruptionCubeUnlocked(level, cube)) return -Infinity;
        const platonic = index < 4 ? 1 + 0.01 * (index + 1) * effective * (data.platonicUpgrades[index + 1] ?? 0) : 1;
        const tesseract = cube === 'tesseracts' ? 1 + 0.05 * (data.cubeUpgrades[38] ?? 0) * Math.min(20, effective) : 1;
        return common + Math.log(api.calculateCubeGainBase(true, cube) as number) + Math.log(platonic * tesseract * shopFactors[index]);
    });
}

export function projectExalt10Payout(
    payout: number, logGainRatio: number, earnedTime: number, secondsPerSecond: number, tau: number,
): AscensionIncomeSnapshot {
    const logPending = Math.log(payout) + logGainRatio * tau;
    const factor = Math.exp(logGainRatio * tau);
    const pending = factor > 0 && Number.isFinite(factor) ? payout * factor : Math.exp(logPending);
    const onAscension = Math.min(MAX_PAYOUT, Math.floor(pending));
    return {
        onAscension: Number.isNaN(onAscension) ? 0 : onAscension,
        perSecond: onAscension > 0 && earnedTime > 0 ? tau * onAscension * secondsPerSecond / earnedTime : 0,
        secondsUntilPayout: target => {
            if (target <= onAscension) return 0;
            if (target > MAX_PAYOUT || !Number.isFinite(logPending) || !(earnedTime > 0 && secondsPerSecond > 0)) return Infinity;
            return Math.max(0, earnedTime * Math.expm1((Math.log(Math.ceil(target)) - logPending) / tau) / secondsPerSecond);
        },
    };
}

export function readExalt10UpgradeProjection(api: HSGameDataAPI, data: GameData, upgrade: number, income: Array<AscensionIncomeSnapshot | null>): {
    income: AscensionIncomeSnapshot[];
    quote: PlatonicUpgradeQuote;
    hepteractCostMultiplier: number;
} | undefined {
    if (!data.singularityChallenges?.barDependence?.enabled || !window.__HS_PATCH_REPORT?.projectedPlatonicUpgradeQuote) return;
    const cubeTree = readLoadout(data, HSSettings.getSetting(EXALT10_CUBE_LOADOUT).getValue());
    const barTree = readLoadout(data, HSSettings.getSetting('platonicExalt10BarLoadout').getValue());
    const costTree = (cubeTree?.ambrosiaSingReduction2 ?? 0) > 0 ? cubeTree
        : readLoadout(data, HSSettings.getSetting('platonicExalt10CostLoadout').getValue());
    const validate = window.__HS_validateBlueberryTree;
    if (!cubeTree || !barTree || !costTree || (validate && [cubeTree, barTree, costTree].some(tree => !validate(tree)))) return;

    const current = api.createCalculationSnapshot(data);
    const cube = snapshotForLoadout(api, data, cubeTree);
    const bar = barTree === cubeTree ? cube : snapshotForLoadout(api, data, barTree);
    const cost = costTree === cubeTree ? cube : costTree === barTree ? bar : snapshotForLoadout(api, data, costTree);
    const quote = window.__HS_getPlatonicUpgradeQuote?.(upgrade, cost.calculateSingularityDebuff('Platonic Costs'));
    if (!quote) return;

    const redRewardPerSecond = bar.ambrosia.calculateAmbrosiaBarIncome()?.redRewardPerSecond ?? 0;
    const speed = bar.goldenQuark.getGQUpgradeEffect('oneMind', 'unlocked') > 0 ? MIND_DIVISOR : bar.calculateAscensionSpeedMult();
    const secondsPerSecond = redRewardPerSecond * 0.05 * speed;
    const tau = current.goldenQuark.getGQUpgradeEffect('platonicTau', 'tauPower');
    const nativePayout = window.__HS_calculateAscensionPayout?.();
    const activeFactors = cubeLoadoutLogFactors(current, data);
    const projectedFactors = cubeLoadoutLogFactors(cube, data);
    return {
        quote,
        hepteractCostMultiplier: cost.calculateSingularityDebuff('Hepteract Costs'),
        income: PAYOUT_KEYS.map((key, index) => projectExalt10Payout(nativePayout?.[key] ?? income[index]?.onAscension ?? 0,
            projectedFactors[index] - activeFactors[index], data.ascensionCounter, secondsPerSecond, tau)),
    };
}
