const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');

// Expose internal calculations only in this in-memory test bundle.
async function main() {
  const root = path.resolve(__dirname, '../..');
  const optimizer = path.join(root, 'src/mod/class/hs-modules/hs-heater/hs-heater-optimizer-engine.ts');
  const bundled = await esbuild.build({
    stdin: { contents: `export { createHeaterOptimizerEngine } from './src/mod/class/hs-modules/hs-heater/hs-heater-optimizer-engine';
      export { HSHeaterOptimizer } from './src/mod/class/hs-modules/hs-heater/hs-heater-optimizer';
      export { inputDefinitions } from './src/mod/class/hs-modules/hs-heater/hs-heater-input-config';
      export { default as Decimal } from 'break_infinity.js';`, resolveDir: root, loader: 'ts' },
    bundle: true, write: false, platform: 'node', format: 'cjs',
    plugins: [{ name: 'heater-test-internals', setup(build) {
      build.onResolve({ filter: /hs-logger$/ }, () => ({ path: 'logger', namespace: 'test' }));
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({
        contents: 'export const HSLogger = {log(){},debug(){},warn(){},error(){}};', loader: 'ts',
      }));
      build.onLoad({ filter: /hs-heater-optimizer-engine\.ts$/ }, () => ({
        contents: fs.readFileSync(optimizer, 'utf8').replace('return { createResult };',
          'return { createResult, Loadout, fillStatsAndOptionsFromInput, generateVoucherTable, createLuckScaledResourceEvaluator, findResourceVoucherOpt, trimTable, addLastPriorityVouchers, createCubeLuckEvaluator, createQuarkLuckEvaluator, fullAllAmbLoadout, mergeIndependentTables };'),
        loader: 'ts',
      }));
    } }],
  });
  const runtime = new Module(path.join(root, 'heater-test-runtime.cjs'), module);
  runtime.filename = path.join(root, 'heater-test-runtime.cjs');
  runtime.paths = module.paths;
  runtime._compile(bundled.outputFiles[0].text, runtime.filename);
  const { Decimal, inputDefinitions, createHeaterOptimizerEngine, HSHeaterOptimizer } = runtime.exports;
  const { Loadout, fillStatsAndOptionsFromInput, generateVoucherTable, createLuckScaledResourceEvaluator,
    findResourceVoucherOpt, trimTable, addLastPriorityVouchers, createCubeLuckEvaluator,
    createQuarkLuckEvaluator, fullAllAmbLoadout, mergeIndependentTables } = createHeaterOptimizerEngine();
  const input = {
    ...Object.fromEntries(inputDefinitions.map(field => [field.key, field.type === 'boolean' ? false : 0])),
    amb: 20_000_000, ramb: 100, blueberries: 30, luckBaseNoAmb: 500,
    luckMultNoAmb: 0.2, luckConversion: 10, baseObt: 100, baseOff: 100,
    currentSingularity: 100, ascSpeed: 1, quarksOwned: 1, qHept: 1,
    runeSiExp: new Decimal(1), runeSiRC: 1, runeSiEffectiveLevelMultiplier: 1,
    runeSiBonusLevelsTalismanNoAmbrosia: 0, runeIaExp: new Decimal(1),
    runeIaBonusLevelsTotal: new Decimal(0), runeIaBonusLevelsTalisman: new Decimal(0),
    baseTalismanPower: new Decimal(1), exalt5Unlocked: true, exalt9Unlocked: true,
    panthemaLevel: 3, tauPower: 1, shopAmbrosiaLuck1: 10, freeShopLevelsInfinity: 10,
    ambrosiaUpgradeBonusLevels: {}, ambrosiaUpgradeBlueberryCostReductions: {},
    shopUpgradeRawLevels: { obtainiumEX3: 100, offeringEX3: 100, shopAmbrosiaLuck5: 500 },
    shopBonusLevelsNoAmbrosia: { offering: 0, obtainium: 0, cubes: 0, speed: 0,
      quark: 0, ambrosiaLuck: 5, redAmbrosiaLuck: 0, ambrosiaGeneration: 0, infinity: 10 },
    heaterOptions: {},
  };
  const loadout = levels => {
    const result = new Loadout();
    result.upgradeLevels = { ...levels };
    result.satisfyPrerequisites();
    return result;
  };
  const close = (actual, expected, context) => assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)),
    `${context}: ${actual} != ${expected}`,
  );
  // A later heat must not change the model or cached calculations of an earlier one.
  const first = createHeaterOptimizerEngine();
  const second = createHeaterOptimizerEngine();
  first.fillStatsAndOptionsFromInput(input);
  const firstLoadout = new first.Loadout();
  firstLoadout.upgradeLevels = { ambrosiaLuck1: 20, ambrosiaInfiniteShopUpgrades1: 10 };
  const firstValues = [firstLoadout.luck, firstLoadout.getStat('obt'), firstLoadout.cost];
  second.fillStatsAndOptionsFromInput({ ...input, exalt: 6, blueberries: 6,
    luckBaseNoAmb: 10, baseObt: 5, bonusRow3: 3, panthemaLevel: 0 });
  const secondLoadout = new second.Loadout();
  secondLoadout.upgradeLevels = { ...firstLoadout.upgradeLevels };
  assert.notEqual(secondLoadout.luck, firstValues[0], 'independent heat has its own stats');
  close(firstLoadout.getStat('luck', true), firstValues[0], 'first heat luck after second heat');
  close(firstLoadout.getStat('obt', true), firstValues[1], 'first heat shop cache after second heat');
  assert.equal(firstLoadout.cost, firstValues[2], 'first heat upgrade costs remain independent');
  let checked = 0;
  // Directly compare the fast formula with complete unions, including Jack,
  // Red/Purple bonus levels, Leo's five-berry threshold and disabled effects.
  for (const exalt of [0, 4, 6, 8]) for (const purpleLeoLevel of [0, 3]) {
    const state = { ...input, exalt, purpleLeoLevel, blueberries: 14, bonusRow3: 2,
      horseShoe: { baseRuneLevel: 15, talismanLevelsPerPower: 10, shopLevel: 0 },
      ambrosiaUpgradeBonusLevels: { ambrosiaInfiniteShopUpgrades1: 3, ambrosiaFreeLuckUpgrades: 2,
        ambrosiaTalismanBonusRuneLevel: 3 } };
    fillStatsAndOptionsFromInput(state);
    const luck = [0, 10, 30].map(level => loadout({ ambrosiaLuck1: 20, ambrosiaLuck2: level,
      ambrosiaFreeLuckUpgrades: 10 }));
    const left = [0, 1, 20].map(level => loadout({ ambrosiaInfiniteShopUpgrades1: level,
      ambrosiaTalismanBonusRuneLevel: level, ambrosiaObtainium1: 1, ambrosiaOffering1: 2 }));
    for (const stat of ['obt', 'off']) {
      const evaluator = createLuckScaledResourceEvaluator(left, luck, stat);
      for (const candidate of left) for (let index = 0; index < luck.length; index++) {
        const actual = evaluator.evaluate(candidate, index, false);
        const union = Loadout.union(candidate, luck[index]);
        close(actual.value, union.getStat(stat), `${stat}, Exalt ${exalt}, Leo ${purpleLeoLevel}`);
        assert.equal(actual.cost, union.cost);
        assert.equal(actual.blueberryCost, union.blueberryCost);
        checked++;
      }
    }
  }
  // Brute force every resource/Luck/voucher combination at several budgets.
  // Includes no vouchers, intermediate purchases and the full 60 levels.
  const selected = new Set();
  for (const blueberries of [6, 30]) for (const amb of [50_000, 1_000_000, 3_000_000, 20_000_000]) {
    const state = { ...input, amb, blueberries };
    fillStatsAndOptionsFromInput(state);
    const vouchers = generateVoucherTable('vouchers');
    const luck = trimTable([0, 10, 20, 40, 60].map(level => loadout({ ambrosiaTutorial: 10, ambrosiaLuck1: level })), 'luck');
    for (const stat of ['obt', 'off']) {
      const key = stat === 'obt' ? 'ambrosiaObtainium1' : 'ambrosiaOffering1';
      const resources = [0, 1, 2].map(level => loadout({ [key]: level }));
      let expected = new Loadout();
      for (const resource of resources) for (const voucher of vouchers) for (const right of [new Loadout(), ...luck]) {
        const union = Loadout.union(Loadout.union(resource, voucher), right);
        if (union.blueberryCost > state.blueberries) union.fixBlueberryUpgrades();
        if (union.cost > amb || union.blueberryCost > state.blueberries) continue;
        if (union.getStat(stat) > expected.getStat(stat)
          || (union.getStat(stat) === expected.getStat(stat) && union.cost < expected.cost)) expected = union;
      }
      const actual = findResourceVoucherOpt(resources, luck, vouchers, stat);
      close(actual.getStat(stat), expected.getStat(stat), `${stat}, budget ${amb}`);
      assert.equal(actual.cost, expected.cost, `${stat}, budget ${amb}: ${JSON.stringify(actual.upgradeLevels)} vs ${JSON.stringify(expected.upgradeLevels)}`);
      assert.ok(actual.blueberryCost <= state.blueberries);
      selected.add(actual.getStat('vouchers'));
      checked++;
    }
    // Last-priority allocation cannot replace or reduce purchased Luck levels.
    const base = luck.filter(candidate => candidate.cost <= amb).at(-1);
    const result = addLastPriorityVouchers(base, vouchers, 'luck');
    assert.equal(result.upgradeLevels.ambrosiaLuck1, base.upgradeLevels.ambrosiaLuck1);
    assert.ok(result.cost <= amb && result.blueberryCost <= state.blueberries);
  }
  assert.ok(selected.has(0) && selected.has(60) && [...selected].some(level => level > 0 && level < 60));
  console.log(`Passed ${checked} heater voucher checks; selected voucher counts: ${[...selected].join(', ')}`);

  const reactor = {
    blueRoutingPercent: 50, redRoutingPercent: 50, blueCapacity: 500_000,
    encabulatorSpeed: 12, purpleRequirementWithoutTwoMind: 125_000,
    blueStoredPoints: 0, redStoredPoints: 0,
    cancerPurplePointsPerBlueOrRedFill: 0, purpleFillBluePoints: 0, purpleFillRedPoints: 0,
    scorpioConversionMultiplier: 1, ariesBarPointMultiplier: 1,
    overcapEnabled: false, barDependenceEnabled: false,
  };
  for (const exalt of [0, 4, 6]) {
    fillStatsAndOptionsFromInput({
      ...input, exalt, reactor, rSpeed: 4, redBarMaxWithoutTwoMind: 7_500,
      ambSpeedNoAmbBerries: 1_000, blueBarRequirementBeforeRounding: 25_000_000, blueBarMaxWithoutTwoMind: 25_000_000,
      purple: { purpleHoneyLuck: 100, purpleHoneyPerExtraction: 1, craftRedAmbrosiaCost: 100, craftPurpleHoneyCost: 1 },
      shopUpgradeRawLevels: { ...input.shopUpgradeRawLevels, shopPurpleHoneyLuck: 100 },
      shopBonusLevelsNoAmbrosia: { ...input.shopBonusLevelsNoAmbrosia, purpleHoneyLuck: 20 },
    });
    const withVouchers = loadout({ ambrosiaInfiniteShopUpgrades1: 10 });
    const vouchers = withVouchers.getStat('vouchers');
    const levels = { ...withVouchers.upgradeLevels, ambrosiaInfiniteShopUpgrades1: 0 };
    const baseline = loadout(levels);
    close(withVouchers.getStat('mLuck') - baseline.getStat('mLuck'), 0.0001 * vouchers, 'Luck 5 voucher bonus');
    const honeyLuck = infinity => exalt === 4 ? 100
      : 100 + 0.01 * (100 + 20 + infinity) + 0.01 * 3 * 20 * (1 + 0.01 * 3 * infinity);
    close(withVouchers.getStat('incomeHoney') / baseline.getStat('incomeHoney'),
      honeyLuck(10 + vouchers) / honeyLuck(10), 'shop and Panthema honey luck');
  }
  const horseShoe = { baseRuneLevel: 15, talismanLevelsPerPower: 10, shopLevel: 12 };
  const horseInput = {
    ...input, horseShoe, bonusRow3: 3, bonusRow4: 2, bonusRow5: 2, redLuckBase: 200,
    oneMindUnlocked: true, ascSpeed: 1.01, ascSpread: 0.03,
    ambrosiaUpgradeBonusLevels: { ambrosiaTalismanBonusRuneLevel: 10 },
    ambSpeedNoAmbBerries: 1_000, rSpeed: 4, rBar: 7_500,
    blueBarRequirementBeforeRounding: 25_000_000, blueBarMaxWithoutTwoMindAndBrick: 25_000_000,
    redBarMaxWithoutTwoMind: 7_500, reactor,
    purple: { purpleHoneyLuck: 110, purpleHoneyPerExtraction: 1, craftRedAmbrosiaCost: 100, craftPurpleHoneyCost: 1 },
  };
  const talisman = { ambrosiaTalismanBonusRuneLevel: 20 };
  const runeDelta = (20 + 10) / 200 * horseShoe.talismanLevelsPerPower;
  for (const exalt of [0, 4, 6, 8]) {
    fillStatsAndOptionsFromInput({ ...horseInput, exalt });
    const empty = loadout({});
    const power = loadout(talisman);
    const delta = exalt === 6 || exalt === 8 ? 0 : runeDelta;
    close(power.luck - empty.luck, 2 * delta * (1 + empty.getStat('mLuck')), 'Horse Shoe blue luck');
    const convertedLuck = luck => Math.floor((luck - 100) / horseInput.luckConversion);
    close(power.getStat('rLuck') - empty.getStat('rLuck'),
      0.4 * delta + convertedLuck(power.luck) - convertedLuck(empty.luck), 'Horse Shoe red luck');
    close(power.getStat('incomeHoney') / empty.getStat('incomeHoney'),
      (110 + 0.2 * delta) / 110, 'Horse Shoe honey luck');
    assert.equal(fullAllAmbLoadout().upgradeLevels.ambrosiaTalismanBonusRuneLevel ?? 0, delta > 0 ? 100 : 0);

    const left = [loadout(talisman), loadout({ ...talisman, ambrosiaSingReduction1: 2 })];
    const right = [loadout({ ambrosiaLuckCube1: 10, ambrosiaBrickOfLead: 8 })];
    const cube = createCubeLuckEvaluator(right, 'cube', false);
    for (const candidate of left)
      close(cube.evaluate(candidate, 0, false).value, Loadout.union(candidate, right[0]).getStat('cube'),
        `cube union (Exalt ${exalt}, ${candidate.format})`);
    const octLeft = [loadout({ ambrosiaSingReduction1: 2 })];
    const octRight = [loadout({ ...talisman, ambrosiaLuckCube1: 10, ambrosiaBrickOfLead: 8 })];
    const oct = createCubeLuckEvaluator(octRight, 'oct', false);
    close(oct.evaluate(octLeft[0], 0, false).value, Loadout.union(octLeft[0], octRight[0]).getStat('oct'), 'oct union');
    const quarkRight = [loadout({ ambrosiaLuckQuark1: 10, ambrosiaBrickOfLead: 8 })];
    const quark = createQuarkLuckEvaluator(left, quarkRight);
    close(quark.evaluate(left[0], 0, false).value, Loadout.union(left[0], quarkRight[0]).getStat('quark'), 'quark union');
    for (const stat of ['obt', 'off', 'obtAndOff']) {
      const resourceLeft = [loadout({ ...talisman, ambrosiaObtainium1: 2, ambrosiaOffering1: 2 })];
      const luckRight = [loadout({ ambrosiaLuck1: 20 })];
      const evaluator = createLuckScaledResourceEvaluator(resourceLeft, luckRight, stat);
      close(evaluator.evaluate(resourceLeft[0], 0, false).value, Loadout.union(resourceLeft[0], luckRight[0]).getStat(stat), stat);
    }
    const direct = loadout({ ambrosiaCubes2: 60, ambrosiaQuarks2: 60, ambrosiaObtainium1: 2, ambrosiaOffering1: 2 });
    for (const stat of ['cube', 'quark', 'obt', 'off', 'obtAndOff']) {
      const [merged] = mergeIndependentTables([direct], [power], stat, true);
      close(merged.getStat(stat), Loadout.union(direct, power).getStat(stat), `${stat} rune frontier`);
    }
  }

  for (const [baseRuneLevel, shopLevel, postAoag, power] of [
    [15, 12, false, 2],
    [24, 12, false, 2], [25, 12, false, 2],
    [15, 0, false, 2], [15, 12, true, 0],
  ]) {
    fillStatsAndOptionsFromInput({ ...horseInput, postAoag,
      horseShoe: { ...horseShoe, baseRuneLevel, shopLevel } });
    const penalty = level => 1 - Math.min(300, level * shopLevel) / 1000;
    const ratio = penalty(baseRuneLevel) / penalty(baseRuneLevel + runeDelta);
    close(loadout(talisman).getStat('mOff') / loadout({}).getStat('mOff'), ratio ** power, 'Horse Shoe penalty');
  }
  fillStatsAndOptionsFromInput({ ...horseInput, currentSingularity: 1, bonusRow4: 0,
    horseShoe: { ...horseShoe, baseRuneLevel: 24 } });
  close(loadout(talisman).getStat('oct') / loadout({}).getStat('oct'), 1,
    'Horse Shoe cannot reduce the ascension-speed penalty below 1');
  const reducer = loadout({ ambrosiaSingReduction1: 1 });
  const power = loadout(talisman);
  const [merged] = mergeIndependentTables([reducer], [power], 'obtAndOff', true);
  close(merged.getStat('obtAndOff'), Loadout.union(reducer, power).getStat('obtAndOff'),
    'Horse Shoe penalties cancel after SR removes the last singularity');

  const optimize = (settings, heaterOptions) =>
    HSHeaterOptimizer.createHeaterOptimizerResultFromInput({ ...horseInput, ...settings, heaterOptions });
  const levels = (result, key) => JSON.parse(result[key][0][0]);
  const tutorial = optimize({ amb: 100, horseShoe: undefined, postAoag: true },
    { quarks: true, cubes: true, oct: true });
  for (const key of ['quarks', 'cubes', 'oct'])
    assert.equal(levels(tutorial, key).ambrosiaTutorial, 9, key);
  const bars = optimize({ amb: 101, blueberries: 0 }, { luck: true, purple: true });
  for (const key of ['luck', 'rLuck', 'allAmb', 'purpleHoney', 'purpleAmb', 'purpleHoneyOpt', 'purpleAmbOpt'])
    assert.equal(levels(bars, key).ambrosiaTalismanBonusRuneLevel, 1, key);
  const resources = optimize({ amb: 101, baseObt: 100_000, baseOff: 100_000 },
    { obtOff: true, obtAndOff: true });
  for (const key of ['obt', 'off', 'obtAndOff'])
    assert.equal(levels(resources, key).ambrosiaTalismanBonusRuneLevel, 1, key);
  const legacyBars = optimize({ amb: 101, reactor: undefined, horseShoe: undefined }, { luck: true });
  assert.equal(levels(legacyBars, 'luck').ambrosiaTalismanBonusRuneLevel, undefined);

  const srInput = { amb: 14_000_000, blueberries: 0, exalt: 9, oneMindUnlocked: false,
    ascSpeed: 1, ascSpread: 0, currentSingularity: 275, horseShoe: undefined,
    quarksOwned: 1, panthemaLevel: 0, shopUpgradeRawLevels: {},
    ambrosiaUpgradeBlueberryCostReductions: { ambrosiaSingReduction2: 4 } };
  const pre = optimize(srInput, { oct: true });
  assert.equal(levels(pre, 'oct').ambrosiaSingReduction2, 1);
  const post = optimize({ ...srInput, postAoag: true }, { oct: true });
  assert.equal(levels(post, 'oct').ambrosiaSingReduction2, undefined);
  console.log('Passed Heater Horse Shoe, standalone Tutorial, and Octeract reduction checks');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
