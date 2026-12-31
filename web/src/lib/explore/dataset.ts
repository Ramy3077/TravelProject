import metaJson from '@/lib/data/generated/meta.json';
import factsVersion from '@/lib/data/generated/factsVersion.json';
import { adviceRules } from './advice';
import type { BakedFacts, CityFacts } from './facts';
import type { CityRecord, CostRecord, DataContext, DatasetMeta } from '@/lib/engine/types';

// The whole dataset in a compact, column-wise shape the browser can download
// once (~230 KB gzipped) and then run the real engine over. Every number is sent
// exactly as stored: rounding here would let a map verdict drift from the
// single-trip verdict.

/** [food, transit, accLow, accMid] */
type PackedCost = [number | null, number | null, number | null, number | null];

export interface PackedDataset {
  meta: DatasetMeta;
  /** [iso2, country name, country median cost] */
  countries: [string, string, PackedCost | null][];
  id: string[];
  name: string[];
  /** Index into `countries`. */
  country: number[];
  lat: number[];
  lon: number[];
  population: number[];
  /** 0 when the city has no cost row of its own. */
  cost: (PackedCost | 0)[];
  facts: BakedFacts;
}

/** Raise when PackedDataset changes shape: browsers cache the download for good. */
const PACK_VERSION = 4;
export const DATASET_URL = `/api/explore/dataset?v=${PACK_VERSION}-${encodeURIComponent(metaJson.builtAt)}-${factsVersion.version}`;

const pack = (c: CostRecord): PackedCost => [c.foodDaily, c.transitDaily, c.accLow, c.accMid];
const unpack = ([foodDaily, transitDaily, accLow, accMid]: PackedCost): CostRecord => ({
  foodDaily,
  transitDaily,
  accLow,
  accMid,
  dataQuality: null, // not used by the engine
});

export function packDataset(cities: readonly CityRecord[], ctx: DataContext, facts: BakedFacts): PackedDataset {
  const countryIndex = new Map<string, number>();
  const out: PackedDataset = {
    meta: ctx.meta(), countries: [], id: [], name: [], country: [], lat: [], lon: [], population: [], cost: [], facts,
  };
  for (const c of cities) {
    // Keyed by code and name: the source has a few territories sharing a code.
    const key = `${c.iso2}|${c.country}`;
    let ci = countryIndex.get(key);
    if (ci === undefined) {
      ci = out.countries.length;
      countryIndex.set(key, ci);
      const median = ctx.getCountryMedian(c.iso2);
      out.countries.push([c.iso2, c.country, median ? pack(median) : null]);
    }
    const cost = ctx.getCost(c.id);
    out.id.push(c.id);
    out.name.push(c.name);
    out.country.push(ci);
    out.lat.push(c.lat);
    out.lon.push(c.lon);
    out.population.push(c.population);
    out.cost.push(cost ? pack(cost) : 0);
  }
  return out;
}

export interface ExploreDataset {
  /** Largest population first, as in the source data. */
  cities: CityRecord[];
  indexById: Map<string, number>;
  /** The same interface the server repository implements, so the engine cannot tell them apart. */
  ctx: DataContext;
  facts: CityFacts;
}

export function unpackDataset(p: PackedDataset): ExploreDataset {
  const cities: CityRecord[] = [];
  const indexById = new Map<string, number>();
  const costs = new Map<string, CostRecord>();
  const medians = new Map<string, CostRecord>();
  for (const [iso2, , median] of p.countries) if (median) medians.set(iso2, unpack(median));
  for (let i = 0; i < p.id.length; i++) {
    const [iso2, country] = p.countries[p.country[i]];
    const id = p.id[i];
    cities.push({ id, name: p.name[i], country, iso2, lat: p.lat[i], lon: p.lon[i], population: p.population[i] });
    indexById.set(id, i);
    const cost = p.cost[i];
    if (cost !== 0) costs.set(id, unpack(cost));
  }
  const costCities = cities.filter((c) => costs.has(c.id));
  return {
    cities,
    indexById,
    facts: { ...p.facts, climate: null },
    ctx: {
      getCity: (id) => cities[indexById.get(id) ?? -1],
      getCost: (id) => costs.get(id),
      getCountryMedian: (iso2) => medians.get(iso2),
      searchCities: () => [], // autocomplete stays on the server
      costCities: () => costCities,
      ...adviceRules(p.facts, (id) => indexById.get(id)),
      meta: () => p.meta,
    },
  };
}

/** Decompresses and parses the body of DATASET_URL. */
export async function readPackedDataset(res: Response): Promise<PackedDataset> {
  if (!res.ok || !res.body) throw new Error(`City data: HTTP ${res.status}`);
  const json = res.body.pipeThrough(new DecompressionStream('gzip'));
  return (await new Response(json).json()) as PackedDataset;
}
