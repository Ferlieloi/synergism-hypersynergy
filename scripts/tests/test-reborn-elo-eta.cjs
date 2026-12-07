const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { transformSync } = require('esbuild');

const source = fs.readFileSync(path.join(__dirname, '../../src/mod/class/hs-modules/hs-reborn-elo-production.ts'), 'utf8');
const projection = { exports: {} };
new Function('module', transformSync(source, { loader: 'ts', format: 'cjs' }).code)(projection);
const { projectAntProductionETA } = projection.exports;
const Decimal = require('break_infinity.js');

function loadAntAltar(project = projectAntProductionETA) {
    const etaSource = fs.readFileSync(path.join(__dirname, '../../src/mod/class/hs-modules/hs-reborn-elo-eta.ts'), 'utf8');
    const runtime = { exports: {} };
    const window = {};
    let now = 0;
    let visible = true;
    let row;
    let nativeReads = 0;
    const nativeRow = {
        getClientRects: () => visible ? [{}] : [],
        insertAdjacentElement(position, element) {
            assert.equal(position, 'afterend');
            element.previousElementSibling = this;
            row = element;
        }
    };
    const player = {
        ants: {
            rebornELO: 20, immortalELO: 200, toggles: { autobuyProducers: true },
            producers: [{ generated: '0', purchased: 10 }], masteries: [], upgrades: [],
            crumbs: '5000', crumbsThisSacrifice: '20000'
        },
        cubeUpgrades: Object.assign(Array(66).fill(0), { 49: 1 }),
        researches: Array(200).fill(0), upgrades: Array(100).fill(0)
    };
    const document = { getElementById: () => nativeRow, createElement: () => ({}) };
    const dependencies = {
        'break_infinity.js': Decimal,
        '../hs-core/gds/hs-gamedata-api-achievement': { AchievementId: {} },
        '../hs-core/gds/hs-gamedata-utils': { parseGameDataDecimal: value => new Decimal(value) },
        '../hs-core/hs-global': { HSGlobal: { exposedPlayer: player } },
        '../hs-core/hs-logger': { HSLogger: { log() {} } },
        '../hs-core/module/hs-module': { HSModule: class {} },
        './hs-corruption-predictor/hs-corruption-ant-mastery': { ANT_MASTERY: [] },
        './hs-reborn-elo-production': { projectAntProductionETA: project }
    };
    const load = new Function('module', 'require', 'window', 'document', 'performance',
        transformSync(etaSource, { loader: 'ts', format: 'cjs' }).code);
    load(runtime, key => dependencies[key], window, document, { now: () => now });
    const readAntInputs = () => {
        nativeReads++;
        return { requiredProduction: elo => elo, eloPerWorker: 1, effectiveELO: 200, logProduction: [Math.log(10)] };
    };
    return {
        init: () => new runtime.exports.HSRebornELOETA({}).init(),
        render(second, withNativeModel = true, displayed = true, gameEstimateSeconds = 100) {
            now = second * 1_000;
            player.antSacrificeTimerReal = second;
            visible = displayed;
            window.__HS_updateRebornELOETA(gameEstimateSeconds, withNativeModel ? readAntInputs : undefined);
        },
        get player() { return player; },
        get row() { return row; },
        get nativeReads() { return nativeReads; }
    };
}

test('the Ant Altar counts down every second and forecasts only every five seconds while visible', async () => {
    const altar = loadAntAltar();
    await altar.init();
    altar.render(0, true, false);
    assert.equal(altar.nativeReads, 0);
    altar.render(1);
    assert.match(altar.row.textContent, /\[HS\] Estimated time until max: [\d,]+ seconds/);
    assert.match(altar.row.title, /ant production/);
    assert.equal(altar.nativeReads, 1);
    const displayedSeconds = () => Number(altar.row.textContent.match(/(\d+) seconds$/)[1]);
    const initialETA = displayedSeconds();
    altar.render(1.5);
    assert.equal(displayedSeconds(), initialETA);
    for (let second = 2; second < 6; second++) {
        altar.render(second);
        assert.equal(displayedSeconds(), initialETA - (second - 1));
    }
    assert.equal(altar.nativeReads, 1);
    const beforeRevision = displayedSeconds();
    altar.render(6, true, true, 1_000);
    assert.equal(altar.nativeReads, 2);
    assert.equal(displayedSeconds(), beforeRevision - 1);
    assert.match(altar.row.title, /Latest forecast:/);
    altar.render(7, true, true, 1_000);
    assert.equal(displayedSeconds(), beforeRevision - 2);
    assert.equal(altar.nativeReads, 2);
    altar.render(8, true, false);
    assert.equal(altar.row.hidden, true);
    assert.equal(altar.nativeReads, 2);
    altar.render(9);
    assert.equal(altar.row.hidden, false);
    assert.equal(altar.nativeReads, 3);
});

test('a single forecast outlier leaves the countdown on the median finish time', async () => {
    const altar = loadAntAltar(input => input.gameEstimateSeconds);
    await altar.init();
    for (let second = 0; second <= 51; second++) {
        const estimate = (second === 25 ? 2_000 : 300) - second;
        altar.render(second, true, true, estimate);
        assert.equal(altar.row.textContent, `[HS] Estimated time until max: ${300 - second} seconds`);
        if (second === 25) assert.match(altar.row.title, /Latest forecast:/);
    }
});

test('conflicting forecasts show their latest value and resume at the agreed finish time', async () => {
    const altar = loadAntAltar(input => input.gameEstimateSeconds);
    await altar.init();
    const finishes = [400, 800, 1_250, 800, 800, 800];
    for (let second = 0; second <= 25; second++) {
        const latest = finishes[Math.floor(second / 5)] - second;
        altar.render(second, true, true, latest);
        if (second >= 10 && second < 25) {
            assert.equal(altar.row.textContent, '[HS] Recalculating time until max…');
            assert.ok(altar.row.title.includes(`Latest forecast: ${new Intl.NumberFormat().format(latest)} seconds.`));
        }
    }
    assert.equal(altar.row.textContent, '[HS] Estimated time until max: 775 seconds');
});

test('an agreed smaller revision adjusts the displayed countdown gradually', async () => {
    const altar = loadAntAltar(input => input.gameEstimateSeconds);
    await altar.init();
    for (let second = 0; second <= 24; second++) {
        altar.render(second, true, true, (second < 15 ? 300 : 350) - second);
    }
    assert.equal(altar.row.textContent, '[HS] Estimated time until max: 276 seconds');
    altar.render(25, true, true, 350 - 25);
    assert.equal(altar.row.textContent, '[HS] Estimated time until max: 277 seconds');
});

test('the game confirming max replaces a provisional estimate even between samples', async () => {
    const altar = loadAntAltar(input => input.gameEstimateSeconds);
    await altar.init();
    for (let second = 0; second <= 10; second++) {
        altar.render(second, true, true, 100 + 500 * Math.floor(second / 5));
    }
    assert.equal(altar.row.textContent, '[HS] Recalculating time until max…');
    altar.player.ants.rebornELO = altar.player.ants.immortalELO;
    altar.render(10.2, true, true, 0);
    assert.equal(altar.row.textContent, '[HS] Estimated time until max: 0 seconds');
    assert.equal(altar.row.title, '');
});

test('the fallback waits for live Immortal ELO samples when save-state forecasting is unavailable', async () => {
    const altar = loadAntAltar();
    await altar.init();
    for (let second = 0; second < 10; second++) altar.render(second, false);
    assert.equal(altar.row.textContent, '[HS] Estimating time until max…');
    altar.render(10, false);
    assert.equal(altar.row.textContent, '[HS] Estimated time until max: 100 seconds');
    assert.match(altar.row.title, /recent Immortal ELO gains/);
});

test('the ant projection matches a time-stepped grind across Reborn stages', () => {
    const stageWidth = 100;
    const stageSpeed = 0.98;
    const slowdown = 1 / stageSpeed;
    const requiredProduction = elo => {
        const stages = Math.floor(elo / stageWidth);
        return stageWidth * (slowdown ** stages - 1) / (slowdown - 1)
            + (elo % stageWidth) * slowdown ** stages;
    };

    const startReborn = 20;
    const startELO = 550;
    const startCrumbs = 1e6;
    const workerAnts = 1_000;
    const breeders = 10;
    const crumbsPerWorker = 250;
    const workersPerBreeder = 1.5;
    const eloPerWorker = 1.5;
    const rebornSpeed = 0.01;
    const antBoost = 1.02;
    const workerBoost = 1.004;
    const antSpeed = (reborn, elo) => antBoost ** (reborn - startReborn)
        * workerBoost ** ((elo - startELO) / eloPerWorker);

    const forecast = (reborn, elo, crumbs, workers) => projectAntProductionETA({
        gameEstimateSeconds: (requiredProduction(elo) - requiredProduction(reborn)) / (rebornSpeed * elo),
        rebornELO: reborn,
        immortalELO: elo,
        logAntCounts: [Math.log(workers), Math.log(breeders)],
        logCrumbsMade: Math.log(crumbs),
        logCrumbs: Math.log(crumbs / 10),
        purchasedWorkers: 10,
        logSpeedPerRebornELO: Math.log(antBoost),
        logSpeedPerPurchasedWorker: Math.log(workerBoost),
        maxSeconds: 10_000
    }, {
        requiredProduction,
        eloPerWorker,
        effectiveELO: elo,
        logProduction: [Math.log(workers * crumbsPerWorker * antSpeed(reborn, elo)),
            Math.log(breeders * workersPerBreeder * antSpeed(reborn, elo))]
    });

    const firstETA = forecast(startReborn, startELO, startCrumbs, workerAnts);
    let seconds = 0;
    let reborn = startReborn;
    let crumbs = startCrumbs;
    let workers = workerAnts;
    let elo = startELO;
    let laterFinish;
    const dt = 0.01;
    while (reborn < elo && seconds < 10_000) {
        const gainedWorkers = Math.log(crumbs / startCrumbs) / Math.log(3);
        elo = startELO + gainedWorkers * eloPerWorker;
        const speed = antSpeed(reborn, elo);
        workers += breeders * workersPerBreeder * speed * dt;
        crumbs += workers * crumbsPerWorker * speed * dt;
        reborn += rebornSpeed * elo * stageSpeed ** Math.floor(reborn / stageWidth) * dt;
        seconds += dt;
        if (!laterFinish && reborn >= 300) laterFinish = seconds + forecast(reborn, elo, crumbs, workers);
    }

    assert.ok(firstETA > (requiredProduction(startELO) - requiredProduction(startReborn)) / (rebornSpeed * startELO));
    assert.ok(Math.abs(firstETA - seconds) / seconds < 0.01, `${firstETA} vs simulated ${seconds}`);
    assert.ok(Math.abs(laterFinish - seconds) / seconds < 0.01, `${laterFinish} vs simulated ${seconds}`);
});

test('the production forecast crosses a multi-million ELO gap with late-game crumb exponents', () => {
    const rebornELO = 18_375_000;
    const immortalELO = 21_149_000;
    const stageSpeed = 0.981;
    const requiredProduction = elo => {
        const stage = Math.floor(elo / 100_000);
        const reciprocal = 1 / stageSpeed;
        return (reciprocal ** stage - 1) * 100_000 / (reciprocal - 1)
            + (elo % 100_000) * reciprocal ** stage;
    };
    const baseELOPerSecond = (requiredProduction(immortalELO) - requiredProduction(rebornELO)) / 29_000;
    const logCrumbsMade = 8_175_000 * Math.LN10;
    const perAntLogRate = (logCrumbsMade - Math.log(56_000)) / 9;
    const logAntCounts = Array.from({ length: 9 }, (_, tier) => logCrumbsMade - (tier + 1) * perAntLogRate);
    const boostPerWorker = 3 * Math.log1p(0.004);
    const boostPerSpeedUpgrade = Math.log(1.12);
    const totalMasteryPower = 0.11296785284984548; // Nine level-12 masteries with their in-game cost slopes.
    const boostPerReborn = Math.log(1.02);
    const perWorkerELO = 1.1;
    const forecast = projectAntProductionETA({
        gameEstimateSeconds: 29_000,
        rebornELO,
        immortalELO,
        logAntCounts,
        logCrumbsMade,
        logCrumbs: logCrumbsMade - 1,
        purchasedWorkers: 17_130_000,
        logSpeedPerRebornELO: boostPerReborn,
        logSpeedPerPurchasedWorker: boostPerWorker,
        logSpeedPerAntSpeedUpgrade: boostPerSpeedUpgrade,
        masteryLevels: Array(9).fill(12),
        remainingELOUpgradeELO: 10_000_000,
        maxSeconds: 1_000_000
    }, {
        requiredProduction,
        eloPerWorker: perWorkerELO,
        effectiveELO: immortalELO,
        logProduction: logAntCounts.map(count => count + perAntLogRate)
    });

    // Eventually the ninth tier dominates. Its term scales with effective production time to the ninth power.
    // Independently approximate its late-game target slope, then integrate the native stage cost to catch-up.
    const slope = 9 * boostPerReborn * perWorkerELO * (1 / Math.log(3) + 1 / (4 * Math.LN10))
        / (1 - 9 * (boostPerWorker / Math.log(3) + boostPerSpeedUpgrade / Math.LN10) - totalMasteryPower);
    const catchUp = rebornELO + (immortalELO - rebornELO) / (1 - slope);
    let expected = 0;
    for (let elo = rebornELO; elo < catchUp; elo += 1_000) {
        const next = Math.min(elo + 1_000, catchUp);
        const speed = baseELOPerSecond * (1 + slope * ((elo + next) / 2 - rebornELO) / immortalELO);
        expected += (requiredProduction(next) - requiredProduction(elo)) / speed;
    }
    assert.ok(Math.abs(forecast - expected) / expected < 0.01, `${forecast} vs late-game approximation ${expected}`);
});

test('the forecast applies mastery output changes only if the run reaches their Reborn ELO threshold', () => {
    const native = {
        requiredProduction: elo => elo, eloPerWorker: 2, effectiveELO: 100,
        logProduction: [Math.log(10)]
    };
    const state = {
        gameEstimateSeconds: 100, rebornELO: 0, immortalELO: 100,
        logAntCounts: [Math.log(10)], logCrumbsMade: Math.log(1_000), logCrumbs: 0,
        purchasedWorkers: 10, logSpeedPerRebornELO: 0, logSpeedPerPurchasedWorker: 0, maxSeconds: 10_000
    };
    const mastery = { tier: 0, logOutputBoost: 10, logPerPurchaseBoost: 0.1, rebornELO: 1_000 };
    const forecast = upgrades => projectAntProductionETA({ ...state, upcomingMasteries: upgrades }, native);
    assert.equal(forecast([mastery]), forecast([]));
    assert.ok(forecast([{ ...mastery, rebornELO: 50 }]) > forecast([]));
});
