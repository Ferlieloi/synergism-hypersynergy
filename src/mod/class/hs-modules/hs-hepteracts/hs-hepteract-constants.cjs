// Research 175 buys the eight repeatable Constant upgrades. Recompute the
// shard floor after each round, using only buildings in this snapshot.
const prices = [1, 13, 17, 237, 316, 4216, 5623, 74989].map(Math.log10)
function settleConstants({ shardFloor, parseGameDataDecimal }, api, state) {
    const next = { ...state, constantUpgrades: state.constantUpgrades.slice() }
    const ctx = api.createCalculationSnapshot(next)
    for (let i = 0; i < 24; i++) {
        const shards = shardFloor(ctx, next)
        const same = shards === next.ascendShards
        next.ascendShards = shards
        if (!next.researches[175]) break
        const log = parseGameDataDecimal(shards).log10()
        const before = next.constantUpgrades[1]
        for (let j = 0; j < prices.length; j++) {
            const n = Math.floor(1 + log - prices[j])
            next.constantUpgrades[j + 1] = Math.max(next.constantUpgrades[j + 1], n)
        }
        if (same && next.constantUpgrades[1] === before) break
    }
    return next
}

module.exports = { settleConstants }
