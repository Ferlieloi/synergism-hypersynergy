const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { decodeSave, readSaveFile } = require('../../harness/lib/game.cjs');
const roots = process.argv.slice(2);
const rows = new Map();
for (const root of roots) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true, recursive: true })) {
        if (!entry.isFile() || !/^(?:Synergism.*\.txt|\[HS\].*\.json|save\.txt|Synsave.*\.txt)$/i.test(entry.name)) continue;
        const file = path.join(entry.parentPath, entry.name);
        try {
            const {save} = readSaveFile(file);
            const p = decodeSave(save);
            const hash = crypto.createHash('sha256').update(save).digest('hex').slice(0, 7);
            if (rows.has(hash)) continue;
            const groups = p.hepteracts && Object.entries(p.hepteracts).filter(([k]) => ['accelerator','acceleratorBoost','multiplier','challenge'].includes(k)).map(([k,v])=>[k,v.BAL]);
            const rune = p.runes?.antiquities ?? p.runeEXP?.[6] ?? p.runeexp?.[6] ?? 0;
            rows.set(hash, { file, hash, version:p.versionNumber ?? p.version, sing:p.singularityCount??0, highestSing:p.highestSingularityCount??0, chal:p.currentChallenge?.ascension, c14:p.highestchallengecompletions?.[14], aoag:p.platonicUpgrades?.[20], rune, runeLevel:p.runeLevels?.[6] ?? p.runelevels?.[6], c15:p.challenge15Exponent, hepts:p.wowAbyssals, groups });
        } catch { }
    }
}
const interesting = [...rows.values()].filter(x => x.c14 > 0);
console.error('Decoded %d distinct saves, %d with C14 completion', rows.size, interesting.length);
for (const row of interesting) console.log(JSON.stringify(row));
