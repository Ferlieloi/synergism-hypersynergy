import type { GameData } from '../../../types/data-types/hs-player-savedata';
import { HSGameDataAPI, type HSGameCalculationContext } from '../../hs-core/gds/hs-gamedata-api';
import { HSModuleRegistry } from '../../hs-core/module/hs-module-registry';
import { HSSettings } from '../../hs-core/settings/hs-settings';
import { HSAmbrosiaAutoLoadout } from '../hs-ambrosia/hs-ambrosia-auto-loadout';
import type { HSSingReducerSwap } from '../hs-ambrosia/hs-ambrosia-temporary-tree';
import { spendingResearch } from './hs-hepteract-advice';
import { cubeLoadoutLogFactors, projectExalt10Payout, readLoadout, snapshotForLoadout } from './hs-exalt10-upgrade-projection';

// The most singularity reducers the ambrosia tree gives (reducer 1 or reducer 2, 2 levels each)
const MOST_TREE_REDUCERS = 2;
/** The hepteract cost multiplier with another ambrosia tree (#readCostMultiplier). */
export type CostMultiplierWith = (addedReducers: number, talismanLevel?: number) => number;

function reducerOptions() {
    const reducers = HSSettings.getSetting('hepteractDistributorUseReducers').getValue() === true;
    const talisman = reducers && HSSettings.getSetting('hepteractDistributorTalismanAlone').getValue() === true;
    return { reducers, talisman };
}

export function planReducers(costMultiplierWith: CostMultiplierWith, notes?: string[], options = reducerOptions()) {
    const plainCostMultiplier = costMultiplierWith(0);
    let reducerSwap: HSSingReducerSwap | undefined;
    if (options.reducers) {
        const reducersHelp = costMultiplierWith(MOST_TREE_REDUCERS) < plainCostMultiplier;
        const talismanHelps = costMultiplierWith(0, Infinity) < plainCostMultiplier;
        const talismanAlone = talismanHelps && options.talisman;
        if (reducersHelp || talismanAlone) {
            const reducers = HSModuleRegistry.getModule('HSAmbrosia')
                ?.prepareSingReducerSwap({ reducers: reducersHelp, raiseTalisman: talismanHelps, talismanAlone })
                ?? { note: 'Singularity reducers not used: the mod\'s ambrosia module is not loaded.' };
            if (reducers.stop && notes) throw new Error(reducers.stop);
            if (reducers.note) notes?.push(reducers.note);
            const withSwap = reducers.swap ? costMultiplierWith(reducers.swap.added, reducers.swap.talismanLevel) : plainCostMultiplier;
            if (withSwap < plainCostMultiplier) {
                reducerSwap = reducers.swap;
            }
        }
    }
    return { plainCostMultiplier, reducerSwap };
}

export function plannerTrees(p: GameData) {
    const cube = readLoadout(p, HSAmbrosiaAutoLoadout.getAscensionLoadout());
    const bar = p.singularityChallenges.barDependence.enabled
        ? readLoadout(p, HSSettings.getSetting('platonicExalt10BarLoadout').getValue()) : undefined;
    return { cube, bar, ...reducerOptions() };
}

export function treePrices(api: HSGameDataAPI) {
    return { forge: api.calculateSingularityDebuff('Hepteract Costs'), platonic: api.calculateSingularityDebuff('Platonic Costs') };
}

// Only the projected investment data crosses the worker boundary. The original
// player's wallet, timers and reactor remain authoritative on all three trees.
export function plannerProjection(api: HSGameDataAPI, p: GameData, trees: ReturnType<typeof plannerTrees>,
    pending: number, hsPendingPlatonic?: number, context?: HSGameCalculationContext,
    { post = false, checkSavings = false }: { post?: boolean; checkSavings?: boolean } = {}) {
    // Match the worker's page and bell totals for both the cube ratio and EX10 idle bars.
    const current = context ? HSGameDataAPI.fromCalculationContext(p, context) : api.createCalculationSnapshot(p);
    const project = (tree: typeof trees.cube) => tree && window.__HS_validateBlueberryTree?.(tree)
        ? snapshotForLoadout(current, p, tree) : current;
    const cube = project(trees.cube);
    const bar = project(trees.bar);
    const researches = spendingResearch(p, post, current.quarkShop.getShopLevel('shopHorseShoe'));
    const spending = researches === p.researches ? p : { ...p, researches };
    const pricing = spending === p ? current : current.createCalculationSnapshot(spending);
    const live = treePrices(pricing);
    const cost: CostMultiplierWith = (added, talisman) => pricing.calculateSingularityDebuff(
        'Hepteract Costs', added ? Math.max(0, p.singularityCount - added) : -1, talisman);
    const { reducerSwap } = planReducers(cost, undefined, trees);
    const quote = (swap: HSSingReducerSwap) => treePrices(snapshotForLoadout(pricing, spending, swap.tree));
    const discount = reducerSwap && quote(reducerSwap);
    const cheaper = discount && discount.forge < live.forge && discount.platonic <= live.platonic;
    const prices = cheaper ? discount : live;
    // Probe disabled options only for the visible Auto-buy hint. Never pass
    // this hypothetical swap to the order or its prices to the worker.
    let alternative: { prices: ReturnType<typeof treePrices>; added: number } | undefined;
    if (checkSavings && !reducerSwap && !trees.talisman) {
        try {
            const probe = planReducers(cost, undefined, { reducers: true, talisman: true }).reducerSwap;
            if (probe) alternative = { prices: quote(probe), added: probe.added };
        } catch {
            // A failed optional loadout check must not interrupt normal pricing.
        }
    }
    // Both payouts use the Ascension tree, before opening cubes or loading a spending tree.
    if ((pending || hsPendingPlatonic) && cube !== current) {
        const next = cubeLoadoutLogFactors(cube, p);
        const before = cubeLoadoutLogFactors(current, p);
        const tau = current.goldenQuark.getGQUpgradeEffect('platonicTau', 'tauPower');
        const reward = (value: number, index: 3 | 4) => {
            const gain = next[index] - before[index];
            if (Number.isFinite(gain)) return projectExalt10Payout(value, gain, 0, 0, tau).onAscension;
        };
        if (pending) pending = reward(pending, 4) ?? pending;
        if (hsPendingPlatonic) hsPendingPlatonic = reward(hsPendingPlatonic, 3);
    }
    const { ambrosiaUpgrades, ambrosia, spentBlueberries } = cube.getGameData()!;
    const barIncome = p.singularityChallenges.barDependence.enabled && bar !== cube
        ? bar.ambrosia.calculateBarChargingIncome() : null;
    // Swapping clears unfinished bars. Price the progress that could have
    // become red rewards on the current farm, without touching reactor stock.
    let hsBarLoss = 0;
    if (barIncome && barIncome.redFillsPerSecond > 0 && cube !== current &&
        (Object.keys(ambrosiaUpgrades) as (keyof typeof ambrosiaUpgrades)[]).some(k =>
            ambrosiaUpgrades[k]?.ambrosiaInvested !== p.ambrosiaUpgrades[k]?.ambrosiaInvested)) {
        const red = bar.ambrosia.calculateRequiredRedAmbrosiaTime();
        const purple = bar.ambrosia.calculatePurpleHoneyConversionFactor();
        const luck = bar.purple.calculatePurpleHoneyLuck() * purple / bar.ambrosia.calculatePurpleHoneyConversionFactor(true);
        const fills = p.redAmbrosiaTime / red + (p.purpleHoneyProgress ?? 0) / purple * (1 - 2 ** (-luck / 100));
        if (Number.isFinite(fills) && fills > 0) hsBarLoss = fills / barIncome.redFillsPerSecond;
    }
    return {
        pending, swap: cheaper ? reducerSwap : undefined, alternative,
        fields: {
            ambrosiaUpgrades, ambrosia, spentBlueberries,
            ...(hsPendingPlatonic != null && Number.isFinite(hsPendingPlatonic) && hsPendingPlatonic >= 0 ? { hsPendingPlatonic } : {}),
            hsSpendingPrices: prices, hsBarLoss, hsBarTree: barIncome ? bar.getGameData()?.ambrosiaUpgrades : undefined,
            hsBarRates: barIncome ? { redRewardPerSecond: barIncome.redRewardPerSecond, blueRewardPerSecond: barIncome.blueRewardPerSecond } : undefined,
        },
    };
}
