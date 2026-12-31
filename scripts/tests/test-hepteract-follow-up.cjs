const assert = require('node:assert/strict')
const { test } = require('node:test')
const { followUpActions } = require('../experiments/hepteract/challenge-plans.cjs')

const visit = {action:'challenges',at:0,targets:[{id:11,target:41},{id:13,target:41}]}
const push = {action:'push',at:8,afterPushLevel:39}
const purchase = {action:'buy',at:0,steps:[{upgrade:15}]}

test('a stopped order can advise immediate visits and a later push, or neither',()=>{
    assert.deepEqual(followUpActions([visit,push,{action:'ascend'},purchase]),[visit,push])
    assert.deepEqual(followUpActions([visit,{action:'value pending payout'},push]),[visit])
    assert.deepEqual(followUpActions([push]),[push])
    assert.deepEqual(followUpActions([]),[])
})

test('advice that depends on a purchase cannot survive an interrupted order',()=>{
    assert.deepEqual(followUpActions([purchase,visit,push]),[])
    assert.deepEqual(followUpActions([{action:'buy AOAG',at:0},push]),[])
    assert.deepEqual(followUpActions([{action:'ascend'},visit,push]),[])
})
