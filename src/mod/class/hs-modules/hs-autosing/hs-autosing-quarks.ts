interface AutosingQuarkData {
    quarkLedger?: { awarded?: { ants?: unknown } };
    ants?: { quarksGainedFromAnts?: unknown };
    quarksThisSingularity?: unknown;
}

function readQuarks(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function readAutosingQuarkStats(data: AutosingQuarkData) {
    return {
        quarksFromAnts: readQuarks(data.quarkLedger?.awarded?.ants) ?? readQuarks(data.ants?.quarksGainedFromAnts) ?? 0,
        quarksThisSingularity: readQuarks(data.quarksThisSingularity) ?? 0,
    };
}
