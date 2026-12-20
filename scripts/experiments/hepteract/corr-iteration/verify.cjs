// Run from the outer checkout after the captures and predictor comparisons.
const assert=require('node:assert/strict')
const {read,dir}=require('./predict.cjs')
const fs=require('fs'),path=require('path')
const protectedFields=['cubeBlessings','tesseractBlessings','hypercubeBlessings','platonicBlessings',
 'cubeUpgrades','platonicUpgrades','hepteracts','challenge15Exponent','overfluxOrbs']
const toggles=['autoOpenCubes','autoOpenTesseracts','autoOpenHypercubes','autoOpenPlatonicsCubes',
 'autoCubeUpgradesToggle','autoPlatonicUpgradesToggle','overfluxOrbsAutoBuy','tesseractAutoBuyerToggle']
const results={}
function compare(id,style,levels,expected){
 let baseline
 const rows=[]
 for(const l of levels){
    const r=read(id+'-0,'+l+'-'+style)
    baseline??=r.stages[0]
    assert.deepEqual(baseline,r.stages[0])
    assert.equal(baseline.level,0)
    assert.equal(r.stages[1].level,l)
    assert.equal(r.stages[1].elapsed,style==='full'?438000:88000)
    for(const s of r.stages){
        const p=s.data
        for(const k of protectedFields)assert.deepEqual(p[k],r.initial[k],k)
        for(const k of toggles)assert.equal(p[k],false,k)
        assert.ok(Object.values(p.hepteracts).every(h=>!h.AUTO))
        assert.deepEqual(p.challengecompletions.slice(11),r.initial.challengecompletions.slice(11))
        for(const k of ['wowCubes','wowTesseracts','wowHypercubes','wowPlatonicCubes','wowAbyssals'])assert.ok(p[k]>=r.initial[k])
    }
    const p=r.stages[1].data
    assert.equal(p.wowAbyssals,baseline.data.wowAbyssals)
    rows.push({level:l,c9:p.challengecompletions[9],c10:p.challengecompletions[10],hepteracts:r.payout})
 }
 const best=rows.reduce((a,b)=>a.hepteracts>b.hepteracts?a:b)
 assert.equal(best.level,expected)
 results[id+'-'+style]=rows
 console.log(id,style,levels.length,'branches, peak',best.level,'gain over first',100*(best.hepteracts/rows[0].hepteracts-1))
}
compare('2aca985','full',Array.from({length:11},(_,i)=>55+i),63)
compare('2aca985','short',Array.from({length:12},(_,i)=>55+i),63)
compare('483d704','short',[59,60,61],60)
compare('9a08e30','short',[57,58,59],58)
const seq=read('2aca985-0,61,62-full')
assert.deepEqual(seq.stages[1],read('2aca985-0,61-full').stages[1])
assert.deepEqual(seq.stages[0],read('2aca985-0-full').stages[0])
for(const [state,a,b] of [['0-full',55,63],['20-short',55,63],['0,61-full',62,63],['0,61,62-full',63,63],['0,62-full',63,63]]){
 const row=read('2aca985-'+state+'.worker')
 assert.deepEqual([row.first.level,row.best.level],[a,b])
}
for(const state of ['0-full','20-short'])assert.deepEqual(read('2aca985-'+state+'.iterations'),[55,62,63,63])
assert.deepEqual(read('ablation').map(r=>r.best),[63,55])
const other=['483d704','9a08e30','bcb2aba','40c1da1','5294e96','00ed9d5']
for(const id of other){
 const base=id+'-0-short'
 const r=read(base+'.worker')
 assert.equal(r.first.level,r.best.level)
 assert.equal(r.first.level,read(base+'.project').best.level)
}
fs.writeFileSync(path.join(dir,'comparison.json'),JSON.stringify(results,null,2))
console.log('Independent starting states, disabled spending, sequential replay and two search variants verified.')
