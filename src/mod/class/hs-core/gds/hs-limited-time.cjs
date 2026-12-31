// Calculate.ts calls this Exalt6. Helper.addTimers('singularity') uses
// elapsed seconds, even with Brick of Lead or One Mind equipped.
function limitedTimeClock(data) {
    const challenge = data.singularityChallenges?.limitedTime
    if (!challenge?.enabled) return
    const n = challenge.completions
    const limit = n >= 10 ? 114 - 6 * (n - 10) : 660 - 60 * n
    const perMinute = n >= 10 ? 60 + 10 * (n - 10) : 10 + 3 * n
    return { remaining: limit - (data.singChallengeTimer ?? 0), divisor: perMinute ** (1 / 60) }
}

module.exports = { limitedTimeClock }
