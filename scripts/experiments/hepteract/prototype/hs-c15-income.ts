import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import type { GameData } from '../../../types/data-types/hs-player-savedata';
import type { C15GameData } from './hs-corruption-production';
import { type Candidate, prepareC15Forges } from './hs-c15-forges';
import { estimateC15Push, prepareC15Control, sampleC15Growth } from './hs-c15-settled';

type ManualControl = {
    start: GameData; entry: C15GameData; hold: C15GameData; beforeScore?: C15GameData; revisit?: C15GameData;
    initial: Parameters<typeof prepareC15Forges>[3];
    farm: { snapshot: GameData; c10: number; rate: number };
    entryPayout: number; exitPayout: number; seconds: number;
};

// Relative factors in Statistics.ts allCubeStatsProduct and hepteractStatsProduct.
// Use the measured farm for fixed factors, including its corruption and lower completions.
function multiplier(api: HSGameDataAPI, data: GameData, includeSpeed: boolean) {
    const ctx = api.createCalculationSnapshot(data);
    let factor = Number(ctx.calculateCubeGainBase(true, 'hepteracts'));
    // P4x4 affects the shared cube multiplier as well as Chronos. Evaluate
    // Hyperflux on the tree in use at each payout, including the control.
    factor *= ctx.ambrosia.getAmbrosiaUpgradeEffects('ambrosiaHyperflux').hyperFlux;
    for (const reward of ['cube1','cube2','cube3','cube4','cube5'] as const) {
        factor *= ctx.calculateChallenge15Reward(reward);
    }
    const omega = data.platonicUpgrades[15];
    factor *= 1.01 ** (omega * data.challengecompletions[9]) * (1 + (data.cubeUpgrades[66] ?? 0) * (1 - omega));
    const oneMind = ctx.goldenQuark.getGQUpgradeEffect('oneMind','unlocked') > 0;
    // At entry the ordinary timer already accumulated. One Mind evaluates speed at payout.
    if (oneMind || includeSpeed) {
        const speed = ctx.calculateAscensionSpeedMult();
        const extra = oneMind && speed >= 1
            ? ctx.purple.getPurpleAmbrosiaUpgradeEffects('aquarius','infiniteTranscriptionExponent') : 0;
        factor *= speed ** (1 + extra);
    }
    return factor;
}

export function prepareManualC15(api: HSGameDataAPI, base: ManualControl, horizon: number) {
    if (!(Number.isFinite(horizon) && horizon > base.seconds)) throw new Error('Choose a horizon longer than the push.');
    const craft = prepareC15Forges(api,base.start,base.entry,base.initial);
    let control: ReturnType<typeof prepareC15Control> | undefined;
    function score(entry: C15GameData) {
        if (!control) {
            try { return estimateC15Push(api,entry); }
            catch (err) {
                if (!(err instanceof Error && err.message.includes('no-purchase control'))) throw err;
                control = prepareC15Control(api,base.entry,{hold:sampleC15Growth(base.hold,base.beforeScore),
                    revisit:base.revisit && sampleC15Growth(base.revisit)});
            }
        }
        return estimateC15Push(api,entry,control);
    }
    const reference = score(base.entry);
    if (!reference.converged) throw new Error('Manual control did not converge.');
    const farm = base.farm.snapshot;
    const farmFactor = multiplier(api,{...farm,challenge15Exponent:reference.record},true);
    // The control records only whole rune purchases. Estimate the expected
    // level change over the unknown progress to the next purchase. Do not
    // remove inherited levels or credit levels superseded by ordinary farming.
    const farmApi = api.createCalculationSnapshot(farm);
    const ascent = farmApi.rune.getRuneEffects('infiniteAscent').cubeMult;
    const perDecade = farmApi.rune.getLevelsPerOOM('infiniteAscent');
    const before = base.entry.runeLevels?.[5] ?? 0;
    const after = base.hold.runeLevels?.[5] ?? 0;
    const growing = base.beforeScore && after > before && farm.runeLevels?.[5] === after;
    function ascentChange(delta: number) {
        if (!growing) return 0;
        return Math.max(before - after, delta * perDecade);
    }
    const startFactor = multiplier(api,base.start,false);
    const remaining = horizon - base.seconds;
    const baselineIncome = base.entryPayout + base.exitPayout + remaining * base.farm.rate;
    return (plan: Candidate) => {
        const purchase = craft(plan);
        const { entry, spent, steps } = purchase;
        const prediction = steps.length ? score(entry) : reference;
        if (!prediction.converged) throw new Error('Unsettled C15 prediction. Verify natively.');
        const result = { ...purchase, prediction };
        if (!(base.farm.c10 > 0 && base.farm.rate > 0 && farmFactor > 0)
            || (base.entryPayout > 0 && !(startFactor > 0)) || base.exitPayout !== 0)
            return { ...result, income: null };
        const revised = { hepteracts:entry.hepteracts, platonicUpgrades:entry.platonicUpgrades };
        const factor = multiplier(api,{...farm,...revised,challenge15Exponent:prediction.record},true);
        const entryFactor = multiplier(api,{...base.start,...revised},false);
        const ascentLevels = ascentChange(prediction.ascentLogChange);
        const rate = base.farm.rate * (factor / farmFactor) * (1 + ascentLevels / (100 * ascent));
        const payout = base.entryPayout > 0 ? base.entryPayout * (entryFactor / startFactor) : 0;
        // Cancel shared payouts before subtracting small costs.
        const gain = (payout-base.entryPayout) - spent + remaining * (rate-base.farm.rate);
        if (!Number.isFinite(gain) || !Number.isFinite(baselineIncome+gain)) throw new Error('Income outside numeric range.');
        // A sensitivity check for close choices, not a statistical confidence interval.
        const oneLevelIncome = growing ? remaining * rate / (100 * ascent + ascentLevels) : 0;
        return { ...result, income:{ rate, ascentLevels, oneLevelIncome, payout, gain, projected:baselineIncome+gain, baselineIncome } };
    };
}
