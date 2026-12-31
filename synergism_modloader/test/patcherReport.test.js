const test = require('node:test')
const assert = require('node:assert/strict')
const { patchBundle } = require('../lib/patcher.js')

const BROWSER_PATCHES = ['export', 'exportOutput', 'quarkLedger', 'quarkLedgerQuote', 'quarkLedgerNoEventQuote', 'quarkLedgerLoadoutRunes', 'quarkLedgerDailyReset', 'quarkLedgerEventPages', 'quarkLedgerSingularity', 'quarkLedgerSingularityReward', 'stage', 'rebornELOETA', 'player', 'talismans', 'getMaxChallenges', 'ascensionPayout', 'platonicUpgradeQuote', 'projectedPlatonicUpgradeQuote', 'tack', 'dialogHook',
    'validateBlueberryTree', 'saveImportHook', 'cubeOpeners', 'challengeCubeOpening', 'autoAscendCubeOpening', 'manualAscension', 'consumables', 'pcoinLevels', 'quarkBonus', 'globalEvent', 'headerModules', 'saveSeedCap', 'headerChallengeSize', 'headerButtons', 'headerLongPress']

const patch = (code, options = {}) => {
    const logs = []
    const patched = patchBundle(code, { log: (...a) => logs.push(a.join(' ')), warn() {}, ...options })
    return { patched, logs }
}

test('report: every patch listed, written into the bundle and summed up in the log', () => {
    const window = {}
    const { patched, logs } = patch('"use strict";return 1')
    assert.equal(new Function('window', patched)(window), 1)
    assert.deepEqual(Object.keys(window.__HS_PATCH_REPORT), BROWSER_PATCHES)
    assert.ok(Object.values(window.__HS_PATCH_REPORT).every(applied => applied === false))
    assert.deepEqual(window.__HS_PATCH_AMBIGUOUS, [])
    assert.equal(logs.at(-1), `Bundle patching complete: 0/${BROWSER_PATCHES.length} applied — missing: ${BROWSER_PATCHES.join(', ')}`)

    const steam = {}
    new Function('window', patch('return 1', { steam: true }).patched)(steam)
    assert.deepEqual(Object.keys(steam.__HS_PATCH_REPORT), [...BROWSER_PATCHES, 'steamAutoSync'])
})

test('report: a patch matching several places is listed in the summary and in the bundle', () => {
    // Two functions holding getMaxChallenges' anchor and markers
    const cap = name => `${name}=e=>n.researches[105]>0||n.singularityChallenges.oneChallengeCap.enabled?1:4*n.cubeUpgrades[29]+P("reincarnationChallengeCap")`
    const window = {}
    const { patched, logs } = patch(`"use strict";const n={},P=()=>0;let ${cap('pn').replace('=>', '=>{return ')}},${cap('pm').replace('=>', '=>{return ')}};return 1`)
    new Function('window', patched)(window)
    assert.deepEqual(window.__HS_PATCH_AMBIGUOUS, ['getMaxChallenges'])
    assert.equal(window.__HS_PATCH_REPORT.getMaxChallenges, true)
    assert.match(logs.at(-1), /— to check \(several matches\): getMaxChallenges$/)
})

test('ascension payout is available from the reward function at definition time', () => {
    const window = {}
    const fields = ['wowCubes', 'wowTesseracts', 'wowHypercubes', 'wowPlatonicCubes', 'wowHepteracts']
    const reward = fields.map(field => `${field}:Math.min(1e300,Math.floor(amount))`).join(',')
    const { patched } = patch(`"use strict";let $calc=()=>{let amount=12.5;return {${reward}}};return $calc`)
    assert.equal(new Function('window', patched)(window), window.__HS_calculateAscensionPayout)
    assert.deepEqual(window.__HS_calculateAscensionPayout(), Object.fromEntries(fields.map(field => [field, 12])))
    assert.equal(window.__HS_PATCH_REPORT.ascensionPayout, true)
})

test('Platonic upgrade quote exposes the native cost and affordability at definition time', () => {
    const window = {}
    const { patched } = patch(`
        const player = { maxPlatToggle: false, balance: 2401599577912084 };
        const $quote = level => {
            const costs = { abyssals: Math.floor(level * 2409682507535485) };
            const affordable = Object.fromEntries(Object.entries(costs).map(([name, value]) => [name, value <= player.balance]));
            return { levels: player.maxPlatToggle ? 2 : 1, costs, affordable };
        };
        return $quote;
    `)
    assert.equal(new Function('window', patched)(window), window.__HS_getPlatonicUpgradeQuote)
    assert.deepEqual(window.__HS_getPlatonicUpgradeQuote(1), {
        levels: 1, costs: { abyssals: 2409682507535485 }, affordable: { abyssals: false }
    })
    assert.equal(window.__HS_PATCH_REPORT.platonicUpgradeQuote, true)
    assert.equal(window.__HS_PATCH_REPORT.projectedPlatonicUpgradeQuote, false)
})

test('Projected Platonic quote floors the price for one level and preserves native buy-max pricing', () => {
    const window = {}
    const { patched } = patch(`
        const player = { maxPlatToggle: true, balance: 100 };
        const upgrades = [{ priceMult: 2, abyssals: 3 }];
        const penalty = name => name === 'Platonic Costs' ? 2 : 1;
        const $price = (id, level = 0) => {
            return Math.pow(upgrades[id].priceMult, Math.pow(level, 1.25)) * penalty('Platonic Costs');
        };
        const $quote = id => {
            const max = player.maxPlatToggle;
            let levels = 0;
            const costs = { abyssals: 0 };
            while (levels < 2) {
                const price = $price(id, levels);
                costs.abyssals += Math.floor(upgrades[id].abyssals * price);
                levels++;
                if (!max) break;
            }
            const affordable = Object.fromEntries(Object.entries(costs).map(([name, value]) => [name, value <= player.balance]));
            return { levels, costs, affordable };
        };
        return $quote;
    `)
    const nativeQuote = new Function('window', patched)(window)
    assert.equal(window.__HS_PATCH_REPORT.projectedPlatonicUpgradeQuote, true)
    assert.deepEqual(window.__HS_getPlatonicUpgradeQuote(0, 1.5), {
        levels: 1, costs: { abyssals: 4 }, affordable: { abyssals: true }
    })
    assert.deepEqual(nativeQuote(0), { levels: 2, costs: { abyssals: 18 }, affordable: { abyssals: true } })
})

test('quark ledger exposes settlement and reports Ant awards before the primary reset', () => {
    const window = {};
    const { patched } = patch(`
        const player = { quarkLedger: { awarded: { ants: 4 }, credited: { primary: 4 } }, quarksThisSingularity: 4 };
        let $reset = () => {
            player.quarkLedger.awarded.ants = 0;
            player.quarkLedger.challengeCompletions = Array(15).fill(0);
            player.cubeOpenedDaily = player.platonicCubeOpenedDaily = 0;
        }, $settle = () => {
            player.quarkLedger.awarded.ants += 6;
            player.quarksThisSingularity += 6;
            player.quarkLedger.credited['primary'] += 6;
        };
        return { player, reset: $reset, settle: $settle };
    `);
    const game = new Function('window', patched)(window);
    const resets = [];
    window.__HS_onPrimaryQuarkReset = () => {
        resets.push([game.player.quarkLedger.awarded.ants, game.player.quarksThisSingularity]);
        throw Error('A mod error must leave the game reset working');
    };
    assert.equal(window.__HS_PATCH_REPORT.quarkLedger, true);
    assert.equal(window.__HS_settleQuarks, game.settle);
    window.__HS_settleQuarks();
    game.reset();
    assert.deepEqual(resets, [[10, 10]]);
    assert.equal(game.player.quarkLedger.awarded.ants, 0);
    assert.equal(window.__HS_PATCH_REPORT.quarkLedgerQuote, false);
});

test('daily Quark Ledger hook runs before settlement and clearing, even if the mod throws', () => {
    const window = {};
    const { patched } = patch(`
        const order = [];
        const $settle = () => order.push('settle');
        const $clear = key => order.push(key);
        const $shop = () => false;
        const $daily = () => {
            $settle();
            $clear('miscellaneous');
            if (!$shop('shopPrimaryQuarkClock', 'singularityTimeQuarks')) $clear('primary');
        };
        return { order, daily: $daily };
    `);
    const game = new Function('window', patched)(window);
    window.__HS_beforeDailyQuarkReset = () => {
        game.order.push('mod');
        throw Error('A mod error must leave the daily reset working');
    };
    game.daily();
    assert.equal(window.__HS_PATCH_REPORT.quarkLedgerDailyReset, true);
    assert.deepEqual(game.order, ['mod', 'settle', 'miscellaneous', 'primary']);
});

test('Singularity Quark hook follows the eligibility guard and runs before settlement and history', () => {
    const window = {};
    const { patched } = patch(`
        const order = [];
        const player = { quarkLedger: { awarded: { ants: 10 }, credited: { primary: 0 } },
            quarksThisSingularity: 0, runeLevels: [0], singularityElevatorLocked: false };
        const $settle = () => {
            order.push('settle');
            player.quarkLedger.credited['primary'] += player.quarkLedger.awarded.ants;
            player.quarksThisSingularity += 10;
        };
        const $reward = () => 100 + player.quarksThisSingularity;
        const $singularity = () => {
            if (!player.runeLevels[0]) { order.push('double singularity bug'); return; }
            const runePurchased = player.runeLevels[0] > 0;
            $settle(), order.push({ quarks: player.quarksThisSingularity, goldenQuarks: runePurchased ? $reward() : 0 });
            if (!player.singularityElevatorLocked) order.push('climb');
        };
        return { order, player, singularity: $singularity };
    `);
    const game = new Function('window', patched)(window);
    window.__HS_beforeSingularityQuarkSettlement = () => {
        game.order.push('mod');
        game.player.quarksThisSingularity += 5;
        throw Error('A mod error must leave the Singularity working');
    };
    assert.equal(window.__HS_PATCH_REPORT.quarkLedgerSingularity, true);
    assert.equal(window.__HS_PATCH_REPORT.quarkLedgerSingularityReward, true);
    assert.equal(window.__HS_calculateSingularityGoldenQuarks(), 100);
    assert.deepEqual(game.order, []);
    game.singularity();
    assert.deepEqual(game.order, ['double singularity bug']);
    game.player.runeLevels[0] = 1;
    game.singularity();
    assert.deepEqual(game.order, ['double singularity bug', 'mod', 'settle', { quarks: 15, goldenQuarks: 115 }, 'climb']);
    assert.equal(window.__HS_calculateSingularityGoldenQuarks(), 115);
});

test('native Quark quote and loadout settlement recalculate runes and restore the game state', () => {
    const window = {};
    const { patched } = patch(`
        const $modules = {
            ambrosiaTutorial: { level: 2, maxLevel: 10, purpleAmbrosiaEnchantment: {} },
            ambrosiaQuarks1: { level: 3, maxLevel: 4 }, ambrosiaFreeQuarkUpgrades: { level: 0, maxLevel: 1 }
        };
        const $sources = { ants: { category: 'primary', allTimeLeaderboard: true },
            cubes: { category: 'primary', cubeToQuark: true }, synthesis: { category: 'miscellaneous', subatomicShavings: true } };
        const $keys = ['ants'];
        const $player = {
            quarkLedger: { base: { ants: 10 }, awarded: { ants: 200 }, credited: { primary: 200 } },
            runeLevels: [2], runeEXP: [100],
        };
        const $rune = { costCoefficient: 1 };
        const $nextLevel = () => ({ eq: () => false });
        let $dirty = false;
        const $updateRuneLevel = $id => {
            const $previous = $player.runeLevels[$id];
            const $level = Math.floor($modules.ambrosiaTutorial.level * Math.log10($player.runeEXP[$id] / $rune.costCoefficient) / 2);
            $nextLevel($id, $level + 1).eq(0) ? $player.runeLevels[$id] = $level + 1 : $player.runeLevels[$id] = $level;
            $dirty ||= $previous !== $player.runeLevels[$id];
        };
        const $globals = { isEvent: true };
        const $eventBuffs = new Map([['calendar', { end: 1000, quark: 0.2, oneMind: 0 }]]);
        const $gameClock = () => 500;
        const $syncEvent = () => {
            const now = $gameClock();
            for (const[origin, buff] of $eventBuffs) if (now > buff.end) $eventBuffs.delete(origin);
            const previous = $globals.isEvent;
            if ($globals.isEvent !== previous) return true;
        };
        const $global = () => (1 + $modules.ambrosiaQuarks1.level) * ($globals.isEvent ? 1.5 : 1);
        const $source = () => 1 + $player.runeLevels[0];
        const $settle = () => {
            const $mult = $global();
            for (const $key of $keys) {
                $player.quarkLedger.awarded[$key] = Math.max($player.quarkLedger.awarded[$key], $player.quarkLedger.base[$key] * $source($key) * $mult);
            }
            $player.quarksThisSingularity = 0;
            $player.quarkLedger.credited['primary'] += 0;
        };
        return { $modules, $player, $settle, $globals, dirty: () => $dirty };
    `);
    const game = new Function('window', patched)(window);
    game.$settle();
    assert.equal(window.__HS_PATCH_REPORT.quarkLedgerQuote, true);
    assert.equal(window.__HS_PATCH_REPORT.quarkLedgerNoEventQuote, true);
    assert.equal(window.__HS_PATCH_REPORT.quarkLedgerLoadoutRunes, true);
    assert.equal(window.__HS_PATCH_REPORT.quarkLedgerEventPages, true);
    assert.deepEqual(window.__HS_getQuarkEventTiming(), { now: 500, pageBuffs: [{ end: 1000, quark: 0.2, oneMind: 0 }] });
    const tree = { ambrosiaQuarks1: 5 };
    const quote = window.__HS_getQuarkLedgerQuote(tree, true);
    assert.deepEqual(quote, { rows: [{ key: 'ants', category: 'primary', awarded: 200, projected: 50 }], credited: { primary: 200 } });
    assert.equal(window.__HS_getQuarkLedgerQuote(tree).rows[0].projected, 75);
    game.$player.runeLevels[0] = 15;
    assert.deepEqual(window.__HS_getQuarkLedgerQuote(tree, true), quote);
    assert.equal(window.__HS_getQuarkLedgerQuote().rows[0].projected, 180);
    assert.equal(game.$player.quarkLedger.awarded.ants, 200);
    assert.deepEqual(game.$player.runeLevels, [15]);
    assert.equal(game.dirty(), false);
    game.$modules.ambrosiaTutorial.level = 5;
    window.__HS_settleQuarksInActiveLoadout();
    assert.equal(game.$player.quarkLedger.awarded.ants, 360);
    assert.deepEqual(game.$player.runeLevels, [15]);
    assert.equal(game.dirty(), false);
    game.$modules.ambrosiaTutorial.level = 2;
    game.$player.quarkLedger.base = null;
    assert.throws(() => window.__HS_getQuarkLedgerQuote(tree, true), TypeError);
    assert.throws(() => window.__HS_settleQuarksInActiveLoadout(), TypeError);
    assert.deepEqual(game.$player.runeLevels, [15]);
    assert.equal(game.dirty(), false);
    assert.equal(game.$globals.isEvent, true);
    assert.equal(game.$modules.ambrosiaTutorial.level, 2);
    assert.equal(game.$modules.ambrosiaQuarks1.level, 3);
});

test('report: the bundle\'s "use strict" directive stays first, so the game still runs in strict mode', () => {
    // In strict mode, a plain call gets no `this`. eventCheck: the global event patch adds its flag at the top
    const eventCheck = 'let oL=async()=>{if(!n.dayCheck)return;let e=await fetch("https://synergism.cc/events/get");return e.json()};'
    const thisInCall = `${eventCheck}return (function(){return this})()`
    for (const directive of ['"use strict";', "'use strict';", '"use strict"\n', '  "use strict";']) {
        const { patched } = patch(`${directive}${thisInCall}`)
        assert.equal(new Function('window', patched)({}), undefined, JSON.stringify(directive))
    }
    // Without a directive, nothing to keep
    const { patched } = patch(thisInCall)
    assert.notEqual(new Function('window', patched)({}), undefined)
})
