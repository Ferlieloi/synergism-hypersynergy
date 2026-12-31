const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { transformSync } = require('esbuild');

const sourceDir = path.join(__dirname, '../../src/mod/class/hs-modules/hs-hepteracts');
function loadModule(name, dependencies = {}, globals = {}) {
    const source = fs.readFileSync(path.join(sourceDir, name + '.ts'), 'utf8');
    const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
    const runtime = { exports: {} };
    new Function('module', 'require', ...Object.keys(globals), code)(
        runtime, key => dependencies[key], ...Object.values(globals)
    );
    return runtime.exports;
}

test('the Platonic tooltip uses the exact Abyss price and reports the manual steps before readiness', async () => {
    const abyssCost = 2_409_682_507_535_485;
    const abyss = { BAL: 2_401_599_577_912_084, TIMES_CAP_EXTENDED: 51 };
    const data = {
        hepteracts: { abyss },
        wowCubes: 1e40,
        wowTesseracts: 0,
        wowHypercubes: 0,
        wowPlatonicCubes: 0,
        wowAbyssals: 0
    };
    const gameDataAPI = {
        getGameData: () => data,
        getForcedGameData: async () => data,
        getSingularityChallengeEffect: () => true,
        calculateSingularityDebuff: () => 1
    };
    let estimate;
    let onHover;
    const descriptions = {
        querySelector: () => estimate,
        appendChild: element => { estimate = element; }
    };
    const entries = {
        '#platonicUpgradeLevel': { textContent: '0/1' },
        '#platonicHepteractCost': { textContent: '2.4e15/2.4e15', style: { color: 'red' } }
    };
    const upgrade = {
        addEventListener(event, listener) {
            if (event === 'mouseover') onHover = listener;
        }
    };
    const document = {
        querySelectorAll: () => Array.from({ length: 20 }, () => upgrade),
        querySelector: selector => entries[selector],
        createElement: () => ({ style: {} })
    };
    const window = {
        __HS_getPlatonicUpgradeQuote(id) {
            assert.equal(id, 20);
            return {
                costs: { cubes: 0, tesseracts: 0, hypercubes: 0, platonics: 0, abyssals: abyssCost },
                affordable: { offerings: true, obtainium: true, abyssals: abyss.BAL >= abyssCost }
            };
        }
    };
    const { HSPlatonicUpgradeTime } = loadModule('hs-platonic-upgrade-time', {
        '../../hs-core/hs-elementhooker': { HSElementHooker: { HookElement: async () => descriptions } },
        '../../hs-core/hs-logger': { HSLogger: { debug() {} } },
        '../../hs-core/module/hs-module-registry': { HSModuleRegistry: { getModule: () => gameDataAPI } },
        '../../hs-utils/hs-utils': { HSUtils: { yield: async () => {} } },
        '../../hs-utils/hs-number-parser': { HSNumberParser: { parseAll: () => [0, 1], parse: Number } },
        '../../hs-core/gds/hs-gamedata-utils': { parseGameDataNumber: Number },
        './hs-exalt10-upgrade-projection': { readExalt10UpgradeProjection: () => undefined },
        './hs-hepteract-state': loadModule('hs-hepteract-state'),
        './hs-ascension-income': { formatDuration: seconds => `${Math.floor(seconds)}s` }
    }, { window, document });
    const income = { readAllAscensionIncome: async () => [
        null, null, null, null, { onAscension: 0, perSecond: 1e20 }
    ] };
    await new HSPlatonicUpgradeTime('test', income).init();

    async function readEstimate() {
        onHover();
        await new Promise(resolve => setImmediate(resolve));
        return estimate.innerText;
    }

    assert.match(await readEstimate(), /Time until next level: 8s\nLongest requirement: Hepteracts for Abyss Hepteracts/);

    data.wowAbyssals = 1e40;
    abyss.TIMES_CAP_EXTENDED = 50;
    abyss.BAL = 2 ** 51;
    assert.match(await readEstimate(), /ready after expanding and crafting Abyss Hepteracts/);

    abyss.TIMES_CAP_EXTENDED++;
    abyss.BAL -= 2 ** 50;
    assert.match(await readEstimate(), /ready after crafting Abyss Hepteracts/);

    abyss.BAL = abyssCost;
    assert.match(await readEstimate(), /ready now/);
});

test('Exalt 10 projection prices already earned time at the cube loadout rate and uses the bar loadout for new time', () => {
    const { projectExalt10Payout, ascentCubeFactor } = loadModule('hs-exalt10-upgrade-projection');
    const api = { rune: {
        runes: { infiniteAscent: { isUnlocked: () => true, effects: n => ({ cubeMult: 1 + n / 100 }), effectiveLevelMult: () => 1 } },
        getRuneFreeLevels: () => 74.76, getRuneEffects: () => ({ cubeMult: 3.2476 }),
    } };
    assert.equal(ascentCubeFactor(api, {}), 3.2476);
    assert.ok(Math.abs(ascentCubeFactor(api, { runeLevels: [0,0,0,0,0,161] }) - 3.3576) < 1e-10);
    const projection = projectExalt10Payout(1000, Math.log(2), 500, 10, 1);
    assert.equal(projection.onAscension, 2000);
    assert.equal(projection.secondsUntilPayout(2000), 0);
    assert.ok(Math.abs(projection.secondsUntilPayout(3000) - 25) < 1e-8);

    const tau = projectExalt10Payout(1000, 0, 100, 5, 1.01);
    assert.equal(tau.onAscension, 1000);
    assert.ok(Math.abs(tau.secondsUntilPayout(4000) - 20 * (4 ** (1 / 1.01) - 1)) < 1e-8);
    assert.equal(tau.secondsUntilPayout(2e300), Infinity);

    const stalled = projectExalt10Payout(1000, 0, 100, 0, 1);
    assert.equal(stalled.secondsUntilPayout(1000), 0);
    assert.equal(stalled.secondsUntilPayout(1001), Infinity);
});
