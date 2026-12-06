const test = require('node:test')
const assert = require('node:assert/strict')
const { patchBundle } = require('../lib/patcher.js')

const BROWSER_PATCHES = ['export', 'exportOutput', 'quarkLedger', 'stage', 'rebornELOETA', 'player', 'talismans', 'getMaxChallenges', 'ascensionPayout', 'platonicUpgradeQuote', 'tack', 'dialogHook',
    'validateBlueberryTree', 'saveImportHook', 'manualAscension', 'consumables', 'pcoinLevels', 'quarkBonus', 'globalEvent', 'headerModules', 'saveSeedCap', 'headerChallengeSize', 'headerButtons', 'headerLongPress']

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
