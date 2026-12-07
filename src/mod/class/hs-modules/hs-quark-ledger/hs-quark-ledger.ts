import { HSGameDialogs } from '../../hs-core/dialogs/hs-game-dialogs';
import { HSGlobal } from '../../hs-core/hs-global';
import { HSLogger } from '../../hs-core/hs-logger';
import { HSModule } from '../../hs-core/module/hs-module';
import { HSModuleRegistry } from '../../hs-core/module/hs-module-registry';
import { HSSettings } from '../../hs-core/settings/hs-settings';
import { escapeLogText } from '../../hs-utils/hs-escape';
import { HSUtils } from '../../hs-utils/hs-utils';
import { HSAmbrosiaHelper } from '../hs-ambrosia/hs-ambrosia-helper';
import { extraQuarksFromLoadout, pendingBonusExpiry, quarkLedgerDebt, QUARK_SWAP_COOLDOWN_MS, shouldCollectQuarks } from './hs-quark-ledger-gains';

const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const largeFormatter = new Intl.NumberFormat(undefined, { notation: 'scientific', maximumFractionDigits: 2 });
const formatQuarks = (value: number) => (value >= 1e15 ? largeFormatter : formatter).format(value);

/**
 * Class: HSQuarkLedger
 * IsExplicitHSModule: Yes
 * Description: Shows Quark debt and optionally collects gains in the configured Quark loadout.
 * Author: XxMolkxX
 */
export class HSQuarkLedger extends HSModule {
    #debtRow?: HTMLTableRowElement;
    #lastSwap = -Infinity;
    #lastBellExpiry = 0;
    #lastEventExpiry = 0;
    #lastRefusal?: string;

    async init(): Promise<void> {
        if (!HSGlobal.exposedPlayer && !window.__HS_PATCH_REPORT?.player) return;
        window.setInterval(() => this.#update(), 500);
    }

    #update(): void {
        if (!HSUtils.isGameRunning()) return;
        const player = HSGlobal.exposedPlayer;
        if (!player?.quarkLedger) return;
        const showDebt = HSSettings.getSetting('showQuarkDebt').isEnabled();
        const ledger = document.getElementById('quarkLedgerSummary');
        if (this.#debtRow) this.#debtRow.hidden = !showDebt;
        const debtVisible = showDebt && Boolean(ledger?.getClientRects().length);
        const now = performance.now();
        const auto = HSSettings.getSetting('autoQuarkLoadout').isEnabled() && Boolean(window.__HS_settleQuarks)
            && !HSModuleRegistry.getModule('HSAutosing')?.isAutosingActive()
            && !HSModuleRegistry.getModule('HSHepteractDistributor')?.isDistributing() && HSGameDialogs.isQueueIdle();

        const bellExpiry = auto ? pendingBonusExpiry(window.__HS_consumables?.HAPPY_HOUR_BELL?.ends ?? [], Date.now(), this.#lastBellExpiry) : Infinity;
        const eventExpiry = auto ? this.#readEventExpiry() : Infinity;
        const expiring = Number.isFinite(Math.min(bellExpiry, eventExpiry));
        const elapsed = now - this.#lastSwap;
        const canCollect = auto && (expiring || elapsed >= QUARK_SWAP_COOLDOWN_MS);
        if (!debtVisible && !canCollect) return;

        const loadout = HSSettings.getSetting('autosingQuarkLoadout').getValue();
        if (typeof loadout !== 'string' || !loadout) {
            if (debtVisible) this.#showDebt('Set Auto-Sing → Ambrosia loadouts → Quark.');
            return;
        }

        const quote = window.__HS_getQuarkLedgerQuote;
        const validate = window.__HS_validateBlueberryTree;
        if (!quote || !validate) {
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
                const debt = window.__HS_PATCH_REPORT?.quarkLedgerNoEventQuote
                    ? formatQuarks(quarkLedgerDebt(quote(tree, true)))
                    : 'Update your game patch to see Quark debt.';
                this.#showDebt(debt);
            }
            if (!canCollect) return;

            const projected = quote(tree);
            const gain = extraQuarksFromLoadout(quote(), projected);
            const credited = projected.credited.primary + projected.credited.miscellaneous;
            if (!shouldCollectQuarks(gain, credited, elapsed, expiring)) return;

            const ambrosia = HSModuleRegistry.getModule('HSAmbrosia');
            if (!ambrosia) return;
            this.#lastSwap = now;
            if (Number.isFinite(bellExpiry)) this.#lastBellExpiry = bellExpiry;
            if (Number.isFinite(eventExpiry)) this.#lastEventExpiry = eventExpiry;
            const refusal = ambrosia.runWithLoadout(String(slotNumber), 'quarkLedger', () => window.__HS_settleQuarks?.(),
                { requireRestore: true, skipActionOnFailure: true });
            if (refusal) {
                this.#logRefusal(refusal);
                return;
            }
            this.#lastRefusal = undefined;
            HSLogger.log(`Collected ${formatQuarks(gain)} extra Quarks${expiring ? ' before the bonus dropped' : ''}.`, this.context);
        } catch {
            this.#logRefusal('the game could not quote or settle the selected loadout');
        }
    }

    #readEventExpiry(): number {
        const api = HSModuleRegistry.getModule('HSGameDataAPI');
        const event = api?.getVanillaGlobalEvent();
        if (!event) return Infinity;
        const expiry = pendingBonusExpiry([event.end], performance.timeOrigin + performance.now(), this.#lastEventExpiry);
        if (!Number.isFinite(expiry)) return Infinity;
        const oneMind = event.oneMind > 0 && (api?.goldenQuark.getGQUpgradeEffect('oneMind', 'unlocked')
            || api?.goldenQuark.getGQUpgradeEffect('halfMind', 'unlocked'));
        return event.quark > 0 || oneMind ? expiry : Infinity;
    }

    #showDebt(value: string): void {
        const body = document.querySelector<HTMLTableSectionElement>('#quarkLedgerSummary tbody');
        if (!body) return;
        if (!this.#debtRow?.isConnected) {
            this.#debtRow = body.insertRow();
            this.#debtRow.style.color = 'var(--grey-color, #aaa)';
            this.#debtRow.title = 'Quarks already awarded above what your Quark loadout would earn with no events or bells.';
            const label = document.createElement('th');
            label.scope = 'row';
            label.textContent = 'HS Quark debt';
            this.#debtRow.appendChild(label);
            this.#debtRow.insertCell();
        }
        const cell = this.#debtRow.cells[1];
        if (cell.textContent !== value) cell.textContent = value;
    }

    #logRefusal(reason: string): void {
        if (reason === this.#lastRefusal) return;
        this.#lastRefusal = reason;
        HSLogger.warn(`Quark Ledger loadout: ${escapeLogText(reason)}.`, this.context);
    }
}
