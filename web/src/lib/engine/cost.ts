import type { Confidence, CostRecord, DataContext, DataCoverage } from './types';

export type CostField = Exclude<keyof CostRecord, 'dataQuality'>;

/**
 * Global last-resort defaults (USD/day, per person), used when we have neither
 * city nor country data. Ported from the original Java fallbacks (food $40,
 * accom $50/$100) and nudged up to rough present-day global averages to match
 * the now CPI-adjusted dataset (the old engine had no transit fallback at all,
 * because it never used transit). This branch is "low" confidence regardless.
 */
export const GLOBAL_DEFAULT_COST: Required<Omit<CostRecord, 'dataQuality'>> & { dataQuality: null } = {
  foodDaily: 48,
  transitDaily: 15,
  accLow: 15.2, // rent / 30, like the rows it stands in for: the median city
  accMid: 21.7,
  dataQuality: null,
};

export interface ResolvedCost {
  cost: CostRecord;
  coverage: DataCoverage;
  /** Whether this figure is the global default because the source row has none. */
  isWorldAverage: (field: CostField) => boolean;
}

/**
 * Resolve a destination's cost data with a graceful fallback chain:
 *   city row → country median → global default.
 * Each step down lowers confidence (see lineConfidence), and so does a gap in the
 * chosen row, which is filled from the global default.
 */
export function resolveCost(ctx: DataContext, cityId: string, iso2: string): ResolvedCost {
  const city = ctx.getCost(cityId);
  if (city && hasAnyValue(city)) {
    return resolved(city, 'city');
  }
  const country = ctx.getCountryMedian(iso2);
  if (country && hasAnyValue(country)) {
    return resolved(country, 'country-fallback');
  }
  return { cost: { ...GLOBAL_DEFAULT_COST }, coverage: 'global-fallback', isWorldAverage: () => true };
}

const resolved = (row: CostRecord, coverage: DataCoverage): ResolvedCost => ({
  cost: fillGaps(row),
  coverage,
  isWorldAverage: (field) => row[field] == null,
});

const hasAnyValue = (c: CostRecord): boolean =>
  c.foodDaily != null || c.transitDaily != null || c.accLow != null || c.accMid != null;

/** Backfill any individual missing field from the global defaults. */
function fillGaps(c: CostRecord): CostRecord {
  return {
    foodDaily: c.foodDaily ?? GLOBAL_DEFAULT_COST.foodDaily,
    transitDaily: c.transitDaily ?? GLOBAL_DEFAULT_COST.transitDaily,
    accLow: c.accLow ?? GLOBAL_DEFAULT_COST.accLow,
    accMid: c.accMid ?? GLOBAL_DEFAULT_COST.accMid,
    dataQuality: c.dataQuality ?? null,
  };
}

/**
 * Confidence for a DB-derived category (accommodation/food/local). City-level
 * data is trusted; country fallback is medium; global default is low, including
 * when it only fills one missing figure in a city's or country's row.
 */
export function lineConfidence(coverage: DataCoverage, isWorldAverage: boolean): Confidence {
  if (isWorldAverage) return 'low';
  switch (coverage) {
    case 'city':
      return 'high';
    case 'country-fallback':
      return 'medium';
    case 'global-fallback':
      return 'low';
  }
}
