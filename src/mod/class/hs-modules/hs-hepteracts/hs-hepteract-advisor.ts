import { farmingMode, risksAutoOmega } from './hs-hepteract-exalt.cjs';
import { bonusSnapshot } from './hs-hepteract-bonuses';
import { workerOptions } from './hs-hepteract-workers.cjs';
import type { GameData } from '../../../types/data-types/hs-player-savedata';
import type { PlatonicUpgradeQuote } from '../../../types/hs-game-bridge';
import source from 'hs-hepteract-worker-source';
import { HSGlobal } from '../../hs-core/hs-global';
import { HSTooltip } from '../../hs-core/hs-tooltip';
import { HSLogger } from '../../hs-core/hs-logger';
import { HSModuleRegistry } from '../../hs-core/module/hs-module-registry';
import { HSSettings } from '../../hs-core/settings/hs-settings';
import { getRuneEXP } from '../../hs-core/gds/hs-gamedata-utils';
import { challenge15Rewards } from '../../hs-core/gds/hs-gamedata-tables';
import { HSUtils } from '../../hs-utils/hs-utils';
import { escapeLogText } from '../../hs-utils/hs-escape';
import { snapshotCorruptionData } from '../hs-corruption-predictor/hs-corruption-snapshot';
import { OPENABLE_CUBES, cubeDigitGain, cubeSurplus, platonicOpeningThreshold, smartCubeCount } from './hs-cube-reserve';
import { formatDuration } from './hs-ascension-income';
import { plannerProjection, plannerTrees, treePrices } from './hs-hepteract-loadouts';
import { dailyResetDelay, reducerHelps, spendingHint, adviceStamp, adviceTransition, forgeLabel, purchaseLines, targetReached, warnCubeOpening, autoUpgradeShortfall,
    craftBatches, warpSafeBatches, executableOrder, immediateOrder, sameBank, purchaseTotals, type CraftBatch,
    remainingChallenges, c13Recovery, HSPlatonicShortage, type AdviceAction, type AdviceMessage, type ChallengeVisit, type PurchaseStep } from './hs-hepteract-advice';

// Daily conversion follows the game's monotonic clock. Bell expiries
// and the advisory countdown use wall time instead.
const dailyClock = (timing = window.__HS_getQuarkEventTiming?.()) =>
    Number.isFinite(timing?.now) ? timing!.now : Date.now();

const amount = (n: number) => n >= 1e6 ? n.toExponential(3).replace('e+', 'e') : Math.floor(n).toLocaleString();
const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
};
function pushAdvice(afterReset = false) {
    const when = afterReset ? 'Push C15 after resetting' : 'Push C15';
    if (HSGlobal.exposedPlayer?.singularityChallenges?.limitedAscensions?.enabled)
        return when + ' · Skip C10 to save an ascension';
    return when + (afterReset ? '.' : '');
}

// A target is the total after the visit, including existing clears.
function visitTarget({id, target}: ChallengeVisit['targets'][number]) {
    return 'C' + id + ' to ' + target;
}

function visitSummary(visit: ChallengeVisit) {
    return visit.targets.map(visitTarget).join(' → ');
}

function showVisit(box: HTMLElement, visit: ChallengeVisit, push: boolean, afterReset = false) {
    box.append(node('strong', (afterReset ? 'After ascending · ' : '') + visitSummary(visit)));
    const onlyC13 = visit.targets.length === 1 && visit.targets[0].id === 13;
    const hint = visit.instant ? (onlyC13 ? '' : 'Retry C10') : 'Re-enter C10 after each clear';
    const timing = '~' + formatDuration(visit.seconds);
    const farm = push ? '' : 'Then farm at corruption ' + visit.level;
    box.append(node('small', [hint, timing, farm].filter(Boolean).join(' · ')));
    if (visit.targets.some(t => t.id === 13)) {
        box.append(node('small', c13Recovery(HSGlobal.exposedPlayer?.highestSingularityCount ?? 0)));
    }
}

function purchases(rows: CraftBatch[]) {
    const list = node('div');
    list.className = 'hs-hept-purchases';
    for (const [name, units] of purchaseTotals(rows)) {
        const item = node('span', (name === 'Accelerator Boost' ? 'Accel. Boost' : name) + ' ');
        item.append(node('b', units ? '×' + amount(units) : 'Expand'));
        list.append(item);
    }
    return list;
}

function appendOrder(box: HTMLElement, steps: PurchaseStep[], projected = false, scroll?: number) {
    const details = node('details');
    const summary = node('summary');
    const count = steps.length + (steps.length === 1 ? ' step' : ' steps');
    summary.append(node('b', projected ? 'Projected purchases' : 'Purchase order'), node('span', count));
    const list = node('ol');
    details.append(summary, list);
    box.append(details, purchases(craftBatches(steps)));
    if (scroll != null) details.open = true;
    details.addEventListener('toggle', () => {
        if (details.open && !list.childElementCount) {
            for (const line of purchaseLines(steps)) list.append(node('li', line));
            list.scrollTop = scroll ?? 0;
        }
    });
}

/**
 * Class: HSHepteractAdvisor
 * IsExplicitHSModule: No
 * Description: Hepteract advice and optional buying after a confirmed manual ascension.
 * Author: XxMolkxX
 */
export class HSHepteractAdvisor {
    readonly panel = node('section');
    readonly #toggle = node('button', 'Start optimiser');
    readonly #refresh = node('button', 'Recalculate');
    readonly #playstyle = node('select');
    readonly #playstyleLabel = node('label', 'Playstyle');
    readonly #workers = node('select');
    readonly #workerLabel = node('label', 'Workers');
    readonly #status = node('span');
    readonly #activity = node('span');
    readonly #progress = node('div');
    readonly #auto = node('input');
    readonly #lastDay = node('input');
    readonly #dayLabel = node('label');
    #lastDayUntil?: number;
    #orderUntil?: number;
    #quotedMidnight?: number;
    readonly #autoLabel = node('span', ' Auto-buy + Smart open');
    #openThisOrder = false;
    readonly #receipt = node('div');
    readonly #bank = node('div');
    readonly #tips = node('span');
    readonly #priceHint = node('button', '⚠︎');
    readonly #decision = node('div');
    readonly #eta = node('small');
    #forecast?: Worker;
    #visible = false;
    #timingBusy = false;
    #estimatedAt?: { time: number; bank: number };
    #pendingOrder?: number;
    #swap?: ReturnType<typeof plannerProjection>['swap'];
    #resume?: () => void;
    #buying = false;
    #boughtThisRun: false | 'settled' | 'followUp' = false;
    readonly #quote = node('div');
    readonly #previous = node('div');
    readonly #checklist = node('div');
    #route?: { visit: ChallengeVisit; push: boolean; level?: number; started: boolean }
        | { c9Level: number; started: boolean };
    readonly #farm = node('div');
    readonly #time = node('strong');
    readonly #preview = node('details');
    #thread?: Worker;
    #url?: string;
    #timer?: number;
    #epoch = 0;
    #save = '';
    #post = false;
    #saveOnly = false;
    #last?: ReturnType<typeof adviceStamp>;
    #target?: Extract<AdviceMessage, {stage:'timing'}>;
    #lastSent = 0;
    #bonusKey?: string;
    #eventClockOffset = 0;
    #checkBonusAt = 0;
    #timingFrom = 0;
    #resetQuote?: { prices: ReturnType<typeof treePrices>; day?: number };
    #banked = 0;
    #pending = 0;
    #previewStock?: number;
    #openingThreshold?: number;
    #finalPenalty?: number;

    constructor(private readonly execute: (rows: CraftBatch[], price: number, valid: () => boolean,
        bought: (row: CraftBatch) => void) => Promise<void>, showReducerSetting: () => void) {
        this.panel.id = 'hs-hept-advisor';
        this.#toggle.type = this.#refresh.type = 'button';
        this.#toggle.onclick = () => this.#timer === undefined ? this.#start() : this.stop();
        this.#refresh.onclick = () => { this.#pause('Recalculating…'); this.#check(); };
        const label = node('label');
        this.#auto.type = 'checkbox';
        this.#auto.id = 'hs-hept-auto-buy';
        label.append(this.#auto, this.#autoLabel);
        const autoControls = node('span');
        autoControls.className = 'hs-hept-auto-controls';
        this.#priceHint.className = 'hs-hept-price-hint';
        this.#priceHint.type = 'button';
        this.#priceHint.hidden = true;
        this.#priceHint.onclick = showReducerSetting;
        autoControls.append(label, this.#priceHint);
        this.#auto.onchange = () => {
            this.#auto.blur(); // Synergism ignores Shift+A while an input has focus.
            this.#showCubeControl();
            this.#pause('Updating…');
            this.#check();
        };
        this.#lastDay.type = 'checkbox';
        this.#lastDay.id = 'hs-hept-last-day';
        this.#dayLabel.hidden = true;
        this.#dayLabel.append(this.#lastDay, 'Last ascension of the day');
        this.#lastDay.onchange = () => {
            this.#lastDay.blur();
            this.#lastDayUntil = undefined;
            if (HSGlobal.exposedPlayer?.challengecompletions[10]) this.#pause('Updating…');
            this.#check();
        };
        const bar = node('div');
        bar.className = 'hs-hept-tools';
        const infrequent = HSSettings.getSetting('hepteractOptimiserInfrequent');
        this.#playstyle.id = 'hs-hept-playstyle';
        this.#playstyle.add(new Option('Active', 'active'));
        this.#playstyle.add(new Option('Inactive', 'inactive'));
        this.#playstyle.value = infrequent.isEnabled() ? 'inactive' : 'active';
        this.#playstyleLabel.hidden = true;
        this.#playstyleLabel.title = 'Active favours prompt reinvestment. Inactive compares longer runs between ascensions.';
        this.#playstyleLabel.append(this.#playstyle);
        this.#playstyle.onchange = () => {
            this.#playstyle.blur();
            if (this.hasActiveOrder) {
                this.#playstyle.value = infrequent.isEnabled() ? 'inactive' : 'active';
                return;
            }
            if (this.#playstyle.value === 'inactive') infrequent.enable();
            else infrequent.disable();
            this.#pause('Recalculating…');
            this.#check();
        };
        const setting = HSSettings.getSetting('hepteractOptimiserWorkers');
        const { maximum, automatic, selected } = workerOptions(navigator, setting.getValue());
        this.#workers.id = 'hs-hept-workers';
        this.#workers.add(new Option(`Auto (${automatic})`, '0'));
        for (let i = 2; i <= maximum; i++) this.#workers.add(new Option(String(i), String(i)));
        this.#workers.value = String(selected);
        this.#workers.onchange = () => {
            this.#workers.blur();
            setting.setValue(Number(this.#workers.value));
        };
        this.#workerLabel.title = 'Auto uses your device’s reported capacity. Fewer workers leave more CPU for the game.';
        this.#workerLabel.append(this.#workers);
        bar.append(this.#toggle, this.#playstyleLabel, autoControls, this.#dayLabel, this.#workerLabel, this.#refresh);
        this.#status.setAttribute('role', 'status');
        this.#activity.className = 'hs-hept-activity';
        this.#progress.className = 'hs-hept-progress';
        this.#progress.setAttribute('role', 'status');
        this.#bank.className = 'hs-hept-bank';
        this.#receipt.className = 'hs-hept-receipt';
        this.#refresh.title = 'Refresh estimates using your configured loadouts';
        this.#preview.hidden = true;
        const summary = node('div');
        summary.className = 'hs-hept-summary';
        this.#tips.className = 'hs-hept-tips';
        this.#tips.tabIndex = 0;
        summary.append(this.#status, this.#decision, this.#tips, this.#eta, this.#bank, this.#activity);
        this.#eta.className = 'hs-hept-eta';
        this.#eta.title = 'Assumes active play in both modes, using the sheet strategy and frequent ascensions. PU20 excludes the final rune offerings.';
        // The panel has display: contents. Observe its visible toolbar.
        new IntersectionObserver(([entry]) => {
            this.#visible = entry.isIntersecting;
            if (!this.#visible) this.#stopForecast();
        }).observe(bar);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.#stopForecast();
        });
        const plan = node('div');
        plan.className = 'hs-hept-plan';
        plan.append(this.#quote, this.#checklist, this.#previous, this.#farm, this.#preview);
        const body = node('div');
        body.className = 'hs-hept-body';
        body.append(plan, this.#receipt);
        this.panel.append(bar, summary, body);
        this.stop();
    }

    #start() {
        this.#toggle.textContent = 'Stop optimiser';
        const disabled = HSGlobal.exposedPlayer?.singularityChallenges.limitedTime.enabled ? 'Advice only in EX7'
            : (HSGlobal.exposedPlayer?.highestSingularityCount ?? 0) < 1 ? 'Auto-buy from S1'
            : !window.__HS_PATCH_REPORT?.manualAscension || !window.__HS_runManualAscension ? 'Auto-buy needs the game patch'
            : undefined;
        const unavailable = this.#openingUnavailable();
        this.#autoLabel.textContent = disabled ? ' ' + disabled
            : unavailable ? ' Auto-buy (Smart open unavailable)' : ' Auto-buy + Smart open';
        this.#auto.parentElement!.title = disabled ? disabled + '.'
            : 'Use the full wallet after Ascend or Shift+A. ' + (unavailable ||
                this.#openingScope()
                + 'Keep each balance’s digits for Ambrosia and save toward the next digit when opening adds little.')
                + ' Shares the Ratios reducer options. Swapping resets bar progress. Pauses Auto Challenge for crafting ascensions.';
        this.#auto.disabled = !!disabled;
        this.#refresh.hidden = false;
        this.#workerLabel.hidden = true;
        this.#timer = window.setInterval(() => this.#check(), 250);
        if (window.__HS_PATCH_REPORT?.challengeCubeOpening) window.__HS_openChallengeCubes = this.#challengeReset;
        if (window.__HS_PATCH_REPORT?.autoAscendCubeOpening) window.__HS_openAutoAscendCubes = this.#automaticReset;
        this.#showCubeControl();
        this.#check();
    }

    get autoBuy() {
        return this.#timer !== undefined && this.#auto.checked && !this.#auto.disabled
            && !HSGlobal.exposedPlayer?.singularityChallenges.limitedTime.enabled;
    }

    get hasActiveOrder() {
        return this.#pendingOrder !== undefined || this.#buying;
    }

    #openingUnavailable() {
        if ((HSGlobal.exposedPlayer?.highestSingularityCount ?? 0) < 10) return 'Smart open requires S10.';
        if (OPENABLE_CUBES.some(k => typeof window.__HS_cubeOpeners?.[k]?.open !== 'function'))
            return 'Smart open requires the updated game patch.';
    }

    get manageCubes() {
        return this.autoBuy && !this.#openingUnavailable();
    }

    #openingScope() {
        if (window.__HS_PATCH_REPORT?.autoAscendCubeOpening) return 'Smart open on Ascend with C10, Auto Ascend and C11–15 resets. ';
        if (window.__HS_PATCH_REPORT?.challengeCubeOpening) return 'Smart open on Ascend with C10 and C11–15 resets. Update the patch for Auto Ascend. ';
        return 'Smart open on manual Ascend with C10 only. Update the patch for Auto Ascend and C11–15. ';
    }

    #showCubeControl() {
        document.querySelectorAll('.hs-smart-open').forEach(el => el.remove());
        if (!this.manageCubes) return;
        for (const input of document.querySelectorAll<HTMLInputElement>('.autoOpensBtn > .autoOpensInput')) {
            const badge = node('button');
            badge.type = 'button';
            badge.className = 'hs-smart-open';
            badge.append(node('span', 'HS'), 'Smart open');
            badge.title = 'HyperSynergism · ' + this.#openingScope() + 'Click to edit the saved game percentage.';
            badge.onclick = () => input.focus();
            input.after(badge);
        }
    }

    // A second reward can arrive between polls. Release the previous pause
    // before the Distributor reads Auto Challenge for the new reward.
    prepareManualReward() {
        const p = this.#sessionPlayer();
        if (!p || p.currentChallenge.ascension || !(p.challengecompletions[10] > 0)) return false;
        if (this.#pendingOrder !== undefined) this.skipped('Replaced by a new manual reward.');
        return true;
    }

    // Only the trusted manual reset hook can arm a single actual-wallet reply.
    // The periodic observer never arms purchases, even when it detects a reset.
    afterManualAscension(arm = false, resume?: () => void, reward = arm) {
        this.#forgetRoute();
        this.#boughtThisRun = false;
        // A very fast player can complete C10 and reset between polls.
        // Force a fresh settlement even if the previous stamp missed C10.
        const lastDay = reward && this.#lastDay.checked;
        if (arm || lastDay) this.#last = undefined;
        if (this.#timer !== undefined) this.#check(arm, lastDay);
        if (lastDay) {
            this.#lastDay.checked = false;
            this.#lastDayUntil = undefined;
        }
        if (arm && this.autoBuy && this.#saveOnly) {
            this.#openThisOrder = this.manageCubes;
            try {
                const opening = this.#openSurplus();
                this.#result('Saved hepteracts', opening?.detail ?? '', [], opening?.interrupted);
            } finally {
                this.#openThisOrder = false;
                resume?.();
            }
        } else if (arm && this.autoBuy && this.#thread && this.#last && !this.#last.cleared) {
            this.#pendingOrder = this.#epoch;
            this.#lastDay.disabled = true;
            this.#playstyle.disabled = true;
            this.#openThisOrder = this.manageCubes;
            this.#resume = resume;
            this.#refresh.disabled = true;
            // Ascending normally switches away from the Distributor.
            this.#progress.textContent = 'Hepteract Auto-buy · Calculating…';
            document.body.append(this.#progress);
        } else {
            resume?.();
            if (arm) this.skipped(this.#status.textContent || 'No banked payout.');
        }
    }

    #saveKey(p: GameData, mode: string) {
        return [mode, HSModuleRegistry.getModule('HSGameData')?.saveImportRevision, p.firstPlayed,
            p.singularityCount, p.highestSingularityCount].join('/');
    }

    // A reset can arrive before the first poll after a save import.
    #sessionPlayer() {
        if (!this.autoBuy) return;
        const p = HSGlobal.exposedPlayer;
        const mode = p && farmingMode(p);
        if (!p || !mode || this.#save !== this.#saveKey(p, mode)
            || !HSUtils.isGameLoaded() || HSUtils.isOfflinePopupOpen() || risksAutoOmega(p)
            || !HSSettings.getSetting('enableHepteractDistributor').isEnabled()
            || HSSettings.getSetting('hepteractDistributorOnAscension').isEnabled()
            || HSModuleRegistry.getModule('HSAutosing')?.isAutosingActive()) return;
        return p;
    }

    get manualChallengeOpening() {
        if (window.__HS_deferCubeOpening !== undefined && window.__HS_openChallengeCubes === this.#challengeReset
            && this.manageCubes && this.#sessionPlayer()) return this.#challengeReset;
    }

    // Called synchronously in place of the four native percentage openings.
    // Entry can precede currentChallenge being set, and exit can follow its removal.
    readonly #challengeReset = () => this.#resetCubes(true);
    readonly #automaticReset = () => this.#resetCubes(false);

    #resetCubes(challenge: boolean) {
        let claimed = false;
        try {
            const p = this.#sessionPlayer();
            if (!p || !this.manageCubes) return false;
            if (challenge) this.#pause('Paused during the ascension challenge.');
            else if (this.hasActiveOrder) this.#pause('Auto Ascend interrupted the order.');
            claimed = true;
            this.#openCubes(p);
        } catch (e) {
            // Never replay the game's percentages on top of a partial opening.
            HSLogger.warn('Smart open interrupted. ' + escapeLogText(String(e)), 'HSHepteractDistributor');
        }
        return claimed;
    }

    #openSurplus() {
        const player = HSGlobal.exposedPlayer;
        if (!this.#openThisOrder || !this.manageCubes || !player || player.challengecompletions[10]
            || player.currentChallenge.ascension || !farmingMode(player) || risksAutoOmega(player)) return;
        return this.#openCubes(player);
    }

    #openCubes(player: GameData) {
        const labels = { wowCubes: 'Cubes', wowTesseracts: 'Tesseracts', wowHypercubes: 'Hypercubes', wowPlatonicCubes: 'Platonics' };
        const opened: string[] = [], kept: string[] = [];
        let check = 'cube reserves';
        try {
            const api = HSModuleRegistry.getModule('HSGameDataAPI');
            const gain = api ? cubeDigitGain(api.createCalculationSnapshot(player)) : 0;
            for (const key of OPENABLE_CUBES) {
                check = labels[key];
                const stock = Number(player[key]);
                const count = smartCubeCount(key, stock, player, gain);
                if (!count) {
                    if (cubeSurplus(key, stock, player)) kept.push(labels[key]);
                    continue;
                }
                window.__HS_cubeOpeners![key].open(count);
                if (Number(player[key]) !== stock - count) throw Error('Unexpected debit');
                opened.push(labels[key] + ' ×' + amount(count));
            }
        } catch (e) {
            HSLogger.warn('Smart open stopped at ' + check + '. ' + escapeLogText(String(e)), 'HSHepteractDistributor');
            const detail = [opened.length ? 'Opened ' + opened.join(' · ') : '', 'Check ' + check].filter(Boolean).join(' · ');
            return { detail, interrupted: true };
        }
        const detail = [opened.length ? 'Opened ' + opened.join(' · ') : '',
            kept.length ? 'Saving for next digit · ' + kept.join(', ') : ''].filter(Boolean).join(' · ');
        return { detail, interrupted: false };
    }

    #release() {
        this.#progress.remove();
        this.#orderUntil = undefined;
        this.#openThisOrder = false;
        this.#pendingOrder = undefined;
        this.#refresh.disabled = false;
        const resume = this.#resume;
        this.#resume = undefined;
        resume?.();
    }

    #result(label: string, detail: string, rows: CraftBatch[] = [], warning = false) {
        const heading = node('div');
        heading.append(node('b', 'Last Auto-buy'), node('span', label));
        this.#receipt.dataset.result = warning ? 'warning' : 'complete';
        this.#receipt.replaceChildren(heading);
        if (rows.length) this.#receipt.append(purchases(rows));
        if (detail) this.#receipt.append(node('div', detail));
    }

    waitingForMaterials(id: number, { offerings, obtainium }: PlatonicUpgradeQuote['affordable']) {
        const need = offerings ? 'Obtainium' : obtainium ? 'offerings' : 'offerings and Obtainium';
        const message = forgeLabel('PU' + id) + ' · Waiting for ' + need + '…'
            + (offerings ? '' : ' Sacrifice ants to help.');
        if (this.#status.textContent === message) return;
        this.#status.textContent = message;
        this.#progress.textContent = 'Auto-buy · ' + message;
    }

    skipped(reason: string) {
        this.#result('Skipped', reason, [], true);
        HSLogger.warn('Auto-buy skipped. ' + escapeLogText(reason), 'HSHepteractDistributor');
        this.#release();
    }

    #clear(keepOpenOrder = false) {
        this.#stopForecast(true);
        this.#timingBusy = false;
        this.#activity.textContent = this.#activity.title = '';
        // A manual order may have dozens of steps. Keep an expanded list
        // readable while the player follows it, clearly marked as historical.
        const open = this.#quote.querySelector('details[open]');
        if (!keepOpenOrder) this.#previous.replaceChildren();
        else if (open) {
            open.querySelector('summary')!.textContent = 'Previous order · Wallet changed';
            open.addEventListener('toggle', () => { if (!open.hasAttribute('open')) open.remove(); });
            this.#previous.replaceChildren(open);
        }
        this.#previewStock = undefined;
        this.#openingThreshold = undefined;
        this.#finalPenalty = undefined;
        this.#epoch++;
        this.#timingFrom = 0;
        this.#target = undefined;
        this.#showTips();
        this.#priceHint.hidden = true;
        this.#bank.replaceChildren();
        this.#decision.replaceChildren();
        this.#quote.replaceChildren();
        this.#farm.replaceChildren();
        this.#preview.replaceChildren();
        this.#preview.hidden = true;
    }

    #pause(message: string) {
        this.#orderUntil = undefined;
        if (this.#pendingOrder !== undefined) this.skipped(message || 'Optimiser stopped.');
        if (!this.#thread && !this.#last && this.#status.textContent === message) return;
        this.#thread?.terminate();
        this.#thread = undefined;
        if (this.#url) URL.revokeObjectURL(this.#url);
        this.#url = undefined;
        this.#boughtThisRun = false;
        this.#last = undefined;
        this.#lastSent = 0;
        this.#bonusKey = undefined;
        this.#eventClockOffset = 0;
        this.#clear();
        this.#status.textContent = message;
    }

    stop(message = '') {
        this.#forgetRoute();
        if (window.__HS_openChallengeCubes === this.#challengeReset) delete window.__HS_openChallengeCubes;
        if (window.__HS_openAutoAscendCubes === this.#automaticReset) delete window.__HS_openAutoAscendCubes;
        window.clearInterval(this.#timer);
        this.#timer = undefined;
        this.#showCubeControl();
        this.#auto.disabled = true;
        this.#lastDay.checked = false;
        this.#lastDayUntil = undefined;
        this.#dayLabel.hidden = true;
        this.#toggle.textContent = 'Start optimiser';
        this.#refresh.hidden = true;
        this.#workerLabel.hidden = false;
        this.#playstyleLabel.hidden = true;
        this.#pause(message);
    }

    #fail(reason: string) {
        HSLogger.warn('Hepteract optimiser stopped. ' + escapeLogText(reason), 'HSHepteractDistributor');
        this.stop(reason);
    }

    #openWorker() {
        // Keep this URL alive for the lifetime of the pool. Nested workers
        // use it too, including those started much later at ascension.
        this.#url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        const thread = this.#thread = new Worker(this.#url, { name: 'hs-hepteract-advisor' });
        thread.onerror = e => {
            if (this.#thread === thread) this.#fail(e.message || 'Optimiser worker unavailable.');
        };
        thread.onmessageerror = () => {
            if (this.#thread === thread) this.#fail('Could not read optimiser reply.');
        };
        thread.onmessage = async ({ data }) => {
            if (this.#thread !== thread) return;
            if (!data || data.plannerError) return this.#fail(data?.plannerError || 'Could not read optimiser reply.');
            if (data.stage === 'priority') {
                if (data.epoch === this.#epoch) {
                    this.#activity.textContent = this.#activity.title = data.busy ? 'Checking ascension time…'
                        : data.preparing ? 'Preparing purchases…' : '';
                    if (this.#timingBusy !== data.busy) {
                        this.#timingBusy = data.busy;
                        this.#forecast?.postMessage({ busy: data.busy });
                    }
                }
                return;
            }
            if (data.stage === 'timing' || data.stage === 'wallet' || data.stage === 'followUp') this.#checkBonusAt = 0;
            this.#check();
            if (this.#thread !== thread || this.#epoch !== data.epoch) return;
            if (data.stage === 'timing' && data.elapsed < this.#timingFrom) return;
            try { await this.#show(data); }
            catch (e) { if (this.#thread === thread) this.#fail(String(e)); }
        };
        return thread;
    }

    #stopForecast(forget = false) {
        if (forget) {
            this.#estimatedAt = undefined;
            this.#eta.textContent = '';
        }
        if (!this.#forecast) return;
        this.#forecast.terminate();
        this.#forecast = undefined;
        this.#eta.textContent = '';
    }

    #estimate(s: unknown) {
        if (!this.#url || this.#post || !this.#visible || document.hidden || !this.#target ||
            this.#target.blocked || this.#timingBusy || this.#forecast || !this.#last?.cleared) return;
        const bank = this.#banked + this.#pending;
        const time = performance.now();
        const old = this.#estimatedAt;
        if (old && (time - old.time < 60_000 || bank < old.bank * 1.5 && time - old.time < 300_000)) return;
        const finish = (text: string) => {
            this.#stopForecast();
            this.#estimatedAt = { time: performance.now(), bank };
            this.#eta.textContent = text;
        };
        // Optional computation must never fail or cancel the live adviser.
        try {
            const worker = this.#forecast = new Worker(this.#url, { name: 'hs-aoag-forecast' });
            this.#eta.textContent = 'Estimating AOAG…';
            worker.onerror = event => {
                event.preventDefault();
                if (worker === this.#forecast) finish('AOAG estimate unavailable');
            };
            worker.onmessageerror = () => {
                if (worker === this.#forecast) finish('AOAG estimate unavailable');
            };
            worker.onmessage = ({ data }) => {
                if (worker !== this.#forecast) return;
                if (!Number.isFinite(data?.seconds)) return finish('AOAG estimate unavailable');
                const unit = data.seconds >= 3600 ? 300 : data.seconds >= 120 ? 60 : 5;
                const duration = data.seconds > 0 ? '~' + formatDuration(Math.ceil(data.seconds / unit) * unit) : 'funded';
                finish((data.complete ? 'AOAG ' : 'PU20 ') + duration);
            };
            worker.postMessage({ s, pending: this.#pending });
        } catch { finish('AOAG estimate unavailable'); }
    }

    #forgetRoute() {
        this.#route = undefined;
        this.#checklist.replaceChildren();
    }

    // Keep an earned-wallet checklist through the short gaps between
    // challenges. It cannot grant a purchase or start a challenge.
    #updateRoute(p: GameData) {
        const route = this.#route;
        if (!route) return;
        const active = p.currentChallenge.ascension;
        if ('c9Level' in route) {
            // Entering C15 clears the purchase quote. Keep its one manual
            // instruction until the actual post-challenge state takes over.
            if (active === 15) route.started = true;
            else if (active || this.#saveOnly || route.started &&
                (p.corruptions.used !== route.c9Level || p.challengecompletions[9] > 1)) return this.#forgetRoute();
            if (route.started) {
                const text = (active === 15 ? 'Set corruption ' + route.c9Level + ' before exiting · ' : '') + 'Allow up to 60s for C9';
                if (this.#checklist.textContent !== text) this.#checklist.textContent = text;
            }
            return;
        }
        if (active === 15 || this.#saveOnly) return this.#forgetRoute();
        const targets = remainingChallenges(route.visit, p.challengecompletions);
        if (route.visit.targets.some(t => t.id === active) || targets.length < route.visit.targets.length)
            route.started = true;
        if (!route.started || this.#quote.childElementCount) return;
        const steps = targets.map(visitTarget);
        if (route.push) steps.push(pushAdvice());
        if (route.level != null) steps.push('Corruption ' + route.level);
        const text = 'Remaining · ' + steps.join(' → ');
        if (this.#checklist.textContent !== text) this.#checklist.textContent = text;
    }

    #check(armed = false, lastReward = false) {
        if (this.#buying) return;
        try { this.#sample(armed, lastReward); }
        catch (e) { this.#fail(String(e)); }
    }

    #sample(armed: boolean, lastReward: boolean) {
        this.#saveOnly = false;
        const p = HSGlobal.exposedPlayer;
        const api = HSModuleRegistry.getModule('HSGameDataAPI');
        if (!p || !api || !window.__HS_calculateAscensionPayout)
            return this.#fail('Requires the patched game with ascension rewards.');
        if (!HSUtils.isGameLoaded() || HSUtils.isOfflinePopupOpen()) return this.#pause('Waiting for the game…');
        const mode = farmingMode(p);
        if (!mode) return this.#fail('Could not identify the active Exalt.');
        const save = this.#saveKey(p, mode);
        if (this.#save && this.#save !== save) {
            this.stop('Save changed. Start again.');
            this.#save = '';
            this.#auto.checked = false;
            this.#receipt.replaceChildren();
            delete this.#receipt.dataset.result;
            return;
        }
        this.#save = save;
        if (risksAutoOmega(p)) return this.#fail('Turn off Auto Platonic Upgrades to avoid buying Omega in EX2.');
        if (HSModuleRegistry.getModule('HSAutosing')?.isAutosingActive()) return this.#fail('Stop Autosing first.');
        if (!p.singularityChallenges.limitedTime.enabled && HSSettings.getSetting('hepteractDistributorOnAscension').isEnabled())
            return this.#fail('Turn off Distribute on manual ascension first.');
        if (!api.getGameData()) return this.#pause('Waiting for game data…');
        const post = api.rune.getRuneLevelFromEXP('antiquities', getRuneEXP(p, 'antiquities')) > 0;
        if (post && mode !== 'ordinary') return this.stop('AOAG acquired');
        if (post !== this.#post) {
            this.#forgetRoute();
            // The game can buy the rune between two samples. Discard both the
            // old price basis and all cached routes to PU20 before continuing.
            this.#pause('Recalculating…');
            this.#post = post;
        }
        if (!p.challengecompletions[11] || !api.calculateChallenge15Reward('hepteractsUnlocked'))
            return this.#fail('Unlock hepteracts first.');
        const time = Date.now();
        const eventTime = window.__HS_getQuarkEventTiming?.();
        const calendar = dailyClock(eventTime);
        const delay = dailyResetDelay(p, calendar);
        const noInstant = api.quarkShop?.getShopUpgradeEffects?.('powderAuto', 'automaticPowderFraction') === 0;
        const until = noInstant && delay && delay > 30 && !p.singularityChallenges.limitedTime.enabled
            ? Math.round(calendar + delay * 1000) : undefined;
        this.#playstyleLabel.hidden = post;
        this.#playstyle.disabled = this.hasActiveOrder;
        this.#dayLabel.hidden = !noInstant;
        this.#lastDay.disabled = !until || this.#pendingOrder !== undefined;
        this.#dayLabel.title = p.autoWarpCheck ? 'Unavailable with Auto Warp.'
            : p.singularityChallenges.limitedTime.enabled ? 'Unavailable in EX7.'
            : !until ? 'Requires a known daily reset more than 30 seconds away.'
            : 'Price Orbs for local midnight on your next manual C10 reward only. Auto-buy stays optional.';
        if (this.#lastDayUntil && this.#lastDayUntil !== until) {
            this.#lastDay.checked = false;
            this.#pause('Updating…');
        }
        this.#lastDayUntil = this.#lastDay.checked ? until : undefined;
        if (this.#orderUntil && this.#orderUntil !== until) this.#pause('Daily conversion changed.');
        if (p.currentChallenge.ascension) {
            this.#pause('Paused during the ascension challenge.');
            return this.#updateRoute(p);
        }
        // A C9 clear can leave the wallet and the C10 stamp unchanged.
        if (this.#route && 'c9Level' in this.#route && this.#route.started) this.#updateRoute(p);
        if (!post && p.platonicUpgrades[20]) {
            this.#forgetRoute();
            this.#saveOnly = true;
            return this.#pause(p.corruptions.used ? 'Set corruption to 0, farm offerings and buy the AOAG rune.'
                : 'Farm offerings and buy the AOAG rune.');
        }
        if (post && !p.corruptions.used && !p.challengecompletions[10]) {
            this.#saveOnly = true;
            return this.#pause('Clear C10 to find a farming corruption.');
        }

        const sameRun = !p.challengecompletions[10] && p.ascensionCount === this.#last?.count;
        if (this.#boughtThisRun === 'settled' && sameRun) {
            this.#bank.textContent = amount(p.wowAbyssals) + ' held';
            return;
        }
        // A manual retry of a stopped upgrade changes both production and
        // challenge caps. Replace pending advice even if the wallet is empty.
        const followUp = this.#boughtThisRun === 'followUp' && sameRun;
        if (!followUp) {
            if (this.#boughtThisRun === 'followUp') this.#pause('Calculating…');
            this.#boughtThisRun = false;
        }
        const canUnlock = p.platonicUpgrades[20] || p.hepteracts.abyss.BAL;
        if (!followUp && !p.challengecompletions[10] && !p.wowAbyssals && !canUnlock) {
            this.#pause('Waiting for C10.');
            return this.#updateRoute(p);
        }
        const trees = plannerTrees(p);
        // Expire the one-use quote even when the player is buying by hand.
        // Only a pending Auto-buy can give a worker reply spending authority.
        if (lastReward) this.#orderUntil = this.#lastDayUntil;
        else if (armed || this.#pendingOrder === undefined && p.challengecompletions[10]) this.#orderUntil = undefined;
        const now = adviceStamp(p, trees, !!this.#orderUntil);
        const previous = this.#last;
        const transition = adviceTransition(previous, now);
        let changed = transition.changed || followUp && !this.#thread;
        if (this.#pendingOrder !== undefined) {
            if (!this.autoBuy) return this.#pause('Auto-buy disabled.');
            // Keep the original reset quote while passive rune levels recover.
            if (previous?.run !== now.run) return this.#pause('Ascension interrupted the order.');
            if (previous?.opened !== now.opened) return this.#pause('Cubes opened during pricing.');
            if (sameBank(previous, now)) changed = false;
            else {
                this.skipped(now.cleared ? 'C10 already cleared again.' : 'Wallet, loadout or run changed.');
                changed = true;
            }
        }
        const firstClear = now.cleared && !previous?.cleared;
        const added = now.cleared && previous?.cleared && now.credit - previous.credit > 1e-3;
        if (this.#pendingOrder === undefined) this.#last = now;
        const recent = !changed && !firstClear && !added && performance.now() - this.#lastSent < 1000;
        // Poll unchanged wallets for extensions too. Always recheck a known
        // expiry and any incoming decision before using the old quote.
        // A backward wall-clock adjustment can leave the old poll far ahead.
        if (!changed && time < this.#checkBonusAt && this.#checkBonusAt - time <= 1000) {
            if (!now.cleared) return;
            const target = this.#target?.best;
            const atBill = target && this.#finalPenalty != null &&
                (target.reason === 'materials' || target.goal != null && this.#pending + this.#banked >= target.goal);
            if (recent && !atBill && !(this.#target && (target?.kind === 'finish' || target?.reason === 'peak') &&
                this.#target.elapsed + (target.wait ?? 0) - now.elapsed <= 5)) return;
        }
        const context = api.getCalculationContext();
        const bonus = bonusSnapshot(context, time, window.__HS_consumables?.HAPPY_HOUR_BELL, eventTime);
        const clock = bonus.hsBonusClock;
        this.#checkBonusAt = Math.min(time + 1000, clock ? clock.origin + clock.stages[1].at * 1000 : Infinity);
        // Page and global deadlines are projected from the pinned game clock
        // onto wall time. A clock adjustment can move them with the same stack.
        const offset = clock?.stages[0].event && Number.isFinite(eventTime?.now) ? time - eventTime!.now : 0;
        const stackChanged = this.#bonusKey !== clock?.key || Math.abs(offset - this.#eventClockOffset) > 1000;
        if (changed || stackChanged) this.#eventClockOffset = offset;
        this.#bonusKey = clock?.key;
        const resetQuote = stackChanged && !changed && sameBank(previous, now) ? this.#resetQuote : undefined;
        changed ||= stackChanged;
        const settle = !followUp && changed && !now.cleared;
        if (!changed && !now.cleared) return;
        if (changed) {
            this.#clear(previous?.count === now.count && previous.elapsed <= now.elapsed);
            // Only a still-authorised, identical reset wallet can retry.
            if (this.#pendingOrder !== undefined) this.#pendingOrder = this.#epoch;
            this.#updateRoute(p);
            if (followUp) this.#forgetRoute();
            this.#status.textContent = followUp ? 'Checking challenges…' : settle ? 'Calculating purchases…'
                : stackChanged && !transition.changed ? 'Updating bonuses…' : 'Calculating…';
        } else if (added) {
            // Keep the worker's compatible budgets. Reject queued timings
            // until the worker has observed the credited timer.
            this.#timingFrom = now.elapsed;
            this.#show({ stage: 'repriceTiming' });
        }
        const hadPayout = this.#pending > 0;
        this.#banked = p.wowAbyssals;
        const payout = now.cleared ? window.__HS_calculateAscensionPayout() : undefined;
        const projection = plannerProjection(api, p, trees, now.cleared ? payout?.wowHepteracts ?? NaN : 0,
            post && this.manageCubes ? payout?.wowPlatonicCubes : undefined,
            bonus.hsPlannerContext === context ? undefined : bonus.hsPlannerContext,
            { post, checkSavings: this.autoBuy && now.cleared && !this.hasActiveOrder && this.#visible && !document.hidden });
        const hint = spendingHint(projection.fields.hsSpendingPrices, projection.alternative, trees.reducers);
        this.#priceHint.hidden = !hint;
        if (hint) {
            this.#priceHint.title = hint + '. Each swap resets Ambrosia bar progress. Click to show the setting.';
            this.#priceHint.setAttribute('aria-label', this.#priceHint.title);
        }
        this.#pending = projection.pending;
        // A projected loadout ratio is too imprecise at an upgrade boundary.
        // Only use the live ordinary-cube payout when the reward tree matches.
        const checkCubeWindow = !post && !!window.__HS_PATCH_REPORT?.projectedPlatonicUpgradeQuote &&
            !!window.__HS_getPlatonicUpgradeQuote &&
            (!trees.cube || (Object.keys(p.ambrosiaUpgrades) as (keyof typeof p.ambrosiaUpgrades)[]).every(k =>
                p.ambrosiaUpgrades[k]?.ambrosiaInvested === projection.fields.ambrosiaUpgrades[k]?.ambrosiaInvested));
        this.#finalPenalty = checkCubeWindow && now.cleared && p.highestSingularityCount >= 50 && p.autoCubeUpgradesToggle &&
            !p.autoPlatonicUpgradesToggle && !p.singularityChallenges.limitedTime.enabled && p.cubeUpgrades[67] === 1 &&
            ((p.cubeUpgrades[68] ?? 1000) < 1000 || !p.cubeUpgrades[69])
            ? projection.fields.hsSpendingPrices.platonic : undefined;
        this.#openingThreshold = post && this.manageCubes && this.#visible && !document.hidden
            ? platonicOpeningThreshold(p, projection.fields.hsPendingPlatonic) : undefined;
        if (!(this.#pending >= 0 && Number.isFinite(this.#pending))) return this.#fail('Could not read the ascension reward.');
        // A decaying EX7 reward can reach zero while a quote is in flight.
        if (hadPayout && now.cleared && !this.#pending && !this.#banked && p.singularityChallenges.limitedTime.enabled)
            this.#clear();
        this.#updateBank();
        if (firstClear && !this.#target) this.#status.textContent = 'Calculating…';
        if (this.#target) this.#countdown(this.#target, payout?.wowCubes);
        if (recent && !changed) return;
        this.#lastSent = performance.now();
        if (now.cleared && !this.#pending && !this.#banked && p.corruptions.used) {
            this.#status.textContent = 'Waiting for a hepteract payout.';
            return;
        }
        // A later Horseshoe level can lower the live prices. Crafting
        // ascensions spend at the original reset prices after rune removal.
        if (resetQuote) projection.fields.hsSpendingPrices = resetQuote.prices;
        else this.#swap = projection.swap;
        const lastDay = resetQuote?.day ?? ((now.cleared || lastReward) && !followUp ? this.#lastDayUntil : undefined);
        this.#resetQuote = settle ? { prices: projection.fields.hsSpendingPrices, day: lastDay } : undefined;
        const s = { ...snapshotCorruptionData(p), ...projection.fields, ...bonus,
            hsDailySeconds: post && !lastDay ? undefined : delay, hsLastAscension: lastDay,
            hsInfrequent: !post && this.#playstyle.value === 'inactive',
            hsAutoCraft: this.autoBuy, hsAssumePlatonicMaterials: true, hsManageCubes: this.manageCubes,
            hsCheckCubeWindow: checkCubeWindow, hsChallengeCubes: !!window.__HS_PATCH_REPORT?.challengeCubeOpening,
            hsOpenBanked: armed ? this.manageCubes : this.#openThisOrder };
        if (settle) this.#quotedMidnight = until;
        (this.#thread ?? this.#openWorker()).postMessage({
            epoch: this.#epoch, s, reset: settle, followUp, pending: this.#pending, workers: Number(this.#workers.value)
        });
        if (!settle && !followUp && !lastDay) this.#estimate(s);
    }

    // A prepared recipe is useful only near its quoted wallet. Mirror the
    // planner's neighbour range, including a falling EX7 payout.
    #nearbyPreview(stock: number) {
        const bank = this.#banked + this.#pending;
        const goal = this.#target?.best.goal;
        return stock > 0 && stock <= bank * 1.35 && bank <= stock * 1.35 && (goal == null || bank < goal);
    }

    #updateBank() {
        if (this.#previewStock != null && !this.#nearbyPreview(this.#previewStock)) {
            this.#previewStock = undefined;
            this.#preview.hidden = true;
            this.#preview.replaceChildren();
        }
        const best = this.#target?.best;
        const metric = (name: string, value: string) => {
            const item = node('span', name);
            item.append(node('b', value));
            return item;
        };
        this.#bank.replaceChildren();
        const current = HSGlobal.exposedPlayer?.corruptions.used;
        const funded = best?.goal != null && this.#banked + this.#pending >= best.goal;
        this.#farm.hidden = funded && best?.kind === 'reset';
        this.#showTips(funded || this.#target?.blocked || best?.kind === 'finish' ? undefined : this.#target?.tips, best?.level);
        if (!funded && best?.level != null && best.kind !== 'finish') {
            const change = current != null && current !== best.level ? current + ' → ' : '';
            this.#bank.append(metric('Next corruption', change + best.level));
        }
        if (this.#post) {
            const goal = metric('Goal', this.#lastDay.checked ? 'Last buy before midnight' : 'Hepts/s over next 24h');
            goal.title = 'Compares production from now, including time spent rebuilding. The 24h window does not set an ascension time. Includes redeemed Adds and active bells.';
            this.#bank.append(goal);
        }
        this.#bank.append(metric('Held', amount(this.#banked)));
        if (this.#last?.cleared) {
            this.#bank.append(metric('Payout', amount(this.#pending)), metric('Total', amount(this.#banked + this.#pending)));
            const target = funded ? best.goal : best?.targetStock;
            if (target != null && target > 0 && best?.reason !== 'resume')
                this.#bank.append(metric('Target', amount(target)));
        }
    }

    #autoUpgradeBlocks(p: GameData, pending?: number) {
        const penalty = this.#finalPenalty;
        if (penalty == null) return false;
        const api = HSModuleRegistry.getModule('HSGameDataAPI');
        if (!api || !(api.goldenQuark.actualGQUpgradeTotalLevels('cookies4') > 0)) return false;
        const cookies5 = api.goldenQuark.actualGQUpgradeTotalLevels('cookies5') > 0;
        // A reply may describe an older sample. A few ticks can cross the
        // next upgrade cost and reverse readiness even as production rises.
        const cost = window.__HS_getPlatonicUpgradeQuote?.(20, penalty)?.costs.cubes;
        const cubes = pending ?? window.__HS_calculateAscensionPayout?.()?.wowCubes;
        return cubes != null && cost != null && autoUpgradeShortfall(p, cubes, cost, cookies5);
    }

    #showTips(tips?: string[], level?: number) {
        const text = tips?.length && level != null ? tips.join('\n') +
            '\n\nNext farm at corruption ' + level + ' · first 60s, before purchases. Each change is estimated separately.' : '';
        if (this.#tips.getAttribute('aria-label') === text) return;
        this.#tips.textContent = text ? 'ⓘ Tips' : '';
        this.#tips.setAttribute('aria-label', text);
        HSTooltip.set(this.#tips, text ? { title: 'Farming tips', text, delay: 0 } : null);
    }

    #countdown(msg: Extract<AdviceMessage, {stage:'timing'}>, pendingCubes?: number) {
        this.#decision.replaceChildren(this.#time);
        const { best } = msg;
        const bank = this.#banked + this.#pending;
        const elapsed = this.#last?.elapsed ?? 0;
        const now = Date.now();
        const reached = targetReached(best, bank, elapsed - msg.elapsed, now);
        const finish = best.goal != null && bank >= best.goal;
        const bonus = !finish && !msg.blocked ? best.bonus : undefined;
        const seconds = Math.ceil(bonus ? (bonus.at - now) / 1000 : msg.elapsed + (best.wait ?? 0) - elapsed);
        const player = HSGlobal.exposedPlayer;
        if (!this.manageCubes && player && warnCubeOpening(player, best, bank)) {
            this.#time.textContent = 'Before ascending, lower Cube auto-open below 100% to craft Abyss for AOAG.';
            this.#time.classList.remove('ready');
            return;
        }
        if (player && reached && !msg.blocked && best.kind !== 'funded' &&
            (finish || best.reason === 'materials') && this.#autoUpgradeBlocks(player, pendingCubes)) {
            this.#time.textContent = 'Wait for PU20 cubes';
            this.#time.classList.remove('ready');
            this.#decision.append(node('small', 'Or pause Auto Cube Upgrades.'));
            return;
        }
        let message: string;
        if (msg.blocked) message = msg.blocked;
        else if (best.reason === 'materials') message = reached ? 'Ascend for AOAG materials'
            : seconds > 0 ? 'Farm cubes for AOAG · ~' + formatDuration(seconds) : 'Farm cubes for AOAG';
        else if (best.reason === 'resume') message = 'Set corruption to ' + best.level + ' and ascend to farm hepteracts.';
        else if (best.kind === 'funded') message = best.needsOfferings ? 'Unlock AOAG and gather offerings' : best.steps?.length ? 'Unlock and buy AOAG now' : 'Buy AOAG now';
        else if (best.kind === 'hold' && best.reason === 'Abyss locked') {
            const score = challenge15Rewards.abyssHepteractUnlocked.requirement.toExponential().replace('e+', 'e');
            message = 'Abyss unlocks at C15 score ' + score;
        } else if (best.kind === 'hold') message = 'Keep farming';
        else if (best.confirming && !finish && (seconds <= 0 || bank >= (best.targetStock ?? Infinity))) message = 'Checking ascension time…';
        else if (bonus && now >= bonus.until) message = 'Updating bonuses…';
        else if (bonus && reached) message = 'Ascend now for the ' + (bonus.bells ? 'bell' : 'event') + ' bonus';
        else if (bonus?.flexible && seconds > 0) message = 'Ascend within ' + formatDuration(seconds);
        else if (reached) message = finish ? 'Ascend now to fund Abyss for AOAG'
            : best.reason === 'opening' && (HSGlobal.exposedPlayer?.highestSingularityCount ?? 0) >= 10
                ? 'Ascend now for cube openings' : 'Ascend now';
        else if (best.kind === 'finish') message = seconds > 0 ? 'Ascend for AOAG in ~' + formatDuration(seconds) : 'Waiting for AOAG funding';
        else message = seconds > 0 ? 'Ascend in ~' + formatDuration(seconds) : 'Waiting for the target payout';
        this.#time.textContent = message;
        this.#time.classList.toggle('ready', reached && !msg.blocked);
        if (msg.blocked) return;
        const remaining = !reached && best.targetStock != null && best.targetStock > bank
            ? amount(best.targetStock - bank) + ' to target' : '';
        const early = msg.policy === 'sheet' && !finish ? 'Initial estimate' : '';
        if (bonus && now < bonus.until) {
            const what = bonus.bells === 1 ? 'Bell ends' : bonus.bells ? 'Bells end' : 'Event ends';
            const time = formatDuration(Math.ceil((bonus.until - now) / 1000));
            this.#decision.append(node('small', what + ' in ' + time + ' · payout drops ' + (100 * bonus.drop).toFixed(1) + '%'));
        } else if (early || remaining) this.#decision.append(node('small', [early, remaining].filter(Boolean).join(' · ')));
        else if (reached && best.kind === 'reset' && this.#openingThreshold && this.manageCubes) {
            const note = node('small', 'Fewer Platonics open at 1e' + this.#openingThreshold);
            note.title = 'Smart open keeps more Platonic Cubes at the next digit to preserve the Ambrosia bonus.';
            this.#decision.append(note);
        }
    }

    async #buy(msg: Extract<AdviceMessage, {stage:'wallet'}>) {
        const p = HSGlobal.exposedPlayer;
        const api = HSModuleRegistry.getModule('HSGameDataAPI');
        const live = p && api && treePrices(api.createCalculationSnapshot(p));
        const order = p && msg.autoCraft && msg.forgePrice && msg.platonicPrice && immediateOrder(msg, p.wowAbyssals, msg.forgePrice);
        const until = this.#orderUntil;
        const conversionValid = () => !until || dailyClock() + 30_000 < until && !p?.autoWarpCheck &&
            api?.quarkShop.getShopUpgradeEffects('powderAuto', 'automaticPowderFraction') === 0;
        if (!conversionValid()) return this.skipped('Daily conversion changed.');
        if (!p || !api || !live || !order || !sameBank(this.#last, adviceStamp(p, plannerTrees(p), !!until))) {
            const reason = !p || p.wowAbyssals !== msg.stock ? 'Wallet changed.'
                : p.challengecompletions[10] > 0 ? 'C10 already cleared again.' : 'Could not verify the order.';
            this.skipped(reason);
            this.#status.textContent = 'Waiting for C10.';
            return;
        }
        // A building or Cube Upgrade may have spent part of the wallet.
        // The game clamps Platonic Costs to at least 1. Check only that floor
        // before crafting Abyss, as Horseshoe and reducers can lower the quote.
        const read = window.__HS_getPlatonicUpgradeQuote;
        if (read && window.__HS_PATCH_REPORT?.projectedPlatonicUpgradeQuote) {
            for (const id of new Set(order.map(step => step.upgrade))) {
                if (!id) continue;
                const a = read(id, 1).affordable;
                if (!a.cubes || !a.tesseracts || !a.hypercubes || !a.platonics)
                    return this.skipped('Cube wallet changed before ' + forgeLabel('PU' + id) + '.');
            }
        }
        // Keep the pause attached to the pending order until validation succeeds.
        // If pricing throws, stopping the worker must still restore Auto Challenge.
        this.#pendingOrder = undefined;
        this.#pause('Buying…');
        const epoch = this.#epoch;
        this.#buying = true;
        this.#progress.textContent = 'Hepteract Auto-buy · Buying…';
        this.#refresh.disabled = true;
        const rows: CraftBatch[] = [];
        const revision = HSModuleRegistry.getModule('HSGameData')?.saveImportRevision;
        // Rejected imports invalidate the order, but the original settings still need restoring.
        const sweep = p.autoChallengeToggles;
        const sameSettings = () => HSGlobal.exposedPlayer === p && p.autoChallengeToggles === sweep;
        const sameSave = () => sameSettings() && revision === HSModuleRegistry.getModule('HSGameData')?.saveImportRevision;
        const before = p.wowAbyssals;
        let verifiedStock = before;
        let batches: CraftBatch[] = [];
        let failure = '';
        let shortage = false;
        let opened: { detail: string; interrupted: boolean } | undefined;
        try {
            batches = craftBatches(order);
            if (p.autoWarpCheck && p.dayCheck && !p.dailyWarpActive && !p.platonicUpgrades[20]
                && api.quarkShop.getShopUpgradeEffects('autoWarp', 'unlocked')) {
                batches = warpSafeBatches(batches, p.overfluxPowder,
                    api.quarkShop.getShopUpgradeEffects('powderAuto', 'automaticPowderFraction'));
            }
            const mode = farmingMode(p);
            const quote = { forge: msg.forgePrice!, platonic: msg.platonicPrice! };
            const swap = reducerHelps(order, live, quote) ? this.#swap : undefined;
            let applied = false;
            try {
                if (swap && !(applied = swap.apply())) throw Error('Could not load the reducer tree.');
                const actual = swap ? treePrices(api.createCalculationSnapshot(p)) : live;
                if (!executableOrder(msg, p.wowAbyssals, actual.forge, actual.platonic)) throw Error('Wallet or prices changed.');
                await this.execute(batches, msg.forgePrice!, () => {
                    if (!conversionValid()) throw Error('Daily conversion changed. Check the last purchase and farming corruption.');
                    return this.#epoch === epoch && this.autoBuy && this.#post === (api.rune.getRuneLevelFromEXP('antiquities', getRuneEXP(p, 'antiquities')) > 0)
                        && (!swap || swap.isApplied()) && !!mode && farmingMode(p) === mode && !risksAutoOmega(p)
                        && !HSSettings.getSetting('hepteractDistributorOnAscension').isEnabled();
                }, row => {
                    rows.push(row);
                    verifiedStock = p.wowAbyssals;
                    this.#status.textContent = 'Buying… ' + rows.length + ' / ' + batches.length;
                    this.#progress.textContent = 'Hepteract Auto-buy · ' + rows.length + ' / ' + batches.length;
                });
            } finally {
                if (swap && sameSettings() && (!applied || swap.isApplied()) && !swap.restore())
                    throw Error('Could not restore your Ambrosia loadout.');
            }
            if (epoch === this.#epoch && sameSave() && farmingMode(p) === mode) opened = this.#openSurplus();
        } catch (e) {
            shortage = e instanceof HSPlatonicShortage;
            failure = e instanceof Error ? e.message : String(e);
            // The temporary spending tree is already restored. A manual
            // purchase at the idle price can appear to need more Abyss.
            if (shortage && msg.platonicPrice != null && msg.platonicPrice < live.platonic)
                failure += ' Use the reducer build for this price.';
            HSLogger.warn('Hepteract auto-buy stopped. ' + escapeLogText(failure), 'HSHepteractDistributor');
        } finally {
            this.#buying = false;
            this.#release();
        }
        if (!sameSave()) {
            if (this.#timer !== undefined) this.#check();
            return;
        }
        // A separate payout or purchase may have interrupted a material wait.
        const spent = amount(before - verifiedStock) + (p.wowAbyssals === verifiedStock ? ' spent' : ' verified');
        const summary = [...purchaseTotals(rows)].map(([name, count]) => name + ' ×' + amount(count)).join(' · ');
        HSLogger.log('Hepteract auto-buy. ' + escapeLogText(summary || 'No purchase'), 'HSHepteractDistributor');
        this.#result((failure ? 'Stopped · ' : '') + spent, failure || opened?.detail || '', rows, !!failure || opened?.interrupted);
        if (epoch !== this.#epoch) return;
        this.#quote.replaceChildren();
        if (!failure) this.#next(msg);
        this.#status.textContent = '';
        this.#bank.textContent = amount(p.wowAbyssals) + ' held';
        // Do not immediately quote another order from the change left over.
        this.#last = adviceStamp(p, plannerTrees(p));
        this.#boughtThisRun = shortage ? 'followUp' : 'settled';
        this.#check();
    }

    #next(msg: { actions: AdviceAction[]; needsOfferings?: boolean }) {
        const push = msg.actions.find(a => a.action === 'push');
        const visit = msg.actions.find(a => a.action === 'challenges');
        this.#forgetRoute();
        if (visit) {
            this.#route = { visit, push: !!push, level: push ? push.afterPushLevel : visit.level, started: false };
            showVisit(this.#quote, visit, !!push);
        }
        if (push?.longC9 && push.afterPushLevel != null) {
            this.#route = { c9Level: push.afterPushLevel, started: false };
            this.#quote.append(node('strong', pushAdvice() + ' · Set corruption ' + push.afterPushLevel
                + ' before exiting · Allow up to 60s for C9'));
        } else if (push) this.#quote.append(node('strong', pushAdvice() + (push.afterPushLevel != null
            ? ' · Then use corruption ' + push.afterPushLevel : '')));
        if (msg.needsOfferings || msg.actions.some(a => a.action === 'buy AOAG'))
            this.#quote.append(node('div', msg.needsOfferings ? 'Set corruption to 0 and gather offerings for AOAG' : 'Buy AOAG'));
    }

    #show(msg: AdviceMessage) {
        if (msg.stage === 'error') return this.#fail(msg.message);
        if (msg.stage === 'repriceTiming') {
            this.#stopForecast(true);
            this.#target = undefined;
            this.#showTips();
            this.#previewStock = undefined;
            this.#preview.hidden = true;
            this.#decision.replaceChildren();
            this.#farm.replaceChildren();
            this.#status.textContent = 'Calculating…';
            this.#updateBank();
            return;
        }
        if (msg.stage === 'followUp') {
            if (this.#boughtThisRun !== 'followUp') return;
            this.#status.textContent = msg.error ? 'Rebuild challenges.' : '';
            if (msg.error) HSLogger.warn('Challenge forecast failed. ' + escapeLogText(msg.error), 'HSHepteractDistributor');
            this.#quote.replaceChildren();
            this.#next(msg);
            return;
        }
        if (msg.stage === 'budget') {
            if (!this.#nearbyPreview(msg.stock)) return;
            const bank = this.#banked + this.#pending;
            if (this.#previewStock && Math.abs(this.#previewStock - bank) < Math.abs(msg.stock - bank)) return;
            this.#previewStock = msg.stock;
            const { targets, upgrades, orbs, push } = msg.preview;
            const parts = [...new Set(upgrades?.map(id => forgeLabel('PU' + id)))];
            for (const [k,v] of Object.entries(targets ?? {})) parts.push(forgeLabel(k) + ' → ' + amount(v));
            if (orbs) parts.push(amount(orbs) + ' Orbs');
            if (msg.preview.challenges) parts.push(visitSummary(msg.preview.challenges));
            if (push) parts.push(pushAdvice());
            this.#preview.hidden = false;
            this.#preview.replaceChildren(node('summary', 'Estimate at ' + amount(msg.stock)), node('div', parts.join(' · ') || 'Save'));
            return;
        }
        const box = msg.stage === 'wallet' ? this.#quote : this.#farm;
        const scroll = box.querySelector('details[open] ol')?.scrollTop;
        box.replaceChildren();
        if (msg.stage === 'wallet') {
            const armed = this.#pendingOrder === this.#epoch && this.autoBuy;
            const first = msg.actions[0];
            // The one-use setting is not the only source of a daily Orb order.
            if (first?.action === 'buy' && first.dailyOrbs) {
                if (!this.#quotedMidnight || dailyClock() + 30_000 >= this.#quotedMidnight)
                    return this.#pause('Daily conversion changed.');
                this.#orderUntil = this.#quotedMidnight;
            }
            if (armed && !msg.blocked && msg.actions[0]?.action === 'buy') return this.#buy(msg);
            const buy = msg.actions.find(a => a.action === 'buy');
            if (armed) {
                const p = HSGlobal.exposedPlayer;
                const opened = !msg.blocked && p && p.wowAbyssals === msg.stock && sameBank(this.#last, adviceStamp(p, plannerTrees(p), !!this.#orderUntil))
                    ? this.#openSurplus() : undefined;
                this.#release();
                if (msg.blocked && msg.cubeShortage) this.#result('Saved hepteracts and cubes', msg.blocked);
                else if (msg.blocked) this.skipped(msg.blocked);
                else this.#result('Saved ' + amount(msg.stock) + ' hepteracts', opened?.detail || 'No purchase recommended.', [], opened?.interrupted);
            }
            this.#status.textContent = '';
            if (!armed || buy) {
                box.append(node('strong', msg.blocked ?? (buy ? 'Spend ' + amount(buy.spent ?? 0) + ' · Keep ' + amount(buy.remaining ?? 0)
                    : 'Keep your hepteracts')));
                if (this.#swap && buy?.steps?.some(s => s.craft || s.upgrade)) box.append(node('small', 'Use reducers for purchases.'));
                if (buy?.steps?.length) appendOrder(box, buy.steps, false, scroll);
            }
            this.#next(msg);
        } else {
            this.#forgetRoute();
            this.#target = msg;
            this.#status.textContent = '';
            this.#countdown(msg);
            const best = msg.best;
            if (best.reason === 'resume') this.#quote.replaceChildren();
            this.#updateBank();
            const reason = msg.blocked ? '' : best.kind === 'finish' ? 'Reserve Abyss for AOAG.'
                : this.#post && best.kind === 'hold' ? 'Continuing this run gives the highest estimated production over the next 24 hours.'
                : best.bonus && !best.steps?.length && !best.rows?.length
                    ? 'Collect the bonus and keep your hepteracts. Purchases are recalculated when you ascend.' : '';
            this.#time.title = [msg.policy === 'sheet' && 'Refining in the background.', reason].filter(Boolean).join(' ');
            if (best.kind !== 'finish' && best.steps?.length) appendOrder(box, best.steps, best.kind !== 'funded', scroll);
            else if (best.kind !== 'finish' && best.rows?.length) box.append(node('div', best.rows.map(forgeLabel).join(' → ')));

            if (best.challenges) showVisit(box, best.challenges, !!best.push, true);
            if (best.push) box.append(node('div', pushAdvice(!best.challenges)));
        }
        for (const warning of msg.warnings ?? []) {
            if (this.autoBuy && warning.startsWith('Turn off Buy Max')) continue;
            if (/^(Short ant timer|Turn off Buy Max|Stopped at)/.test(warning)) box.append(node('small', warning));
        }
    }
}
