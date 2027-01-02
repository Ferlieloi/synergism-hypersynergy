import { HSGameDialogs } from '../../hs-core/dialogs/hs-game-dialogs';
import { HSGlobal } from '../../hs-core/hs-global';
import { HSLogger } from '../../hs-core/hs-logger';
import { HSModule } from '../../hs-core/module/hs-module';
import { HSModuleRegistry } from '../../hs-core/module/hs-module-registry';
import { HSSettings } from '../../hs-core/settings/hs-settings';
import { HSUI } from '../../hs-core/hs-ui';
import { escapeLogText } from '../../hs-utils/hs-escape';
import { HSUtils } from '../../hs-utils/hs-utils';
import type { QuarkLedgerCategory } from '../../../types/hs-game-bridge';
import { HSAmbrosiaHelper } from '../hs-ambrosia/hs-ambrosia-helper';
import { extraQuarksFromLoadout, pendingBonusExpiry, quarkCollectionMode, quarkLedgerDebt, shouldCollectQuarks } from './hs-quark-ledger-gains';
import ledgerCSS from 'inline:../../../resource/css/module/hs-quark-ledger.css';

const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const largeFormatter = new Intl.NumberFormat(undefined, { notation: 'scientific', maximumFractionDigits: 2 });
const formatQuarks = (value: number) => (value >= 1e15 ? largeFormatter : formatter).format(value);
const DEBT_DESCRIPTION = 'Quarks already awarded above what your Quark loadout would earn with no events or bells.';
const GQ_REWARD_DESCRIPTION = 'Estimated Golden Quarks from completing a Singularity at current bonuses.';
const DEBT_CATEGORIES = ['primary', 'miscellaneous'] as const;
type LedgerCategory = QuarkLedgerCategory | 'goldenQuarks';

/**
 * Class: HSQuarkLedger
 * IsExplicitHSModule: Yes
 * Description: Shows Quark debt and optionally collects gains in the configured Quark loadout.
 * Author: XxMolkxX
 */
export class HSQuarkLedger extends HSModule {
    #footerDetails: Partial<Record<LedgerCategory, HTMLSpanElement>> = {};
    #debtWarning?: HTMLParagraphElement;
    #lastSwap = -Infinity;
    #lastBellExpiry = 0;
    #lastEventExpiry = 0;
    #lastRefusal?: string;

    async init(): Promise<void> {
        if (!HSGlobal.exposedPlayer && !window.__HS_PATCH_REPORT?.player) return;
        HSUI.injectStyle(ledgerCSS, 'hs-quark-ledger-css');
        window.__HS_beforeDailyQuarkReset = () => this.#update('daily reset');
        window.__HS_beforeSingularityQuarkSettlement = () => this.#update('Singularity');
        window.setInterval(() => this.#update(), 500);
    }

    #update(reset?: 'daily reset' | 'Singularity'): void {
        if (!HSUtils.isGameRunning()) return;
        const player = HSGlobal.exposedPlayer;
        if (!player?.quarkLedger) return;
        const now = performance.now();
        const settle = window.__HS_settleQuarksInActiveLoadout;
        const auto = settle && HSSettings.getSetting('autoQuarkLoadout').isEnabled()
            && !HSModuleRegistry.getModule('HSAutosing')?.isAutosingActive()
            && !HSModuleRegistry.getModule('HSHepteractDistributor')?.isDistributing() && HSGameDialogs.isQueueIdle();
        if (reset && !auto) return;

        const bellExpiry = auto ? pendingBonusExpiry(window.__HS_consumables?.HAPPY_HOUR_BELL?.ends ?? [], Date.now(), this.#lastBellExpiry) : undefined;
        const eventExpiry = auto ? this.#readEventExpiry() : undefined;
        const mode = auto ? quarkCollectionMode(now - this.#lastSwap, reset !== undefined || bellExpiry !== undefined || eventExpiry !== undefined,
            HSSettings.getSetting('quarkLoadoutDeadlinesOnly').isEnabled()) : undefined;
        const debtVisible = !reset && this.#updateLedgerDisplay();
        if (!debtVisible && !mode) return;

        const loadout = HSSettings.getSetting('autosingQuarkLoadout').getValue();
        if (typeof loadout !== 'string' || !loadout) {
            if (debtVisible) this.#showDebt('No Quark loadout selected. To see HS debt, choose one in Mod Settings → Auto-Sing → Ambrosia loadouts → Quark.');
            return;
        }

        const quote = window.__HS_getQuarkLedgerQuote;
        const validate = window.__HS_validateBlueberryTree;
        if (!quote || !validate || !window.__HS_PATCH_REPORT?.quarkLedgerLoadoutRunes) {
            if (debtVisible) this.#showDebt('Update your game patch to see Quark debt.');
            return;
        }

        const slot = HSAmbrosiaHelper.resolveAmbrosiaLoadout(loadout);
        const button = slot && document.getElementById(slot) as HTMLButtonElement | null;
        const slotNumber = button ? HSAmbrosiaHelper.getSlotNumber(button) : undefined;
        const tree = slotNumber === undefined ? undefined : player.blueberryLoadouts?.[slotNumber];
        try {
            if (!tree || button?.disabled || button?.style.display === 'none' || !validate(tree)) {
                if (debtVisible) this.#showDebt('Set a valid Quark loadout in Auto-Sing settings.');
                return;
            }
            if (debtVisible) {
                if (window.__HS_PATCH_REPORT.quarkLedgerNoEventQuote) {
                    this.#showDebt(quarkLedgerDebt(quote(tree, true)));
                } else {
                    this.#showDebt('Update your game patch to see Quark debt.');
                }
            }
            if (!mode || !settle) return;

            const active = quote();
            const gain = extraQuarksFromLoadout(active, quote(tree));
            if (!shouldCollectQuarks(gain, active.credited, mode)) return;

            const ambrosia = HSModuleRegistry.getModule('HSAmbrosia');
            if (!ambrosia) return;
            this.#lastSwap = now;
            this.#lastBellExpiry = bellExpiry ?? this.#lastBellExpiry;
            this.#lastEventExpiry = eventExpiry ?? this.#lastEventExpiry;
            const refusal = ambrosia.runWithLoadout(String(slotNumber), 'quarkLedger', settle,
                { requireRestore: true, skipActionOnFailure: true });
            if (refusal) {
                this.#logRefusal(refusal);
                return;
            }
            this.#lastRefusal = undefined;
            const reason = reset ? ` before the ${reset}` : mode === 'deadline' ? ' before the bonus dropped' : '';
            HSLogger.log(`Used the Quark loadout${reason}.`, this.context);
        } catch {
            this.#logRefusal('the game could not quote or settle the selected loadout');
        }
    }

    #readEventExpiry(): number | undefined {
        const api = HSModuleRegistry.getModule('HSGameDataAPI');
        const globalEvent = api?.getVanillaGlobalEvent();
        const eventTiming = window.__HS_getQuarkEventTiming?.();
        const ends: number[] = [];
        for (const buff of [globalEvent, ...(eventTiming?.pageBuffs ?? [])]) {
            if (buff && (buff.quark > 0 || (buff.oneMind > 0 && (api?.goldenQuark.getGQUpgradeEffect('oneMind', 'unlocked')
                || api?.goldenQuark.getGQUpgradeEffect('halfMind', 'unlocked'))))) ends.push(buff.end);
        }
        return pendingBonusExpiry(ends, eventTiming?.now ?? performance.timeOrigin + performance.now(), this.#lastEventExpiry);
    }

    #updateLedgerDisplay(): boolean {
        const visible = Boolean(document.getElementById('quarkLedgerSummary')?.getClientRects().length);
        const quote = window.__HS_calculateSingularityGoldenQuarks;
        const showReward = quote && visible && HSSettings.getSetting('showSingularityGQPreview').isEnabled()
            && Boolean(document.getElementById('quarkLedgerTable-goldenQuarks')?.getClientRects().length);
        const reward = showReward ? quote() : undefined;
        const rewardText = reward !== undefined && Number.isFinite(reward) ? `On Singularity +${formatQuarks(reward)}` : undefined;
        this.#showFooterDetail('goldenQuarks', rewardText, GQ_REWARD_DESCRIPTION);

        const showDebt = HSSettings.getSetting('showQuarkDebt').isEnabled();
        if (!showDebt) this.#showDebt();
        return showDebt && visible;
    }

    #showDebt(debt?: Record<QuarkLedgerCategory, number> | string): void {
        if (typeof debt === 'string') {
            this.#showDebtWarning(debt);
        } else if (this.#debtWarning) {
            this.#debtWarning.hidden = true;
        }
        const totals = typeof debt === 'string' ? undefined : debt;
        for (const category of DEBT_CATEGORIES) {
            const text = totals ? `HS debt ${formatQuarks(totals[category])}` : undefined;
            this.#showFooterDetail(category, text, DEBT_DESCRIPTION);
        }
    }

    #showFooterDetail(category: LedgerCategory, text?: string, description?: string): void {
        let detail = this.#footerDetails[category];
        if (text === undefined) {
            if (detail && !detail.hidden) {
                detail.hidden = true;
                if (category === 'primary') detail.previousElementSibling?.removeAttribute('title');
            }
            return;
        }
        const reset = document.getElementById(`quarkLedgerReset-${category}`);
        if (!reset?.parentElement) return;
        if (!detail?.parentElement?.contains(reset)) {
            const footer = document.createElement('span');
            footer.className = 'hs-quark-ledger-footer';
            detail = document.createElement('span');
            detail.className = 'hs-quark-ledger-detail';
            detail.title = description ?? '';
            reset.replaceWith(footer);
            if (category === 'primary') {
                // The game's fitText sizes its text to its parent, so give the countdown its own flex item.
                const resetSpace = document.createElement('span');
                resetSpace.className = 'hs-quark-ledger-reset';
                resetSpace.append(reset);
                footer.append(resetSpace, detail);
            } else {
                footer.append(reset, detail);
            }
            this.#footerDetails[category] = detail;
        }
        if (category === 'primary' && reset.parentElement?.title !== reset.textContent) {
            reset.parentElement?.setAttribute('title', reset.textContent);
        }
        detail.hidden = false;
        if (detail.textContent !== text) detail.textContent = text;
    }

    #showDebtWarning(message: string): void {
        const ledger = document.getElementById('quarkLedgerWrapper');
        if (!ledger) return;
        if (this.#debtWarning?.parentElement !== ledger) {
            this.#debtWarning = document.createElement('p');
            this.#debtWarning.className = 'hs-quark-ledger-warning';
            this.#debtWarning.setAttribute('role', 'status');
            ledger.prepend(this.#debtWarning);
        }
        const warning = this.#debtWarning;
        if (warning.hidden) warning.hidden = false;
        if (warning.textContent !== message) warning.textContent = message;
    }

    #logRefusal(reason: string): void {
        if (reason === this.#lastRefusal) return;
        this.#lastRefusal = reason;
        HSLogger.warn(`Quark Ledger loadout: ${escapeLogText(reason)}.`, this.context);
    }
}
