import { farmingMode } from '../hs-hepteracts/hs-hepteract-exalt.cjs';
import type { HSGameDataAPI } from '../../hs-core/gds/hs-gamedata-api';
import type { GameData } from '../../../types/data-types/hs-player-savedata';
import type { C15GameData } from './hs-corruption-production';
import { farmPayout, forecastFarm, outgoingCount } from './hs-c15-farm';
import { type Candidate, prepareC15Forges } from './hs-c15-forges';
import { estimateC15Push, prepareC15Control, sampleC15Growth } from './hs-c15-settled';

export type ManualControl = {
    start: GameData; entry: C15GameData; hold: C15GameData; beforeScore?: C15GameData; revisit?: C15GameData;
    initial: Parameters<typeof prepareC15Forges>[3];
    farm?: { snapshot: GameData; c10: number; rate: number };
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
    const farm = base.farm?.snapshot ?? base.hold;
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
    const baselineIncome = base.entryPayout + base.exitPayout + remaining * (base.farm?.rate ?? 0);
    return (plan: Candidate) => {
        const purchase = craft(plan);
        const { entry, spent, steps } = purchase;
        const prediction = steps.length ? score(entry) : reference;
        if (!prediction.converged) throw new Error('Unsettled C15 prediction. Verify natively.');
        const result = { ...purchase, prediction };
        if (!base.farm || !(base.farm.c10 > 0 && base.farm.rate > 0 && farmFactor > 0)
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

type Evaluation = ReturnType<ReturnType<typeof prepareManualC15>>;

/** One push followed by one actively rebuilt farm. The manual purchase
 * uses the pre-push wallet. Both branches pay the outgoing ascension once. */
export async function prepareActiveIncome(api: HSGameDataAPI, base: ManualControl, horizon: number) {
    const seconds = horizon - base.seconds;
    if (!Number.isFinite(seconds) || seconds < 60) throw new Error('Leave at least 60 seconds after C15.');
    if (base.exitPayout !== 0) throw new Error('Expected a no-buy control with zero C15 exit payout.');
    if (!farmingMode(base.start)) throw new Error('Use a hepteract farm in an ordinary run or EX1–EX10.');

    const hold = prepareManualC15(api,base,horizon)({});
    let sample: GameData | undefined;
    async function project(candidate: Evaluation) {
        const { entry, prediction, remaining, spent } = candidate;
        const revised = { hepteracts:entry.hepteracts, platonicUpgrades:entry.platonicUpgrades };
        const outgoing = {...base.start,...revised,wowAbyssals:remaining};
        const payout = farmPayout(api,outgoing);
        const before = api.createCalculationSnapshot(outgoing);
        before._updateGameData(outgoing);
        // Chronos can change the number of ascensions credited on entry
        // by orders of magnitude. The next reset is counted by forecastFarm.
        const ascensionCount = outgoing.ascensionCount + outgoingCount(before,outgoing);
        // hold was sampled immediately before exiting C15. Preserve the
        // corruption fields until the native exit count is priced. Restore
        // the saved farming policy that the push temporarily disabled.
        const state = {...base.hold,...revised,ascensionCount,challenge15Exponent:prediction.record,
            challengecompletions:[...prediction.completions.slice(0,11),...base.hold.challengecompletions.slice(11)],
            wowAbyssals:Math.min(1e300,remaining+payout),
            currentChallenge:{ascension:0,transcension:0,reincarnation:0},
            ants:{...base.hold.ants,toggles:base.start.ants.toggles}};
        // With no C10 clear the C15 timer survives. Chronos changes the
        // speed during the push, but cannot reprice time before the purchase.
        if (!prediction.completions[10] && candidate.steps.length) {
            const carry = base.start.challengecompletions[10] ? 0 : base.start.ascensionCounter;
            const speed = api.createCalculationSnapshot(base.hold).calculateAscensionSpeedMult();
            const updated = api.createCalculationSnapshot({...base.hold,...revised}).calculateAscensionSpeedMult();
            if (speed>0 && !before.goldenQuark.getGQUpgradeEffect('oneMind','unlocked'))
                state.ascensionCounter = carry+(base.hold.ascensionCounter-carry)*updated/speed;
        }
        const farm = await forecastFarm(api,state,seconds,undefined,{
            onFarm:!candidate.steps.length ? snapshot=>{sample=snapshot;} : undefined
        });
        return {payout,farm,spent,ascensionCount};
    }

    // Price the entire first pass at the active control level. This also
    // works when saved automation never enters C10 and the passive rate is zero.
    const control = await project(hold);
    if (!sample || !control.farm.payout) throw new Error('No comparable active farm payout.');
    const solve = prepareManualC15(api,{...base,entryPayout:control.payout,
        farm:{snapshot:sample,rate:control.farm.rate,c10:control.farm.completions[9]}},horizon);
    const evaluate = async (candidate: Evaluation) => {
        const plan = candidate.steps.length ? await project(candidate) : control;
        const gain = (plan.payout-control.payout) + (plan.farm.payout-control.farm.payout) - plan.spent;
        if (!Number.isFinite(gain)) throw new Error('Non-finite active farm gain.');
        return { gain, entryPayout:plan.payout, entryAscensionCount:plan.ascensionCount, farm:plan.farm, holdLevel:control.farm.level,
            holdFarmPayout:control.farm.payout, holdEntryPayout:control.payout };
    };
    return {solve,evaluate};
}
