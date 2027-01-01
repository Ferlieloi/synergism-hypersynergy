import type { HSGameCalculationContext } from '../../hs-core/gds/hs-gamedata-api';
import type { ConsumableGameEvent, VanillaGlobalEvent } from '../../../types/data-types/hs-event-data';

type TimedEvent = Readonly<Pick<VanillaGlobalEvent, 'end'> & Partial<VanillaGlobalEvent>>;
const bonuses = ['quark', 'goldenQuark', 'cubes', 'powderConversion', 'ascensionSpeed', 'globalSpeed',
    'ascensionScore', 'antSacrifice', 'offering', 'obtainium', 'octeract', 'blueberryTime', 'ambrosiaLuck', 'oneMind'] as const;

// Only adjust the planner's private snapshot. Native event pages stack with
// the global event and use the pinned clock. Bell ends use wall time, even
// when the server's last reported amount is stale.
export function bonusSnapshot(context: HSGameCalculationContext, now: number,
    native?: Readonly<ConsumableGameEvent>, pages?: { now: number; pageBuffs: readonly TimedEvent[] }) {
    const source = native ?? context.eventData?.HAPPY_HOUR_BELL;
    const ends = source?.ends?.filter(t => Number.isFinite(t) && t > now).sort((a,b) => a - b) ?? [];
    const pinned = Number.isFinite(pages?.now) ? pages!.now : now;
    const global = context.vanillaGlobalEvent;
    const events: TimedEvent[] = [...(global ? [global] : []), ...(pages?.pageBuffs ?? [])]
        .filter(e => Number.isFinite(e.end) && e.end >= pinned);
    if (!ends.length && !events.length && !context.isEvent && !global && !context.eventData?.HAPPY_HOUR_BELL?.amount)
        return { hsPlannerContext: context, hsBonusClock: undefined };

    // Native page/global bonuses include their last millisecond. Capture
    // absolute ends for invalidation, relative seconds for deterministic
    // worker replay. Advancing the ascension timer never advances either clock.
    const expiry = (e: TimedEvent) => (Math.floor(e.end) + 1 - pinned) / 1000;
    const total = (list: TimedEvent[]) => {
        if (!list.length) return null;
        const merged: VanillaGlobalEvent = { name: [], url: [], color: [], start: 0,
            end: Math.max(...list.map(e => e.end)), quark: 0, goldenQuark: 0, cubes: 0, powderConversion: 0,
            ascensionSpeed: 0, globalSpeed: 0, ascensionScore: 0, antSacrifice: 0, offering: 0,
            obtainium: 0, octeract: 0, blueberryTime: 0, ambrosiaLuck: 0, oneMind: 0 };
        for (const e of list) for (const k of bonuses) if (Number.isFinite(e[k])) merged[k] += e[k]!;
        return merged;
    };
    const combined = total(events);
    const hsPlannerContext = { ...context, vanillaGlobalEvent: combined, isEvent: !!combined || !!ends.length,
        eventData: source ? { HAPPY_HOUR_BELL: { ...source, amount: ends.length, ends } } : undefined };
    const times = ends.map(t => (t - now) / 1000);
    const changes = [...new Set([...times, ...events.map(expiry)])].sort((a,b) => a - b);
    if (!changes.length) return { hsPlannerContext, hsBonusClock: undefined };
    const key = JSON.stringify([ends, events.map(e => [e.end, ...bonuses.map(k => e[k] ?? 0)])]);
    const stages = [0, ...changes].map(at => {
        const bells = times.filter(t => t > at).length;
        const event = at ? total(events.filter(e => expiry(e) > at)) : combined;
        return { at, bells, active: !!event || !!bells, cubes: 1 + (event?.cubes ?? 0) + (bells ? .5 + .05 * (bells - 1) : 0),
            score: 1 + (event?.ascensionScore ?? 0), speed: 1 + (event?.ascensionSpeed ?? 0),
            event,
            powder: 1 + (event?.powderConversion ?? 0) };
    });
    return { hsPlannerContext, hsBonusClock: { key, origin: now, stages } };
}
