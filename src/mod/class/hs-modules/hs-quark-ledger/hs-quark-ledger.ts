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
    #debtRows?: [HTMLTableRowElement, HTMLTableRowElement];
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
        if (!showDebt) this.#debtRows?.forEach(row => { row.hidden = true; });
        const debtVisible = showDebt && Boolean(ledger?.getClientRects().length);
        const now = performance.now();
        const settle = window.__HS_settleQuarksInActiveLoadout;
        const auto = HSSettings.getSetting('autoQuarkLoadout').isEnabled() && Boolean(settle)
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
                    const debt = quarkLedgerDebt(quote(tree, true));
                    this.#showDebt(formatQuarks(debt.primary), formatQuarks(debt.miscellaneous));
                } else {
                    this.#showDebt('Update your game patch to see Quark debt.');
                }
            }
            if (!canCollect || !settle) return;

            const active = quote();
            const gain = extraQuarksFromLoadout(active, quote(tree));
            if (!shouldCollectQuarks(gain, active.credited, elapsed, expiring)) return;

            const ambrosia = HSModuleRegistry.getModule('HSAmbrosia');
            if (!ambrosia) return;
            this.#lastSwap = now;
            if (Number.isFinite(bellExpiry)) this.#lastBellExpiry = bellExpiry;
            if (Number.isFinite(eventExpiry)) this.#lastEventExpiry = eventExpiry;
            const refusal = ambrosia.runWithLoadout(String(slotNumber), 'quarkLedger', settle,
                { requireRestore: true, skipActionOnFailure: true });
            if (refusal) {
                this.#logRefusal(refusal);
                return;
            }
            this.#lastRefusal = undefined;
            HSLogger.log(`Used the Quark loadout${expiring ? ' before the bonus dropped' : ''}.`, this.context);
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

    #showDebt(primary: string, miscellaneous?: string): void {
        const body = document.querySelector<HTMLTableSectionElement>('#quarkLedgerSummary tbody');
        if (!body) return;
        if (this.#debtRows?.[0].parentElement !== body) {
            const insertRow = () => {
                const row = body.insertRow();
                row.style.color = 'var(--grey-color, #aaa)';
                row.title = 'Quarks already awarded above what your Quark loadout would earn with no events or bells.';
                const label = document.createElement('th');
                label.scope = 'row';
                row.appendChild(label);
                row.insertCell();
                return row;
            };
            this.#debtRows = [insertRow(), insertRow()];
        }
        const updateRow = (row: HTMLTableRowElement, label: string, value: string) => {
            if (row.cells[0].textContent !== label) row.cells[0].textContent = label;
            if (row.cells[1].textContent !== value) row.cells[1].textContent = value;
        };
        const [primaryRow, miscRow] = this.#debtRows;
        primaryRow.hidden = false;
        miscRow.hidden = miscellaneous === undefined;
        updateRow(primaryRow, miscRow.hidden ? 'HS Quark debt' : 'HS Primary Quark debt', primary);
        updateRow(miscRow, 'HS Miscellaneous Quark debt', miscellaneous ?? '');
    }

    #logRefusal(reason: string): void {
        if (reason === this.#lastRefusal) return;
        this.#lastRefusal = reason;
        HSLogger.warn(`Quark Ledger loadout: ${escapeLogText(reason)}.`, this.context);
    }
}
