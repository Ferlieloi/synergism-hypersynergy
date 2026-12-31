export function workerOptions(device: { hardwareConcurrency?: number, deviceMemory?: number }, requested?: unknown):
    { maximum: number, automatic: number, selected: number, count: number };
