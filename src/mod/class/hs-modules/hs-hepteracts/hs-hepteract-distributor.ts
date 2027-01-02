import { adviceStamp, craftShare, HSPlatonicShortage, needsOfferingFarm, waitingOnProduction, type CraftBatch } from './hs-hepteract-advice';
import { HSHepteractAdvisor } from './hs-hepteract-advisor';
import { CUBE_VIEW } from "../../../types/module-types/hs-gamestate-types";
import { HSElementHooker } from "../../hs-core/hs-elementhooker";
import { c15Functions } from "../../hs-core/gds/hs-gamedata-tables";

import { HSGlobal } from "../../hs-core/hs-global";
import { HSCorruptionLevel } from "../../hs-core/hs-corruption-level";
import { HSLogger } from "../../hs-core/hs-logger";
import { HSTooltip } from "../../hs-core/hs-tooltip";
import { HSUI } from "../../hs-core/hs-ui";
import { HSModule, type HSModuleOptions } from "../../hs-core/module/hs-module";
import { HSModuleRegistry } from "../../hs-core/module/hs-module-registry";
import { HSSettings } from "../../hs-core/settings/hs-settings";
import { HSNumberParser } from "../../hs-utils/hs-number-parser";
import { HSUtils } from "../../hs-utils/hs-utils";

import { planReducers, type CostMultiplierWith } from "./hs-hepteract-loadouts";
import type { HepteractKeys } from "../../../types/data-types/hs-player-savedata";
import { hepteractCraftAmount, HepteractPlan, HepteractPlanState, HepteractPlanType, planHepteractDistribution } from "./hs-hepteract-distributor-plan";
import { HEPTERACT_DATA, HepteractState, readHepteract } from "./hs-hepteract-state";
import { escapeLogText } from "../../hs-utils/hs-escape";
import distributorCSS from "inline:../../../resource/css/module/hs-hepteract-distributor.css";

type HepteractKey = Exclude<HepteractKeys, 'quark'>;

interface HepteractInfo {
    key: HepteractKey;
    label: string;
    unlockReward: keyof typeof c15Functions;
}

// In the forge's order. The Quark hepteract has no row, as in quick expand: it also spends quarks.
const HEPTERACTS: HepteractInfo[] = [
    { key: 'chronos', label: 'Chronos', unlockReward: 'hepteractsUnlocked' },
    { key: 'hyperrealism', label: 'Hyperrealism', unlockReward: 'hepteractsUnlocked' },
    { key: 'challenge', label: 'Challenge', unlockReward: 'challengeHepteractUnlocked' },
    { key: 'abyss', label: 'Abyss', unlockReward: 'abyssHepteractUnlocked' },
    { key: 'accelerator', label: 'Accelerator', unlockReward: 'acceleratorHepteractUnlocked' },
    { key: 'acceleratorBoost', label: 'Accelerator Boost', unlockReward: 'acceleratorBoostHepteractUnlocked' },
    { key: 'multiplier', label: 'Multiplier', unlockReward: 'multiplierHepteractUnlocked' },
];

/** One of the game's own on/off buttons: its state is read from the live player, and changed by clicking it. */
interface GameSwitch {
    id: string;
    isOn: (player: any) => boolean;
}

const hepteractAuto = (key: string): GameSwitch => ({ id: `${key}HepteractAuto`, isOn: player => player.hepteracts?.[key]?.AUTO === true });
// Every hepteract's Auto, the Quark one included: at an ascension, each type with Auto on gets the same amount
const HEPTERACT_AUTOS: GameSwitch[] = [...HEPTERACTS.map(info => info.key), 'quark'].map(hepteractAuto);
const ORBS_AUTO: GameSwitch = { id: 'hepteractToQuarkTradeAuto', isOn: player => player.overfluxOrbsAutoBuy === true };
const CRAFT_AUTOMATIONS = [...HEPTERACT_AUTOS, ORBS_AUTO];
// With it on, the game only ascends once Challenge 10 is completed again, and asks a Confirm
const AUTO_CHALLENGE: GameSwitch = { id: 'toggleAutoChallengeStart', isOn: player => player.autoChallengeRunning };
const ASCENSION_CONFIRMATION: GameSwitch = { id: 'toggle31', isOn: player => player.toggles?.[31] === true };
// What the game also does at each ascension (Reset.ts): suspended for the Distributor's own ascensions
const CUBE_AUTOS: GameSwitch[] = [
    { id: 'openCubes', isOn: player => player.autoOpenCubes === true },
    { id: 'openTesseracts', isOn: player => player.autoOpenTesseracts === true },
    { id: 'openHypercubes', isOn: player => player.autoOpenHypercubes === true },
    { id: 'openPlatonicCube', isOn: player => player.autoOpenPlatonicsCubes === true },
];
const ASCENSION_AUTOMATIONS: GameSwitch[] = [
    ...CUBE_AUTOS,
    { id: 'toggleAutoCubeUpgrades', isOn: player => player.autoCubeUpgradesToggle === true },
    { id: 'toggleAutoPlatonicUpgrades', isOn: player => player.autoPlatonicUpgradesToggle === true },
    { id: 'tesseractautobuytoggle', isOn: player => player.tesseractAutoBuyerToggle === true },
];

// Only the confirmed reset itself is synchronous. Never keep this set while
// waiting for the worker, a material retry, or verification of a craft.
function deferCubeOpening(reset: () => void): void {
    const previous = window.__HS_deferCubeOpening;
    if (previous === undefined) return reset(); // Older patch, switches already suspended.
    window.__HS_deferCubeOpening = true;
    try { reset(); }
    finally { window.__HS_deferCubeOpening = previous; }
}

const ORB_COST = 250000;
const OPENED_CLASS = 'hs-hept-distributor-opened';
const SETTLE_TIME_LIMIT_MS = 2000;
// With hepteracts to keep, the run spends that fraction of the stock less than what is above them. The game takes
// floor(stock x percentage / 100): on a large stock, the float rounding of a share can come out a few thousand
// hepteracts above it, enough to end just under a power of ten, which the bonuses counted in digits would lose
const KEEP_SAFETY = 1e-12;
// The game caps the hepteracts owned at 1e300 (Reset.ts)
const MAX_KEEP_EXPONENT = 300;
const ASCENSION_WARNING = 'Distribute ascends several times in a row: your current ascension ends.';
// The feature in a few lines, shown by the "?" after the panel's title. Each control has its own tooltip
const HELP_LINES = [
    'Optimiser targets AOAG, then hepteracts per second outside Exalts. It uses the full wallet, independent of Keep and the ratios.',
    'Payout includes redeemed Add time. Bank before bells or events end if advised. “Ascend within” means banking now is within 1% of the best projected gain.',
    'Opening cubes alone needs at least 0.1% projected gain, except when a bonus is about to expire.',
    'After AOAG, it compares partial fills and revisits cube openings as the timer grows. Cookie 13 can reward holding hepteracts.',
    'Hover Tips to compare estimated hepts/s from corruption and ant settings. These suggestions never change your settings.',
    'The rough AOAG time assumes active play. PU20 excludes the final rune offerings. Estimates run only while viewing the Optimiser.',
    'Before AOAG, choose Active for prompt reinvestment or Inactive for longer farms. Both reprice when you ascend.',
    'Choose Workers while stopped. Auto adapts to your device. Lower it if the game slows down.',
    'Complete suggested challenges manually in order. Numbers are total clears. Turn Auto Challenge off and use Retry on C10. For single clears turn Retry off.',
    'Set your cube build in Ascension loadout auto-switch. For EX10 idle time set Bar fills. Click the Auto-buy warning to find a cheaper crafting build in Ratios. Each swap resets bar progress.',
    'Supports ordinary runs and EX1–EX10. EX7 is advice only. In EX2, turn off Auto Platonic Upgrades to keep the 2× cube bonus until Omega is worth buying.',
    'EX3 includes the speed penalty. Skip C10 inside C15 to avoid spending an ascension on exit.',
    'Total includes the payout. Near AOAG, wait for the full Abyss cost. Expand a plan to see the exact order.',
    'From S1, Auto-buy uses extra crafting ascensions after Ascend or Shift+A with C10. It pauses Auto Challenge while buying. Push C15 and buy the rune yourself.',
    'Without instant Powder, tick Last ascension of the day before your final manual C10 reward. It prices Orbs for local midnight, then clears.',
    'For P4x2–4 it temporarily crafts at corruption 0 for offerings, then returns to farming corruption. Auto Warp can move Orb purchases after these upgrades.',
    'Platonic purchases use available cubes before Smart open. If a level stalls, check Last Auto-buy. Challenge advice uses what you bought.',
    'Auto-buy can wait up to 6 extra seconds per order for offerings or obtainium after crafting, or 12 in EX10.',
    'From S10, Smart open replaces cube percentages on Ascend with C10, Auto Ascend and C11–15 resets. Only a manual reward can trigger Auto-buy.',
    'Smart open keeps each Ambrosia bonus and saves for the next digit when opening adds little. Click it to edit the game’s saved percentage.',
    'After AOAG, a note warns when gaining a digit would sharply reduce a large Platonic opening.',
    'If a C15 plan suggests a longer C9, set the advised corruption before exiting C15. Retry C9 after the other challenges.',
    'Until Abyss unlocks, the optimiser compares hepteract income. A separate prompt tells you when to push C15.',
    'If Auto Cube Upgrades would spend the PU20 cubes, wait for a larger payout or pause that Auto.',
    'You can sacrifice ants while waiting for offerings. If a discounted purchase stops, use the reducer build to finish it.',
    'Spends your hepteracts between the hepteract types, following your ratios.',
    'A ratio is what a type\'s balance should be worth in hepteracts (its units x the hepteracts one unit costs), compared with the others: 4 and 1 means four times as many hepteracts. 0 leaves a type alone.',
    'Each step goes to the type furthest behind its ratio: its meter is filled, or expanded then filled. It stops when that type can\'t pay.',
    'It crafts through the game\'s Auto craft, so only hepteracts are spent. For that it ascends several times in a row: your current ascension ends.',
    'Distribute on manual ascension uses the new rewards when you Ascend or press Shift+A.',
    'Keep: a power of ten of hepteracts is never spent (some bonuses count the hepteracts you own). It follows your stock as it grows. Orbs and ratios run on what is above it.',
    'Orbs: that part of your hepteracts buys Overflux Orbs first.',
    'Your Auto switches, autocraft percentage and ascension confirmation are put back at the end.',
];

/**
 * Class: HSHepteractDistributor
 * IsExplicitHSModule: Yes
 * Description:
 *     The Hepteract Distributor, a panel in the Hepteract Forge opened by a button on the forge's welcome line
 *     (it then takes the place of the forge's three intro lines).
 *     It spends the owned hepteracts on the hepteract types so that what their balances are worth in hepteracts
 *     follows the ratios the player set (the rule is in hs-hepteract-distributor-plan.ts). A percentage can go to Overflux Orbs first.
 *     A power of ten can be kept: Orbs and ratios only spend what is above it (Cx13 and the ambrosia hybrid modules
 *     count the hepteracts owned, by powers of ten). It is saved as a distance below the stock's own power of
 *     ten, so it follows the stock.
 *     Crafting goes through the game's own Auto craft, which runs at an ascension and takes no other resource
 *     than hepteracts: the Distributor ascends once per type, with only that type's Auto on and the game's
 *     autocraft percentage set to that type's exact share. The player's switches and percentage are put back
 *     at the end. Needs the live player object (patched game).
 *     "Use singularity reducers and Talisman Power" (off by default): for the time of the crafts, the ambrosia
 *     tree is replaced by one holding the singularity reducers (HSAmbrosia.prepareSingReducerSwap), so
 *     hepteracts cost less. That tree also gets Talisman Power where it lowers the cost, and "Also when only
 *     Talisman Power can be added" (off by default) loads it when no reducer can be added.
 * Author: Shewchou
 */
export class HSHepteractDistributor extends HSModule {
    #tab?: HTMLElement;
    #openButton?: HTMLButtonElement;
    #panel?: HTMLElement;
    #advisor?: HSHepteractAdvisor;
    #status?: HTMLElement;
    #controls: (HTMLButtonElement | HTMLInputElement)[] = [];
    #distributeButton?: HTMLButtonElement;
    #matchButton?: HTMLButtonElement;
    #ratioInputs = new Map<HepteractKey, HTMLInputElement>();
    #cells = new Map<HepteractKey, HTMLElement>();
    #orbsIcon?: HTMLElement;
    #keepIcon?: HTMLElement;
    #keepInput?: HTMLInputElement;

    #ratios: Partial<Record<HepteractKey, number>> = {};
    #shown = false;
    #running = false;

    isDistributing(): boolean {
        return this.#running;
    }

    // Auto Orbs must also wait while the worker prices a confirmed manual reward.
    isWalletBusy(): boolean {
        return this.#running || !!this.#advisor?.hasActiveOrder;
    }
    // The "not available" line currently in the status, if any
    #shownReason?: string;

    constructor(moduleOptions: HSModuleOptions) {
        super(moduleOptions);
    }

    async init(): Promise<void> {
        HSLogger.log('Initialising HSHepteractDistributor module', this.context);
        this.#ratios = this.#loadRatios();

        // On Steam the panel can be built before the game draws its sprites, and the icon set is changed in
        // Settings: the forge coming on screen is when the copies have to be right
        HSModuleRegistry.getModule('HSGameState')?.subscribeSubtab('CUBE_VIEW', CUBE_VIEW.HEPTERACT_FORGE, (isActive) => {
            if (isActive) this.#refreshIcons();
        });

        // Shown by the enableHepteractDistributor setting's action (HSSettings.syncSettings)
        this.isInitialized = true;
    }

    async showDistributor(): Promise<void> {
        this.#shown = true;
        this.#tab ??= await HSElementHooker.HookElement('#cubeTab7') ?? undefined;
        // Turned off again while waiting for the forge
        if (!this.#shown || !this.#tab) return;

        HSUI.injectStyle(distributorCSS, 'hs-hept-distributor-css');
        this.#openButton ??= this.#buildOpenButton();
        this.#panel ??= this.#buildPanel();
        this.#tab.prepend(this.#openButton, this.#panel);
        this.#setOpened(HSSettings.getSetting('hepteractDistributorOpen').getValue() === true, false);
    }

    hideDistributor(): void {
        this.#advisor?.stop();
        this.#shown = false;
        this.#openButton?.remove();
        this.#panel?.remove();
        this.#tab?.classList.remove(OPENED_CLASS);
    }

    // ── Panel ────────────────────────────────────────────────────────────────────────────────────────

    #buildOpenButton(): HTMLButtonElement {
        const button = document.createElement('button');
        button.id = 'hs-hept-distributor-open';
        button.type = 'button';
        button.textContent = 'Distributor';
        button.title = 'Hepteract Distributor: spend your hepteracts on the hepteract types following ratios';
        button.addEventListener('click', () => this.#setOpened(true));
        return button;
    }

    #buildPanel(): HTMLElement {
        const panel = document.createElement('div');
        panel.id = 'hs-hept-distributor';
        // What makes it unavailable (an Exalt, autosing) changes while the panel stays open
        panel.addEventListener('mouseenter', () => {
            this.#refreshAvailability();
            // The stock changes at each ascension: the mouse is over the panel before the field is read
            this.#refreshKeepField();
        });

        const minimize = document.createElement('button');
        minimize.id = 'hs-hept-distributor-minimize';
        minimize.type = 'button';
        minimize.textContent = '–';
        minimize.title = 'Minimize';
        minimize.addEventListener('click', () => this.#setOpened(false));
        panel.appendChild(minimize);

        const title = document.createElement('div');
        title.className = 'hs-hept-distributor-title';
        title.textContent = 'Hepteract Distributor';
        const help = document.createElement('span');
        help.className = 'hs-hept-distributor-help';
        help.textContent = '?';
        HSTooltip.set(help, { html: HSTooltip.list(HELP_LINES), delay: 0 });
        title.appendChild(help);
        panel.appendChild(title);

        const cells = document.createElement('div');
        cells.className = 'hs-hept-distributor-cells';

        for (const info of HEPTERACTS) {
            const cell = document.createElement('label');
            cell.className = 'hs-hept-distributor-cell';
            cell.appendChild(HSHepteractDistributor.#iconSlot());

            const input = document.createElement('input');
            input.type = 'number';
            input.min = '0';
            input.step = 'any';
            input.setAttribute('aria-label', `${info.label} ratio`);
            input.value = HSHepteractDistributor.#shownRatio(this.#ratios[info.key] ?? 0);
            input.addEventListener('input', () => {
                const value = parseFloat(input.value);
                this.#ratios[info.key] = Number.isFinite(value) && value > 0 ? value : 0;
                this.#saveRatios();
            });
            // Once the player is done typing (blur or Enter), not at each key
            input.addEventListener('change', () => {
                input.value = HSHepteractDistributor.#shownRatio(this.#ratios[info.key] ?? 0);
            });
            cell.appendChild(input);

            cells.appendChild(cell);
            this.#cells.set(info.key, cell);
            this.#ratioInputs.set(info.key, input);
            this.#controls.push(input);
        }

        const orbsCell = document.createElement('label');
        orbsCell.className = 'hs-hept-distributor-cell hs-hept-distributor-dotted';
        orbsCell.title = 'This part of your hepteracts buys Overflux Orbs first (250,000 each). The ratios run on what is left.';
        this.#orbsIcon = HSHepteractDistributor.#iconSlot();
        orbsCell.appendChild(this.#orbsIcon);
        const orbsField = document.createElement('span');
        orbsField.className = 'hs-hept-distributor-field';
        const orbsInput = document.createElement('input');
        orbsInput.type = 'number';
        orbsInput.min = '0';
        orbsInput.max = '100';
        orbsInput.step = 'any';
        orbsInput.setAttribute('aria-label', 'Percentage of hepteracts for Overflux Orbs');
        orbsInput.value = String(this.#orbsPercent());
        orbsInput.addEventListener('input', () => {
            const value = parseFloat(orbsInput.value);
            HSSettings.getSetting('hepteractDistributorOrbsPercent')
                .setValue(Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0);
        });
        orbsInput.addEventListener('change', () => { orbsInput.value = String(this.#orbsPercent()); });
        orbsField.append(orbsInput, '% first');
        orbsCell.appendChild(orbsField);
        // Bought first, so shown first
        cells.prepend(orbsCell);
        this.#controls.push(orbsInput);

        const keepCell = document.createElement('label');
        keepCell.className = 'hs-hept-distributor-cell hs-hept-distributor-separated';
        keepCell.title = 'These hepteracts are never spent: Orbs and ratios run on what is above them.\n'
            + 'Cx13 (cube gain) and the ambrosia Cube-Quark and Cube-Luck hybrid modules count the hepteracts you own, '
            + 'by powers of ten, so the field takes the exponent: 15 keeps 1e15.\n'
            + 'It follows your stock: 15 typed while you own 3.4e16 (one power of ten below) becomes 16 once you own 1e17. '
            + 'At most every digit you own: an exponent above your stock\'s is brought down to it.\n'
            + 'Empty keeps nothing. The greyed value is only a suggestion, one power of ten below what you own: '
            + 'at most a tenth of your hepteracts, for one digit less.';
        this.#keepIcon = HSHepteractDistributor.#iconSlot();
        keepCell.appendChild(this.#keepIcon);
        const keepField = document.createElement('span');
        keepField.className = 'hs-hept-distributor-field';
        const keepInput = document.createElement('input');
        keepInput.type = 'number';
        keepInput.min = '1';
        keepInput.max = String(MAX_KEEP_EXPONENT);
        keepInput.step = '1';
        keepInput.setAttribute('aria-label', 'Hepteracts to keep, as a power of ten');
        keepInput.addEventListener('input', () => {
            // Saved as the distance to the stock's power of ten, so the reserve follows the stock as it grows.
            // Above the stock's own power: every digit it has (distance 0)
            const typed = Math.floor(parseFloat(keepInput.value));
            const stock = HSHepteractDistributor.#stockExponent(HSHepteractDistributor.#ownedHepteracts());
            HSSettings.getSetting('hepteractDistributorKeep')
                .setValue(Number.isFinite(typed) && typed >= 1 && Number.isFinite(stock) ? Math.max(0, stock - typed) : -1);
        });
        keepInput.addEventListener('change', () => this.#refreshKeepField(true));
        keepField.append('Keep 1e', keepInput);
        keepCell.appendChild(keepField);
        // Set aside before the Orbs
        cells.prepend(keepCell);
        this.#keepInput = keepInput;
        this.#refreshKeepField(true);
        this.#controls.push(keepInput);

        type OptionSetting = 'hepteractDistributorUseReducers' | 'hepteractDistributorTalismanAlone' | 'hepteractDistributorAllowPartial';
        // Centred as one block, rows left-aligned, so a sub-option's indent lines up under its parent's text.
        // A sub-option is only shown while the option above it is ticked (CSS)
        const options = document.createElement('div');
        options.className = 'hs-hept-distributor-options';
        const option = (text: string, hint: string, setting: OptionSetting, subOption = false) => {
            const label = document.createElement('label');
            label.className = subOption ? 'hs-hept-distributor-option hs-hept-distributor-suboption' : 'hs-hept-distributor-option';
            label.title = hint;
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = HSSettings.getSetting(setting).getValue() === true;
            checkbox.addEventListener('change', () => {
                HSSettings.getSetting(setting).setValue(checkbox.checked);
            });
            label.append(checkbox, text);
            options.appendChild(label);
            this.#controls.push(checkbox);
            return checkbox;
        };
        const reducers = option('Use singularity reducers and Talisman Power',
            'For Ratios and Optimiser Auto-buy, temporarily switch to a cheaper tree with singularity reducers '
            + '(reducer 1 outside an Exalt, reducer 2 inside), so hepteracts cost less. Your own tree is loaded back at the end.\n'
            + 'As at any loadout load, the progress of your ambrosia bars is lost.\n'
            + 'Needs the reducers unlocked, enough ambrosia and blueberries for them alone, and a loaded ambrosia loadout.\n'
            + 'With the Horseshoe shop upgrade, that tree also gets as much Talisman Power as the ambrosia left pays for: '
            + 'it lowers every singularity penalty a little more.',
            'hepteractDistributorUseReducers');
        const talisman = option('Also swap when only Talisman Power can be added',
            'Off: the tree is only replaced when it adds a singularity reducer.\n'
            + 'On: also when it can\'t (reducers already in your tree, locked, too expensive, or of no use here), '
            + 'to raise Talisman Power alone. With the Horseshoe shop upgrade, hepteracts then cost a fraction of a percent less, '
            + 'and the progress of your ambrosia bars is lost for it.',
            'hepteractDistributorTalismanAlone', true);
        option('Allow partly filled meters',
            'Off: only whole steps, so every meter ends full, and what can\'t pay a whole step stays unspent.\n'
            + 'On: what is left goes into the hepteract furthest behind anyway. It only expands when at least what the '
            + 'expansion consumes can be crafted back, so a balance never goes down.',
            'hepteractDistributorAllowPartial');

        if (window.__HS_PATCH_REPORT?.manualAscension) {
            const settingName = 'hepteractDistributorOnAscension';
            const setting = HSSettings.getSetting(settingName);
            const label = document.createElement('label');
            label.title = setting.getDefinition().settingHelpText ?? '';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = setting.isEnabled();
            checkbox.addEventListener('change', () => checkbox.checked ? setting.enable() : setting.disable());
            HSSettings.onStateChange(name => {
                if (name === settingName) checkbox.checked = setting.isEnabled();
            });
            label.append(checkbox, setting.getDefinition().settingDescription);
            options.appendChild(label);
            this.#controls.push(checkbox);
        }

        const actions = document.createElement('div');
        actions.className = 'hs-hept-distributor-actions';
        const button = (text: string, hint: string, onClick: () => void): HTMLButtonElement => {
            const element = document.createElement('button');
            element.type = 'button';
            element.textContent = text;
            element.title = hint;
            element.addEventListener('click', onClick);
            actions.appendChild(element);
            this.#controls.push(element);
            return element;
        };
        this.#distributeButton = button('Distribute',
            'Spend your hepteracts following the ratios.\n'
            + 'The game only crafts without the other resources at an ascension: the Distributor ascends once to collect '
            + 'your ascension\'s reward, then once per hepteract it crafts, with only that one\'s Auto on.\n'
            + 'Your Auto switches, the autocraft percentage and the ascension confirmation are put back as they were.',
            () => void this.#distribute());
        this.#matchButton = button('Match current', 'Set the ratios from what the current capacities are worth in hepteracts, without spending anything.', () => this.#matchCurrent());
        button('Reset', 'Set every ratio to 0.', () => this.#resetRatios());

        const warning = document.createElement('div');
        warning.className = 'hs-hept-distributor-warning';
        warning.textContent = ASCENSION_WARNING;

        this.#status = document.createElement('div');
        this.#status.className = 'hs-hept-distributor-status';

        this.#advisor = new HSHepteractAdvisor((...args) => this.#craftOrder(...args), () => {
            buttons[0].click();
            // The Talisman-only option is hidden until its parent is enabled.
            const input = reducers.checked ? talisman : reducers;
            const label = input.parentElement!;
            label.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            input.focus({ preventScroll: true });
            label.animate([{ backgroundColor: '#ffc67355', outline: '1px solid #ffc673' },
                { backgroundColor: 'transparent', outline: '1px solid transparent' }], { duration: 1800, easing: 'ease-in' });
        });
        const tabs = document.createElement('div');
        tabs.className = 'hs-hept-tabs';
        const ratios = document.createElement('section');
        ratios.id = 'hs-hept-ratios';
        ratios.append(cells, options, actions, warning, this.#status);
        const optimiser = this.#advisor.panel;
        const buttons = [ratios, optimiser].map((page, i) => {
            const button = document.createElement('button');
            button.id = i ? 'hs-hept-tab-optimiser' : 'hs-hept-tab-ratios';
            button.type = 'button';
            button.textContent = i ? 'Optimiser' : 'Ratios';
            button.setAttribute('aria-controls', page.id);
            button.onclick = () => {
                ratios.hidden = page !== ratios;
                optimiser.hidden = page !== optimiser;
                for (const tab of buttons) tab.setAttribute('aria-pressed', String(tab === button));
            };
            return button;
        });
        tabs.append(...buttons);
        panel.append(tabs, ratios, optimiser);
        buttons[0].click();
        return panel;
    }

    static #iconSlot(): HTMLElement {
        const slot = document.createElement('span');
        slot.className = 'hs-hept-distributor-icon';
        return slot;
    }

    /**
     * The game's icons are sprites set as inline styles on its own images, and change with the icon set:
     * copied again each time the panel opens and each time the forge is shown.
     * Does nothing before the panel is built.
     */
    #refreshIcons(): void {
        const copy = (slot: HTMLElement | null | undefined, image: Element | null | undefined, label: string) => {
            if (!slot || !image) return;
            const icon = image.cloneNode(false) as HTMLElement;
            icon.removeAttribute('id');
            icon.removeAttribute('class');
            icon.title = label;
            slot.replaceChildren(icon);
        };
        for (const info of HEPTERACTS) {
            copy(this.#cells.get(info.key)?.querySelector<HTMLElement>('.hs-hept-distributor-icon'),
                document.getElementById(`${info.key}HepteractImage`), info.label);
        }
        copy(this.#orbsIcon, document.getElementById('hepteractToQuarkImage'), 'Overflux Orbs');
        // The forge's own hepteract image, which has no id
        copy(this.#keepIcon, this.#tab?.querySelector('.openGrid .openImage'), 'Hepteracts to keep');
    }

    #setOpened(opened: boolean, save = true): void {
        this.#tab?.classList.toggle(OPENED_CLASS, opened);
        if (opened) {
            this.#refreshIcons();
            this.#refreshAvailability();
            this.#refreshKeepField();
        }
        if (save) HSSettings.getSetting('hepteractDistributorOpen').setValue(opened);
    }

    /**
     * The Keep field, from the current stock: its exponent (the saved distance applied to the stock, empty when
     * nothing is kept), and its greyed suggestion, one power of ten below the stock (3.4e16 owned: 15), so at most
     * a tenth of it is kept, for one digit less in the bonuses. The suggestion is only a hint.
     * @param evenFocused also rewrite the value while the player is in the field (not in the middle of typing).
     */
    #refreshKeepField(evenFocused = false): void {
        const input = this.#keepInput;
        if (!input) return;
        const owned = HSHepteractDistributor.#ownedHepteracts();
        const suggestion = HSHepteractDistributor.#stockExponent(owned) - 1;
        input.placeholder = suggestion >= 1 ? String(suggestion) : '';
        if (evenFocused || document.activeElement !== input) {
            const exponent = this.#keepExponentFor(owned);
            input.value = exponent > 0 ? String(exponent) : '';
        }
    }

    #setStatus(text: string): void {
        this.#shownReason = undefined;
        if (this.#status) this.#status.textContent = text;
    }

    /**
     * Why the Distributor can't run right now, if it can't.
     * Ratios stay disabled in EX3. EX7 allows only advice. Optimiser crafts run only after a reward reset, before the next C10 clear.
     */
    #unavailableReason(optimiser = false): string | undefined {
        const player = HSGlobal.exposedPlayer;
        if (!player) {
            return 'Not available with the bookmark: the Distributor needs the game loaded through the mod loader (Tampermonkey script or Steam loader).';
        }
        // The game's Auto craft only runs from the first singularity (Reset.ts)
        if (!(player.highestSingularityCount >= 1) || player.unlocks?.ascensions !== true) {
            return 'Not available before your first singularity: the game\'s Auto craft, which the Distributor uses, unlocks there.';
        }
        if (!optimiser && player.singularityChallenges?.limitedAscensions?.enabled) return 'Not available inside Exalt 3.';
        if (player.singularityChallenges?.limitedTime?.enabled) return 'Not available inside Exalt 7.';
        if (HSModuleRegistry.getModule('HSAutosing')?.isAutosingActive()) return 'Not available while autosing is running.';
        return undefined;
    }

    /** Disables Distribute while it can't run, and says why in the status line (without replacing a summary by nothing). */
    #refreshAvailability(): void {
        if (this.#running) return;
        const reason = this.#unavailableReason();
        if (this.#distributeButton) this.#distributeButton.disabled = reason !== undefined;
        if (this.#matchButton) this.#matchButton.disabled = !HSGlobal.exposedPlayer;

        if (reason !== undefined) {
            this.#setStatus(reason);
            this.#shownReason = reason;
        } else if (this.#shownReason !== undefined) {
            this.#setStatus('');
        }
    }

    #setControlsDisabled(disabled: boolean): void {
        for (const control of this.#controls) control.disabled = disabled;
    }

    // ── Ratios ───────────────────────────────────────────────────────────────────────────────────────

    #loadRatios(): Partial<Record<HepteractKey, number>> {
        const ratios: Partial<Record<HepteractKey, number>> = {};
        const saved = HSSettings.getSetting('hepteractDistributorRatios').getValue();
        if (typeof saved !== 'string' || !saved) return ratios;
        try {
            const parsed = JSON.parse(saved) as Record<string, unknown> | null;
            for (const info of HEPTERACTS) {
                const value = parsed?.[info.key];
                if (typeof value === 'number' && Number.isFinite(value) && value > 0) ratios[info.key] = value;
            }
        } catch { /* Malformed saved ratios: none set */ }
        return ratios;
    }

    #saveRatios(): void {
        HSSettings.getSetting('hepteractDistributorRatios').setValue(JSON.stringify(this.#ratios));
    }

    #showRatios(): void {
        for (const [key, input] of this.#ratioInputs) {
            input.value = HSHepteractDistributor.#shownRatio(this.#ratios[key] ?? 0);
        }
    }

    /** The fields show 6 digits at most; #ratios keeps the exact values, and Distribute reads those. */
    static #shownRatio(ratio: number): string {
        if (!(ratio > 0)) return '0';
        const rounded = Number(ratio.toPrecision(6));
        return rounded >= 1e9 || rounded < 1e-4 ? rounded.toExponential().replace('+', '') : String(rounded);
    }

    #orbsPercent(): number {
        const value = HSSettings.getSetting('hepteractDistributorOrbsPercent').getValue();
        return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
    }

    /** The stock's power of ten (3.4e16: 16). NaN below 1 hepteract, or when it can't be read. */
    static #stockExponent(owned: number): number {
        return owned >= 1 ? Math.floor(Math.log10(owned)) : NaN;
    }

    /**
     * The power of ten to keep out of this stock: the Keep field's saved distance (how many powers of ten below
     * the stock's own) applied to it. 0: nothing kept (no distance saved, or nothing left to keep).
     */
    #keepExponentFor(owned: number): number {
        const distance = HSSettings.getSetting('hepteractDistributorKeep').getValue();
        if (typeof distance !== 'number' || !Number.isFinite(distance) || distance < 0) return 0;
        const exponent = HSHepteractDistributor.#stockExponent(owned) - Math.floor(distance);
        return exponent >= 1 ? Math.min(MAX_KEEP_EXPONENT, exponent) : 0;
    }

    /** The hepteracts kept for a power of ten. Read as a literal, so 1e23 is the number 1e23 (10 ** 23 is one float step above it). */
    static #kept(exponent: number): number {
        return exponent > 0 ? Number(`1e${exponent}`) : 0;
    }

    /** What a run may spend out of this stock: what is above the hepteracts kept, less a safety (KEEP_SAFETY). */
    static #spendable(owned: number, kept: number): number {
        return kept > 0 ? Math.max(0, owned - kept - owned * KEEP_SAFETY) : owned;
    }

    #resetRatios(): void {
        this.#ratios = {};
        this.#saveRatios();
        this.#showRatios();
        this.#setStatus('Ratios reset.');
    }

    /**
     * Ratios from what the current capacities are worth in hepteracts (the smallest one counts for 1).
     * The singularity debuff is the same for every type, so it is left out. Locked hepteracts keep theirs.
     */
    #matchCurrent(): void {
        const worths = new Map<HepteractKey, number>();
        for (const info of HEPTERACTS) {
            if (HSHepteractDistributor.#isLocked(info)) continue;
            const live = HSHepteractDistributor.#readLive(info);
            if (live) worths.set(info.key, live.finalCapacity * HEPTERACT_DATA[info.key].conversion);
        }
        if (worths.size === 0) {
            this.#setStatus('Could not read the hepteracts.');
            return;
        }
        const smallest = Math.min(...worths.values());
        for (const [key, worth] of worths) this.#ratios[key] = worth / smallest;
        this.#saveRatios();
        this.#showRatios();
        this.#setStatus('Ratios set from the current capacities.');
    }

    // ── Game state ───────────────────────────────────────────────────────────────────────────────────

    static #isLocked(info: HepteractInfo): boolean {
        return c15Functions[info.unlockReward](HSGlobal.exposedPlayer?.challenge15Exponent ?? 0) <= 0;
    }

    static #readLive(info: HepteractInfo): HepteractState | null {
        return readHepteract(HSGlobal.exposedPlayer, info.key);
    }

    static #ownedHepteracts(): number {
        const owned = HSGlobal.exposedPlayer?.wowAbyssals;
        return typeof owned === 'number' && Number.isFinite(owned) ? owned : NaN;
    }

    /** The planner's input: the unlocked hepteracts with a ratio, from the live player, and the stock it may spend. */
    #readState(costMultiplier: number, kept: number): HepteractPlanState {
        const owned = HSHepteractDistributor.#ownedHepteracts();
        if (Number.isNaN(owned)) throw new Error('Could not read the hepteracts.');
        const hepteracts = HSHepteractDistributor.#spendable(owned, kept);

        const types: HepteractPlanType[] = [];
        for (const info of HEPTERACTS) {
            const ratio = this.#ratios[info.key] ?? 0;
            if (!(ratio > 0) || HSHepteractDistributor.#isLocked(info)) continue;
            const live = HSHepteractDistributor.#readLive(info);
            if (!live) throw new Error('Could not read the hepteracts.');
            types.push({ key: info.key, ratio, ...live, unitCost: HEPTERACT_DATA[info.key].conversion * costMultiplier });
        }
        return { hepteracts, types };
    }

    /**
     * The singularity debuff on hepteract costs, from a fresh save read, then checked against the cost the game
     * itself shows (#checkShownCost).
     * @returns the debuff with this many more singularity reducers than the save has (0: as it is now), and with
     * the ambrosia tree's Talisman Power upgrade at this level (left out: as it is now; Infinity: its maximum).
     * It reads the save data of this read: to call before anything else is awaited.
     */
    async #readCostMultiplier(): Promise<CostMultiplierWith> {
        const gameDataAPI = HSModuleRegistry.getModule('HSGameDataAPI');
        const gameData = await gameDataAPI?.getForcedGameData();
        if (!gameDataAPI || !gameData) throw new Error('Could not read your current save.');

        const singularityCount = gameData.singularityCount;
        const multiplierWith: CostMultiplierWith = (addedReducers, talismanLevel) => {
            // A reducer counts as one singularity less. Never below 0: the calculation reads -1 as "the current count"
            const multiplier = gameDataAPI.calculateSingularityDebuff('Hepteract Costs',
                addedReducers > 0 ? Math.max(0, singularityCount - addedReducers) : -1, talismanLevel);
            if (typeof multiplier !== 'number' || !Number.isFinite(multiplier) || multiplier <= 0) {
                throw new Error('Could not compute the hepteract cost.');
            }
            return multiplier;
        };
        HSHepteractDistributor.#checkShownCost(multiplierWith(0));
        return multiplierWith;
    }

    /**
     * Checks a cost multiplier against the cost the game itself shows for a Chronos unit (3 digits), which
     * follows the live state at once: a game update changing the formula must not spend anything.
     */
    static #checkShownCost(multiplier: number): void {
        // The game fills the forge's description for the hepteract under the mouse. The sentence is translated:
        // its first number is the hepteract cost in every language ({{x}} of "oneCost")
        document.getElementById('chronosHepteract')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        const shown = HSNumberParser.parse(document.getElementById('hepteractCostText')?.textContent);
        const computed = HEPTERACT_DATA.chronos.conversion * multiplier;
        if (Number.isNaN(shown) || Math.abs(shown - computed) > computed * 0.011 + 1) {
            throw new Error(`Cost check failed (a Chronos unit: the game shows ${Number.isNaN(shown) ? 'nothing' : HSUtils.N(shown, 0)}, `
                + `the mod computes ${HSUtils.N(computed, 0)}). Nothing was spent.`);
        }
    }

    // ── Distribution ─────────────────────────────────────────────────────────────────────────────────

    /** Wraps the reward reset after the game's confirmation, with the Ascension loadout applied if configured. */
    runOnManualAscension(ascend: () => void): void {
        if (this.#running) {
            const message = 'Ascension skipped while the Hepteract Distributor is running.';
            HSLogger.warn(message, this.context);
            void HSUI.Notify(message, { notificationType: 'warning' });
            return;
        }

        const ratios = HSSettings.getSetting('hepteractDistributorOnAscension').isEnabled();
        const player = HSGlobal.exposedPlayer;
        // Ascend or Shift+A inside C11–15 restarts that challenge through
        // the ordinary reset path. Keep its checklist and never arm a buy.
        if (!ratios && player?.currentChallenge.ascension) {
            const open = this.#advisor?.manualChallengeOpening;
            if (open) {
                deferCubeOpening(ascend);
                open();
            } else ascend();
            return;
        }
        const optimise = !ratios && this.#advisor?.prepareManualReward();
        if ((!ratios && !optimise) || !HSSettings.getSetting('enableHepteractDistributor').isEnabled()) {
            const reward = !!player?.challengecompletions[10] && !player.currentChallenge.ascension;
            const missed = this.#advisor?.autoBuy && !player?.currentChallenge.ascension && !player?.challengecompletions[10];
            ascend();
            if (missed) this.#advisor?.skipped(this.#advisor.manageCubes
                ? 'No C10. Game cube settings applied.' : 'Clear C10 before ascending.');
            this.#advisor?.afterManualAscension(false, undefined, reward);
            return;
        }

        const reason = this.#unavailableReason(!!optimise) ?? (!optimise && !this.#hasDistributionTargets() ? 'No ratio or Orb percentage set.' : undefined);
        if (!player || reason) {
            HSLogger.warn(`Hepteract distribution skipped: ${escapeLogText(reason ?? 'Could not read the game.')}`, this.context);
            ascend();
            if (optimise) this.#advisor!.skipped(reason ?? 'Player unavailable.');
            return;
        }

        const smart = optimise && this.#advisor?.manageCubes;
        const switches = smart && window.__HS_deferCubeOpening === undefined
            ? [...CRAFT_AUTOMATIONS, ...CUBE_AUTOS] : CRAFT_AUTOMATIONS;
        const activeAutos = switches.filter(gameSwitch => gameSwitch.isOn(player));
        let suspended = false;
        let restored = true;
        try {
            suspended = activeAutos.every(gameSwitch => HSHepteractDistributor.#setSwitch(gameSwitch, false));
            if (suspended) {
                if (smart) deferCubeOpening(ascend);
                else ascend();
            }
        } finally {
            for (const gameSwitch of activeAutos) {
                if (!HSHepteractDistributor.#setSwitch(gameSwitch, true)) {
                    restored = false;
                    HSLogger.warn(`Could not restore ${gameSwitch.id} after the manual ascension.`, this.context);
                }
            }
        }

        if (!suspended) {
            HSLogger.warn('Hepteract distribution skipped: could not pause the game\'s crafting automation.', this.context);
            ascend();
            if (optimise) this.#advisor!.skipped('Could not pause crafting.');
        } else if (restored && optimise) {
            // The sweep can clear C10 before the worker returns, making
            // crafting resets unsafe. Suspend only during this banked order.
            const resume = player.autoChallengeRunning;
            // The game reuses the player object. Only an accepted import
            // replaces its sweep toggles, even when the settings are identical.
            const sweep = player.autoChallengeToggles;
            if (resume && !HSHepteractDistributor.#setSwitch(AUTO_CHALLENGE, false)) {
                this.#advisor!.skipped('Could not pause Auto Challenge.');
                return;
            }
            this.#advisor!.afterManualAscension(true, () => {
                if (resume && HSGlobal.exposedPlayer === player && player.autoChallengeToggles === sweep
                    && !HSHepteractDistributor.#setSwitch(AUTO_CHALLENGE, true))
                    HSLogger.warn('Could not resume Auto Challenge.', this.context);
            });
        } else if (!restored && optimise) {
            this.#advisor!.skipped('Check crafting switches.');
        } else if (restored) {
            void this.#distribute(true);
        }
    }

    /** Execute only a settled wallet. Each extra reset has a single Auto
     * destination, no pending C10 reward and no other ascension automation. */
    async #craftOrder(batches: CraftBatch[], price: number, valid: () => boolean, bought: (row: CraftBatch) => void) {
        const player = HSGlobal.exposedPlayer;
        if (this.#running || !player || this.#unavailableReason(true)) throw Error('Distributor unavailable.');
        const openingStock = player.wowAbyssals;
        let abyssSurplus = 0;
        // Bound the extra wait across the whole order, including repeated PU levels.
        const bars = player.singularityChallenges.barDependence.enabled;
        let recoveryLeft = bars ? 12_000 : 6_000;
        const revision = HSModuleRegistry.getModule('HSGameData')?.saveImportRevision;
        const sweep = player.autoChallengeToggles;
        const sameSettings = () => HSGlobal.exposedPlayer === player && player.autoChallengeToggles === sweep;
        const sameSave = () => sameSettings() && revision === HSModuleRegistry.getModule('HSGameData')?.saveImportRevision;
        const check = () => {
            if (!sameSave() || !valid() || this.#unavailableReason(true) || player.currentChallenge.ascension
                || HSUtils.isOfflinePopupOpen() || !HSUtils.isGameLoaded()) throw Error('Game or optimiser state changed.');
        };
        // Take the level *after* the reward and the game's optional climb.
        // Change Next only for the synchronous reset, never during a retry.
        const farm = player.corruptions.used;
        let temporary = false;
        const reset = async (offerings: boolean, auto?: GameSwitch, share?: ReturnType<typeof craftShare>) => {
            if (player.challengecompletions[10] > 0 || player.currentChallenge.reincarnation || player.currentChallenge.transcension)
                throw Error('New run already in progress. No further resets.');
            const original = new Map<GameSwitch, boolean>();
            const percentage = player.hepteractAutoCraftPercentage;
            const before = player.wowAbyssals;
            let resetRun = player.particleBuildings;
            const restore = () => {
                if (!original.size || !sameSettings()) return;
                player.hepteractAutoCraftPercentage = percentage;
                const failed = [...original].filter(([toggle, on]) => !HSHepteractDistributor.#setSwitch(toggle, on));
                original.clear();
                if (failed.length) throw Error('Check these switches: ' + failed.map(([t]) => t.id).join(', '));
            };
            try {
                for (const toggle of [...CRAFT_AUTOMATIONS, ASCENSION_CONFIRMATION, ...ASCENSION_AUTOMATIONS]) {
                    if (window.__HS_deferCubeOpening !== undefined && CUBE_AUTOS.includes(toggle)) continue;
                    original.set(toggle, toggle.isOn(player));
                    const changed = HSHepteractDistributor.#setSwitch(toggle, toggle === auto);
                    if (!changed && !(player.highestSingularityCount < 10 && CUBE_AUTOS.includes(toggle)))
                        throw Error('Cannot set ' + toggle.id + ' for crafting.');
                }
                if (share) player.hepteractAutoCraftPercentage = share.percentage;
                await this.#ascend(share?.done ?? (() => player.corruptions.used === farm && player.wowAbyssals === before),
                    auto ? 'Could not verify ' + auto.id + ' after the craft.' : 'Check your farming corruption.', click => {
                        const lower = offerings && farm > 0 && player.corruptions.next === farm;
                        try {
                            if (lower) HSCorruptionLevel.setNext(0);
                            deferCubeOpening(click);
                        } finally {
                            if (lower && sameSettings() && player.corruptions.next === 0 && HSCorruptionLevel.setNext(farm) !== farm)
                                throw Error('Could not restore the next corruption level.');
                        }
                        temporary = lower && player.corruptions.used === 0;
                        resetRun = player.particleBuildings;
                        // Auto Ascend must see the player's own controls even if verification waits.
                        restore();
                    });
                if (player.particleBuildings !== resetRun) throw Error('Ascension interrupted the order.');
                if (player.wowAbyssals > before) throw Error('Unexpected ascension payout.');
            } finally {
                if (player.particleBuildings !== resetRun) temporary = false;
                restore();
            }
        };
        this.#running = true;
        this.#setControlsDisabled(true);
        try {
            for (const [index, batch] of batches.entries()) {
                check();
                if ('upgrade' in batch) {
                    const id = batch.upgrade;
                    const image = document.getElementById('platUpg' + id + 'Image');
                    if (!image) throw Error('Platonic upgrade unavailable.');
                    const before = player.platonicUpgrades[id];
                    const max: GameSwitch = { id: 'maxPlatToggle', isOn: p => p.maxPlatToggle };
                    const buyOne = () => {
                        const wasMax = max.isOn(player);
                        try {
                            if (!HSHepteractDistributor.#setSwitch(max, false)) throw Error('Turn off Platonic Buy Max.');
                            image.click();
                        } finally {
                            if (!HSHepteractDistributor.#setSwitch(max, wasMax)) throw Error('Could not restore Platonic Buy Max.');
                        }
                    };
                    buyOne();
                    if (player.platonicUpgrades[id] === before) {
                        // A crafting reset clears offerings. Allow a short rebuild
                        // with all the player's switches already restored.
                        const stamp = adviceStamp(player);
                        const wait = async (ms: number) => {
                            await HSUtils.sleep(ms);
                            check();
                            const now = adviceStamp(player);
                            if (now.run !== stamp.run || now.key !== stamp.key || now.opened !== stamp.opened
                                || now.count !== stamp.count || now.elapsed < stamp.elapsed
                                || now.cleared || player.currentChallenge.reincarnation || player.currentChallenge.transcension) {
                                // Next is already restored. Do not reset a changed
                                // wallet or a run the player has taken over.
                                temporary = false;
                                throw Error('Wallet or run changed while waiting for materials.');
                            }
                        };
                        // The native fragment buyer can consume a fresh offering
                        // balance in the next tick. Catch the first affordable
                        // quote without repeatedly clicking a disabled upgrade.
                        const read = window.__HS_getPlatonicUpgradeQuote;
                        if (read) {
                            const deadline = performance.now() + 500;
                            for (let ms = 0; ms < 500 && performance.now() < deadline; ms += 20) {
                                await wait(20);
                                const q = read(id);
                                if (Object.values(q.affordable).every(Boolean)) {
                                    buyOne();
                                    if (player.platonicUpgrades[id] !== before) break;
                                }
                            }
                        } else {
                            for (const delay of [50, 100, 150, 200]) {
                                await wait(delay);
                                buyOne();
                                if (player.platonicUpgrades[id] !== before) break;
                            }
                        }
                        // Keep the spending tree active. A single stalled level
                        // gets a short grace period unless EX10 needs a bar fill.
                        if (player.platonicUpgrades[id] === before) {
                            let quote = window.__HS_getPlatonicUpgradeQuote?.(id);
                            if (recoveryLeft > 0 && waitingOnProduction(quote)) {
                                const interval = bars ? 200 : 100;
                                const allowance = bars ? recoveryLeft : Math.min(1_500, recoveryLeft);
                                const deadline = performance.now() + allowance;
                                for (let ms = 0; ms < allowance && waitingOnProduction(quote); ms += interval) {
                                    if (quote) this.#advisor?.waitingForMaterials(id, quote.affordable);
                                    recoveryLeft -= interval;
                                    await wait(interval);
                                    if (performance.now() > deadline + interval) break;
                                    quote = window.__HS_getPlatonicUpgradeQuote?.(id);
                                    if (quote && Object.values(quote.affordable).every(Boolean)) {
                                        buyOne();
                                        break;
                                    }
                                }
                            }
                            if (player.platonicUpgrades[id] === before)
                                throw new HSPlatonicShortage(id, quote, player.corruptions.used);
                        }
                    }
                    if (player.platonicUpgrades[id] !== before + 1)
                        throw Error('Unexpected Platonic upgrade level. Check your purchases.');
                    bought(batch);
                } else {
                    const auto = batch.key === 'orbs' ? ORBS_AUTO : HEPTERACT_AUTOS[HEPTERACTS.findIndex(h => h.key === batch.key)];
                    // Reset.ts resets runes and talismans before auto-crafting.
                    // Use the price captured on the reward reset, even if the
                    // player already regained a Horseshoe discount since then.
                    const share = craftShare(player, batch, price, openingStock, abyssSurplus);
                    await reset(needsOfferingFarm(batches, index), auto, share);
                    if (batch.key === 'abyss') {
                        abyssSurplus = Math.max(0, abyssSurplus + (share.units - batch.units));
                    }
                    bought({ ...batch, units: share.units });
                }
            }
        } finally {
            try {
                // A trailing craft normally restores the farming level. If an
                // order ends on a Platonic purchase, return without any Autos.
                if (temporary && sameSave() && !player.corruptions.used && player.corruptions.next === farm) {
                    check();
                    await reset(false);
                }
            } finally {
                this.#running = false;
                this.#setControlsDisabled(false);
                this.#refreshKeepField();
                this.#refreshAvailability();
            }
        }
    }

    #hasDistributionTargets(): boolean {
        return HEPTERACTS.some(info => (this.#ratios[info.key] ?? 0) > 0) || this.#orbsPercent() > 0;
    }

    async #distribute(afterManualAscension = false): Promise<void> {
        if (this.#running) return;
        const reason = this.#unavailableReason();
        if (reason !== undefined) {
            this.#refreshAvailability();
            return;
        }
        if (!this.#hasDistributionTargets()) {
            this.#setStatus('No ratio set.');
            return;
        }

        this.#advisor?.stop();
        this.#running = true;
        this.#setControlsDisabled(true);
        this.#setStatus('Distributing…');
        try {
            const costMultiplierWith = await this.#readCostMultiplier();
            // The save read takes a moment: autosing may have started, or an Exalt been entered, meanwhile
            const lateReason = this.#unavailableReason();
            if (lateReason !== undefined) throw new Error(lateReason);
            const summary = await this.#run(costMultiplierWith, afterManualAscension);
            this.#setStatus(summary);
            // A log line shows no line break
            HSLogger.log(`Hepteract distribution: ${escapeLogText(summary.split('\n').join(' | '))}`, this.context);
        } catch (error) {
            HSLogger.warn(`Hepteract distribution stopped: ${escapeLogText(String(error))}`, this.context);
            this.#setStatus(`Stopped: ${error instanceof Error ? error.message : error}`);
        } finally {
            this.#running = false;
            this.#setControlsDisabled(false);
            if (this.#matchButton) this.#matchButton.disabled = !HSGlobal.exposedPlayer;
            // The mouse is still over the panel: no mouseenter will refresh it
            this.#refreshKeepField();
        }
    }

    /**
     * The crafting, through ascensions. Every ascension resets at once when the game's ascension confirmation is
     * off, with no dialog: the whole run is one go, before the game ticks, paints or saves, so the player's
     * switches and percentage are never seen changed.
     * @param costMultiplierWith the cost multiplier with another ambrosia tree (#readCostMultiplier).
     * @returns the summary for the status line.
     */
    async #run(costMultiplierWith: CostMultiplierWith, afterManualAscension: boolean): Promise<string> {
        const startedAt = performance.now();
        const allowPartial = HSSettings.getSetting('hepteractDistributorAllowPartial').getValue() === true;
        const orbsPercent = this.#orbsPercent();
        // The power of ten kept, from the stock now. Set again, once, after the reward ascension: from then on it
        // stays, or it would fall as the crafts spend the stock it follows
        let keptExponent = this.#keepExponentFor(HSHepteractDistributor.#ownedHepteracts());
        let kept = HSHepteractDistributor.#kept(keptExponent);
        // The Orbs' part is taken from what is above the hepteracts to keep
        const orbsToBuy = (owned: number) => Math.floor(Math.floor(HSHepteractDistributor.#spendable(owned, kept) * orbsPercent / 100) / ORB_COST);
        // A craft or the Orbs must never take the stock under the hepteracts to keep (a game change would). The
        // reserve comes from the stock, so it starts at or under it
        const checkKept = () => {
            const owned = HSHepteractDistributor.#ownedHepteracts();
            if (kept > 0 && owned < kept) {
                throw new Error(`The game spent more than planned: you now own ${HSUtils.N(owned, 0)} hepteracts, under the 1e${keptExponent} to keep.`);
            }
        };
        const notes: string[] = [];

        // The singularity reducers, when asked for and when they make hepteracts cheaper here (they don't up to
        // singularity 50, nor with the Antiquities rune). Their tree also gets Talisman Power where that makes
        // hepteracts cheaper (Horseshoe shop upgrade, its rune below the cap), and is loaded for that alone only
        // when asked. Only prepared: the tree changes after the reward
        const { plainCostMultiplier, reducerSwap } = planReducers(costMultiplierWith, notes);
        let costMultiplier = reducerSwap ? costMultiplierWith(reducerSwap.added, reducerSwap.talismanLevel) : plainCostMultiplier;

        // Nothing to craft with what is owned: the player's ascension is left alone (its reward isn't known)
        const firstPlan = planHepteractDistribution(this.#readState(costMultiplier, kept), allowPartial);
        const player = HSGlobal.exposedPlayer;
        if (!player) throw new Error('Could not read the game.');
        if (firstPlan.targets.length === 0 && !(orbsToBuy(HSHepteractDistributor.#ownedHepteracts()) >= 1)) {
            if (!afterManualAscension && player.challengecompletions?.[10] > 0) {
                notes.push('The reward of your current ascension is not counted: ascend, then press Distribute again.');
            }
            return this.#summary({ plan: firstPlan, orbsPercent, keptExponent, ascensions: 0, notes });
        }

        const original = new Map<GameSwitch, boolean>();
        const turn = (gameSwitch: GameSwitch, on: boolean): boolean => {
            if (!original.has(gameSwitch)) original.set(gameSwitch, gameSwitch.isOn(player));
            return HSHepteractDistributor.#setSwitch(gameSwitch, on);
        };
        const originalPercentage = player.hepteractAutoCraftPercentage;
        const balances = new Map<HepteractKey, { before: number, after: number }>();
        let orbsBought: number | undefined;
        let ascensions = 0;
        let plan = firstPlan;
        let treeChanged = false;
        let swapApplied = false;

        try {
            for (const gameSwitch of [...CRAFT_AUTOMATIONS, ASCENSION_CONFIRMATION]) {
                if (!turn(gameSwitch, false)) throw new Error('Could not switch the game\'s Auto and confirmation off. Nothing was spent.');
            }

            // The current ascension's reward, with the player's automations as they are. No Auto is on: no craft.
            // Without a Challenge 10 completion the game gives no reward, as for every ascension that follows
            if (!afterManualAscension && player.challengecompletions?.[10] > 0) {
                await this.#ascend(() => !(player.challengecompletions?.[10] > 0), 'The game did not ascend. Nothing was spent.');
                ascensions++;
            }

            // Not fatal: below singularity 10 the game ignores these clicks, and doesn't auto-open either
            for (const gameSwitch of ASCENSION_AUTOMATIONS) turn(gameSwitch, false);

            // After the reward, which the player's own tree earns. The game's shown cost follows the tree at once
            if (reducerSwap) {
                treeChanged = true;
                if (reducerSwap.apply()) {
                    HSHepteractDistributor.#checkShownCost(costMultiplier);
                    swapApplied = true;
                } else {
                    notes.push('Singularity reducers not used: the game did not load their tree.');
                    costMultiplier = plainCostMultiplier;
                }
            }

            // The stock now holds the reward, and only goes down from here
            keptExponent = this.#keepExponentFor(HSHepteractDistributor.#ownedHepteracts());
            kept = HSHepteractDistributor.#kept(keptExponent);

            if (orbsPercent > 0) {
                orbsBought = 0;
                const owned = HSHepteractDistributor.#ownedHepteracts();
                if (orbsToBuy(owned) >= 1) {
                    const orbsBefore = Number(player.overfluxOrbs);
                    // Orbs Auto alone: the game spends this percentage of the whole stock on Orbs, so the
                    // percentage of what is above the hepteracts to keep is scaled to it
                    player.hepteractAutoCraftPercentage = orbsPercent * HSHepteractDistributor.#spendable(owned, kept) / owned;
                    if (!turn(ORBS_AUTO, true)) throw new Error('Could not switch Orbs Auto on.');
                    await this.#ascend(() => Number(player.overfluxOrbs) > orbsBefore, 'The game did not buy the Orbs.');
                    ascensions++;
                    turn(ORBS_AUTO, false);
                    checkKept();
                    orbsBought = Number(player.overfluxOrbs) - orbsBefore;
                }
            }

            // The stock is now exact: the reward is in, and the next ascensions give none
            plan = planHepteractDistribution(this.#readState(costMultiplier, kept), allowPartial);
            for (const target of plan.targets) {
                const info = HEPTERACTS.find(hepteract => hepteract.key === target.key)!;
                const auto = HEPTERACT_AUTOS[HEPTERACTS.indexOf(info)];
                const liveBefore = HSHepteractDistributor.#readLive(info)!;
                const before = liveBefore.balance;
                const owned = HSHepteractDistributor.#ownedHepteracts();

                // With one Auto on, the game gives it owned x percentage / 100. Its prompt only takes whole
                // percentages, its formula any number: the exact share is written, and put back at the end.
                // Never more than what is above the hepteracts to keep, the margin included
                const spendable = HSHepteractDistributor.#spendable(owned, kept);
                const amount = hepteractCraftAmount(target, spendable, HEPTERACT_DATA[info.key].conversion * costMultiplier);
                player.hepteractAutoCraftPercentage = owned > 0 ? Math.min(100, amount / owned * 100) : 0;
                if (!turn(auto, true)) throw new Error(`Could not switch ${info.label}'s Auto on.`);
                // An expansion paid back to the unit leaves the balance as it was: only the capacity shows it
                await this.#ascend(() => {
                    const live = HSHepteractDistributor.#readLive(info);
                    return live?.balance !== before || live?.finalCapacity !== liveBefore.finalCapacity;
                }, `The game did not craft ${info.label}.`);
                ascensions++;
                turn(auto, false);
                checkKept();

                const after = HSHepteractDistributor.#readLive(info)!.balance;
                balances.set(info.key, { before, after });
                if (!target.partial && after !== target.balance) {
                    notes.push(`${info.label} ended at ${HSUtils.N(after, 0)}, not the planned ${HSUtils.N(target.balance, 0)}.`);
                }
            }
        } finally {
            // Also when the run stops on an error, where the notes are not shown: said in a notification too
            if (treeChanged && !reducerSwap?.restore()) {
                const failure = 'Could not load your ambrosia tree back: load your loadout again.';
                notes.push(failure);
                HSLogger.warn(failure, this.context);
                HSUI.Notify(`Hepteract Distributor: ${failure}`, { notificationType: 'warning' });
            }
            player.hepteractAutoCraftPercentage = originalPercentage;
            for (const [gameSwitch, on] of original) {
                if (!HSHepteractDistributor.#setSwitch(gameSwitch, on)) notes.push(`Could not put the game's switch #${gameSwitch.id} back.`);
            }
        }

        // What the last type could not afford, on what is left now (at the cost of the next press, reducers included).
        // In whole steps: a partial one first would have the status give only what is missing after it
        const left = planHepteractDistribution(this.#readState(costMultiplier, kept), false);
        const added: string[] = [];
        if (swapApplied && reducerSwap) {
            const count = (amount: number, what: string) => `${amount} ${what}${amount > 1 ? 's' : ''}`;
            if (reducerSwap.added > 0) added.push(count(reducerSwap.added, 'singularity reducer'));
            if (reducerSwap.talismanAdded > 0) added.push(count(reducerSwap.talismanAdded, 'Talisman Power level'));
        }
        HSLogger.debug(() => `Hepteract distribution: ${plan.steps} steps over ${ascensions} ascensions in `
            + `${Math.round(performance.now() - startedAt)} ms, cost multiplier ${costMultiplier}`
            + (swapApplied ? ` (${plainCostMultiplier} without the added ${added.join(' and ')})` : ''), this.context);
        if (swapApplied) {
            const saved = Math.round((1 - costMultiplier / plainCostMultiplier) * 10000) / 100;
            notes.unshift(`Ambrosia tree: ${added.join(' and ')} added for the crafts, hepteracts cost ${saved.toLocaleString()}% less.`);
        }
        return this.#summary({ plan: left, balances, orbsPercent, orbsBought, keptExponent, ascensions, notes });
    }

    #summary(run: {
        plan: HepteractPlan,
        balances?: Map<HepteractKey, { before: number, after: number }>,
        orbsPercent: number,
        orbsBought?: number,
        /** The run's power of ten kept. 0: nothing kept. */
        keptExponent: number,
        ascensions: number,
        notes?: string[],
    }): string {
        const label = (key: string) => HEPTERACTS.find(hepteract => hepteract.key === key)?.label ?? key;
        const crafted = [...run.balances ?? []].map(([key, balance]) => `${label(key)} ${HSUtils.N(balance.before, 0)} → ${HSUtils.N(balance.after, 0)}`);
        const count = run.ascensions === 0 ? '' : ` in ${run.ascensions} ascension${run.ascensions === 1 ? '' : 's'}`;
        const lines = [crafted.length > 0 ? `Done${count}. ${crafted.join(' · ')}` : `Done${count}. No hepteract crafted.`];

        const kept = HSHepteractDistributor.#kept(run.keptExponent);
        const owned = HSHepteractDistributor.#ownedHepteracts();
        if (run.orbsBought !== undefined && run.orbsBought > 0) {
            lines.push(`Orbs: ${HSUtils.N(run.orbsBought, 0)} bought.`);
        } else if (run.orbsPercent > 0) {
            lines.push(`Orbs: ${run.orbsPercent}% of your hepteracts${kept > 0 ? ' above the kept ones' : ''} can't pay one (${ORB_COST.toLocaleString()} each).`);
        }
        if (run.plan.waitingFor) {
            const have = kept > 0 ? `${HSUtils.N(HSHepteractDistributor.#spendable(owned, kept), 0)} above the 1e${run.keptExponent} kept` : HSUtils.N(owned, 0);
            lines.push(`Next: ${label(run.plan.waitingFor.key)}, which needs ${HSUtils.N(run.plan.waitingFor.hepteractsNeeded, 0)} hepteracts (you have ${have}).`);
        }
        if (kept > 0) lines.push(`Kept: 1e${run.keptExponent} hepteracts (you own ${HSUtils.N(owned, 0)}).`);
        const locked = HEPTERACTS.filter(info => (this.#ratios[info.key] ?? 0) > 0 && HSHepteractDistributor.#isLocked(info));
        if (locked.length > 0) lines.push(`Locked: ${locked.map(info => info.label).join(' · ')}`);
        lines.push(...run.notes ?? []);
        return lines.join('\n');
    }

    /** Puts one of the game's switches in a state, by clicking it when it isn't. @returns whether it is now. */
    static #setSwitch(gameSwitch: GameSwitch, on: boolean): boolean {
        const player = HSGlobal.exposedPlayer;
        if (gameSwitch.isOn(player) !== on) document.getElementById(gameSwitch.id)?.click();
        return gameSwitch.isOn(player) === on;
    }

    /**
     * Clicks the game's Ascend button, then waits until the live player shows the result (at once, normally).
     * The click also opens the button's hover modal: it is closed through the game's own mouseout handler,
     * as autosing does.
     */
    async #ascend(done: () => boolean, failure: string, wrap?: (click: () => void) => void): Promise<void> {
        const button = document.getElementById('ascendbtn');
        if (!button) throw new Error('The game\'s Ascend button was not found.');
        try {
            if (wrap) wrap(() => button.click());
            else button.click();
        } finally {
            if (!button.matches(':hover, :focus')) button.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
        }
        if (!done() && !await HSHepteractDistributor.#settle(done)) throw new Error(failure);
    }

    /** Waits until `done`: a few microtasks first, then tasks. */
    static async #settle(done: () => boolean): Promise<boolean> {
        for (let i = 0; i < 30; i++) {
            if (done()) return true;
            await Promise.resolve();
        }
        const deadline = performance.now() + SETTLE_TIME_LIMIT_MS;
        while (performance.now() < deadline) {
            await HSUtils.sleep(0);
            if (done()) return true;
        }
        return false;
    }
}
