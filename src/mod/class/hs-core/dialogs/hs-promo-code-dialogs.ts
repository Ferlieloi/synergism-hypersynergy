import { HSGlobal } from '../hs-global';
import { HSSettings } from '../settings/hs-settings';
import { HSDialogIdentity } from './hs-dialog-identity';
import type { HSHideableDialogKind } from './hs-hidden-dialogs';

const PREFIX = 'importexport.promocodes.';
const REWARDS = ['daily.message', 'daily.message2', 'add.calculatorMaxedQuarks', 'add.rewardQuarks'];

/**
 * Class: HSPromoCodeDialogs
 * IsExplicitHSModule: No
 * Description: Identifies redeemable promo-code dialogs without claiming other queued dialogs or amount prompts.
 * Author: XxMolkxX
 */
export class HSPromoCodeDialogs {
    // Bookmarklet fallback: the game's own Time preparation text proves that Cx11 is maxed.
    // Only the following timing Alert and success Alert may be skipped on that evidence.
    static #timeStage: 'timing' | 'result' | undefined;

    static install(): void {
        const prepare = () => {
            HSPromoCodeDialogs.#timeStage = undefined;
            if (HSSettings.getSetting('hidePromoCodeResults')?.isEnabled()) void HSDialogIdentity.ensureBuilt();
        };
        HSSettings.onStateChange(name => { if (name === 'hidePromoCodeResults') prepare(); });
        prepare();
    }

    /** The translation key of a dialog that can safely be answered, if any. */
    static answer(kind: HSHideableDialogKind, text: unknown): string | undefined {
        if (!HSSettings.getSetting('hidePromoCodeResults')?.isEnabled() || typeof text !== 'string') return;
        const matches = (key: string, suffix = false) => HSDialogIdentity.matches(PREFIX + key, text, suffix);
        const cx11 = HSGlobal.exposedPlayer?.cubeUpgrades?.[61];

        if (kind === 'confirm') {
            if (!matches('time.prepare', true) && !matches('time.prepareGoldenQuarks', true)) return;
            HSPromoCodeDialogs.#timeStage = undefined;
            const cookie = HSDialogIdentity.getText(PREFIX + 'time.maxedCookie');
            // Never auto-accept the timing challenge unless the game says it guarantees the rewards.
            if (!cookie || !HSDialogIdentity.normalize(text).endsWith(` ${cookie}`) || (cx11 !== undefined && cx11 !== 100)) return;
            HSPromoCodeDialogs.#timeStage = 'timing';
            return PREFIX + 'time.prepare';
        }

        for (const reward of REWARDS) {
            if (matches(reward, true)) return PREFIX + reward;
        }
        if (matches('time.confirm')) {
            const guaranteed = cx11 === 100 || (cx11 === undefined && HSPromoCodeDialogs.#timeStage === 'timing');
            HSPromoCodeDialogs.#timeStage = guaranteed ? 'result' : undefined;
            if (guaranteed) return PREFIX + 'time.confirm';
        }
        if (matches('time.won', true)) {
            const guaranteed = cx11 === 100 || (cx11 === undefined && HSPromoCodeDialogs.#timeStage === 'result');
            HSPromoCodeDialogs.#timeStage = undefined;
            if (guaranteed) return PREFIX + 'time.won';
        }
        return undefined;
    }
}
