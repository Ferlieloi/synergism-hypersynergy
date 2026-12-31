import { HSGameDialogs } from "../../hs-core/dialogs/hs-game-dialogs";
import { HSGlobal } from "../../hs-core/hs-global";
import { HSLogger } from "../../hs-core/hs-logger";
import { HSModule } from "../../hs-core/module/hs-module";
import { HSModuleRegistry } from "../../hs-core/module/hs-module-registry";
import { HSSettings } from "../../hs-core/settings/hs-settings";
import { escapeLogText } from "../../hs-utils/hs-escape";
import { HSUtils } from "../../hs-utils/hs-utils";
import { autoOrbPurchase, cappedOrbBalance, MAX_ORB_SPEND_FRACTION } from "./hs-auto-orbs-plan";

const TICK_MS = 1000;

/**
 * Class: HSAutoOrbs
 * IsExplicitHSModule: Yes
 * Description:
 *     Opt-in top-up of Overflux Orbs at load and after the game's daily reset, with a 0.1% raw stock limit.
 *     Uses the game's normal Craft button, not Craft Max, so the powder conversion and other effects are vanilla.
 * Author: XxMolkxX
 */
export class HSAutoOrbs extends HSModule {
    #lastDay: string | undefined;
    #pendingLoad = true;
    #busy = false;

    async init(): Promise<void> {
        setInterval(() => {
            void this.#check().catch(error => HSLogger.error(`Auto-craft Orbs failed: ${escapeLogText(String(error))}`, this.context));
        }, TICK_MS);
        this.isInitialized = true;
    }

    /** Called at the start of a non-reset import. Vanilla loadSynergy replaces the seed array synchronously;
     * a refused import leaves it intact. Singularity/Exalt resets do not call this method. */
    onSaveImport(): void {
        const seed = HSGlobal.exposedPlayer?.seed;
        queueMicrotask(() => {
            if (seed && HSGlobal.exposedPlayer?.seed !== seed) this.#pendingLoad = true;
        });
    }

    #day(): string | undefined {
        const day = HSGlobal.exposedPlayer?.dayCheck;
        if (typeof day === 'string' && Number.isFinite(Date.parse(day))) return new Date(day).toISOString();
        if (day instanceof Date && Number.isFinite(day.getTime())) return day.toISOString();
        return undefined;
    }

    #ready(): boolean {
        return HSGlobal.General.isModFullyLoaded
            && HSSettings.getSetting('autoCraftOrbs')?.isEnabled() === true
            && HSUtils.isGameRunning()
            && !HSModuleRegistry.getModule('HSAutosing')?.isAutosingActive()
            && !HSModuleRegistry.getModule('HSHepteractDistributor')?.isDistributing();
    }

    async #check(): Promise<void> {
        if (this.#busy || !this.#ready()) return;
        if (!HSGlobal.exposedPlayer || !HSGameDialogs.isHookPatched()) {
            HSLogger.warnOnce('Auto-craft Orbs requires a patched game with the dialog hook.', this.context, 'autoOrbsMissingPatch');
            return;
        }
        const day = this.#day();
        if (!day || (!this.#pendingLoad && day === this.#lastDay)) return;
        if (!HSGameDialogs.isQueueIdle()) return;

        this.#busy = true;
        try {
            await HSGameDialogs.run('autoOrbs', {}, async session => {
                // The lock may have been held by another mod action. Re-read everything after acquiring it.
                if (!this.#ready() || !HSGameDialogs.isQueueIdle()) return;
                const player = HSGlobal.exposedPlayer;
                const currentDay = this.#day();
                if (!player || !currentDay || (!this.#pendingLoad && currentDay === this.#lastDay)) return;
                this.#lastDay = currentDay;
                this.#pendingLoad = false;
                // The same unlock gate as the vanilla Forge subtab (Tabs.ts).
                if (!player.unlocks?.hepteracts) return;
                const amount = autoOrbPurchase(player.highestSingularityCount, player.overfluxOrbs, player.wowAbyssals);
                if (amount === 0) return;
                const button = document.getElementById('hepteractToQuarkTrade') as HTMLButtonElement | null;
                if (!button || button.disabled) {
                    HSLogger.warn('Auto-craft Orbs skipped: the Craft button is unavailable.', this.context);
                    return;
                }
                const before = player.wowAbyssals;
                const orbsBefore = player.overfluxOrbs;
                // In the patched idle queue, Prompt is answered immediately and vanilla applies the trade in
                // the same task's microtasks. No player action or game tick can intervene before the purchase.
                if (!session.act({ prompt: { ok: String(amount) }, alert: 'dismiss' }, () => button.click())) return;
                await new Promise<void>(resolve => setTimeout(resolve, 0));
                if (this.#day() !== currentDay) return; // the purchase can schedule another vanilla daily check
                if (player.overfluxOrbs <= orbsBefore) {
                    HSLogger.warn('Auto-craft Orbs: the game did not complete the purchase.', this.context);
                } else if (before - player.wowAbyssals > before * MAX_ORB_SPEND_FRACTION) {
                    HSLogger.warn('Auto-craft Orbs: the observed stock decrease exceeded the planned limit.', this.context);
                } else {
                    const cap = cappedOrbBalance(player.highestSingularityCount);
                    HSLogger.log(`Auto-crafted ${amount.toExponential()} Orbs${player.overfluxOrbs >= cap ? ' (bonus capped)' : ' (0.1% budget)'}.`, this.context);
                }
            });
        } finally {
            this.#busy = false;
        }
    }
}
