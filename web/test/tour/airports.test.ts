import { describe, expect, it } from 'vitest';
import { repository } from '@/lib/data/repository';
import { NO_BENDS } from '@/lib/tour/types';
import { planTrip } from '@/lib/tour/plan';
import { buildProblem, isHome } from '@/lib/tour/problem';
import { HELD_OUT, REQUESTS } from './requests';

const id = (name: string, iso2: string) => repository.searchCities(name, 20).find((c) => c.name === name && c.iso2 === iso2)!.id;

describe('flights', () => {
  // Every trip in one test, as each takes a second or two to plan.
  it('never go to or from a stop with no airport near, in the 72 test trips', () => {
    const bad: string[] = [];
    let flights = 0;
    for (const s of [...REQUESTS, ...HELD_OUT]) {
      const o = planTrip(buildProblem(s, repository), repository, NO_BENDS);
      if (!o.ok) continue;
      for (const l of o.plan.legs) {
        if (l.mode !== 'flight') continue;
        flights++;
        for (const end of [l.fromId, l.toId]) if (end !== s.originId && !repository.airportNear!(end)) bad.push(repository.getCity(end)!.name);
      }
      for (const x of o.plan.stops) {
        if (repository.bedCheck!(x.city.id) !== undefined || !repository.adviceClear!(x.city) || isHome(repository.getCity(s.originId)!, x.city)) bad.push(`suggested ${x.city.name}`);
      }
    }
    expect(flights).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  }, 120_000);

  it('are not made up for a must-see city either: it is reached over land from another stop', () => {
    const s = { ...REQUESTS[0], originId: id('London', 'GB') };
    const cordoba = id('Cordoba', 'ES');
    const p = buildProblem(s, repository);
    expect(p.homeCost[p.indexOf.get(cordoba)!]).toBe(Infinity);
    const kept = planTrip(p, repository, { ...NO_BENDS, pins: [cordoba] });
    expect(kept.ok).toBe(true);
    if (!kept.ok) return;
    const at = kept.plan.stops.findIndex((x) => x.city.id === cordoba);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(kept.plan.stops.length - 1);
    // On its own there is no way there, and the answer says so rather than inventing a flight.
    expect(planTrip(p, repository, { ...NO_BENDS, order: [cordoba] })).toEqual({ ok: false, reason: 'unreachable' });
  }, 30_000);
});
