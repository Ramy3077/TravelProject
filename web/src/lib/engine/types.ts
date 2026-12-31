// Core domain types for the trip-cost engine.
//
// Everything here is plain data — no framework imports, no I/O. The engine is a
// set of pure functions over these types so it can be (a) unit-tested without a
// server or DB and (b) wrapped directly by a future LLM/agent tool layer.

/**
 * The single spend/comfort axis. Replaces the old CHEAP|BALANCED|FAST, which
 * conflated a price axis ("cheap") with a speed axis ("fast") and barely
 * differed in practice. One coherent dimension: how much you spend for comfort.
 */
export type Tier = 'budget' | 'balanced' | 'comfort';

/** How much we trust a number, surfaced to the user as a badge. */
export type Confidence = 'high' | 'medium' | 'low';

/** v1 is single-currency (USD), matching the source cost data. FX is a later enhancement. */
export type Currency = 'USD';

/** Where the destination's cost numbers came from — drives confidence + honesty in the UI. */
export type DataCoverage = 'city' | 'country-fallback' | 'global-fallback';

/** The breakdown lines that come from cost-of-living data (transport is modelled). */
export type LivingCostLine = 'accommodation' | 'food' | 'localTransport';

export interface CostRange {
  /** Low end of the plausible range. */
  min: number;
  /** High end of the plausible range. */
  max: number;
  /** Central point estimate — what the affordability check compares against. */
  point: number;
  confidence: Confidence;
}

export interface SeasonalityInfo {
  /** 1–12, the travel month at the destination. */
  month: number;
  /** Multiplier applied to season-sensitive categories (transport, accommodation). */
  multiplier: number;
  label: 'peak' | 'shoulder' | 'off';
}

export interface EstimateInput {
  originCityId: string;
  destinationCityId: string;
  /** ISO date, YYYY-MM-DD. */
  startDate: string;
  /** ISO date, YYYY-MM-DD. Must be after startDate. */
  endDate: string;
  travellers: number;
  tier: Tier;
  currency?: Currency;
}

export interface EstimateResult {
  currency: Currency;
  /** Nights = days between start and end. */
  nights: number;
  /** Days on the ground = nights + 1 (matches the original engine's convention). */
  days: number;
  breakdown: {
    transport: CostRange;
    accommodation: CostRange;
    food: CostRange;
    /** Local getting-around (metro, buses, the occasional taxi). Uses the cost
     * index field that the old engine computed but never read. */
    localTransport: CostRange;
    total: CostRange;
  };
  /** The "show your work" surface — also what an AI layer narrates from. */
  factors: {
    distanceKm: number;
    seasonality: SeasonalityInfo;
    tier: Tier;
    dataCoverage: DataCoverage;
    /** Lines priced from a world average because the source has no local figure at this tier. */
    worldAverageLines: LivingCostLine[];
    /** Set where our own check found rooms far dearer than this model says: how many times dearer. */
    bedCheck?: number;
  };
  metadata: {
    dataSource: string;
    dataVintage: string;
    generatedAt: string;
    modelVersion: string;
  };
}

// ---- Affordability ("Can I afford this?") ----

/**
 * How the range compares with the budget. 'fits': even its top does. 'might': the typical cost does, the top
 * does not. 'unlikely': only the low end does. 'over': not even that.
 */
export type Verdict = 'fits' | 'might' | 'unlikely' | 'over';

export type LeverKind =
  | 'shorten_trip'
  | 'lower_tier'
  | 'shift_dates'
  | 'cheaper_destination'
  | 'fewer_travellers';

/**
 * A concrete, actionable way to fit the budget. Structured (not prose) so the UI
 * can render it as a clickable chip AND a future agent can re-run the engine
 * with `params` to apply it.
 */
export interface Lever {
  kind: LeverKind;
  label: string;
  /** Between the typical costs. Used for ranking: the range is what to show. */
  estimatedSaving: number;
  resultingTotal: CostRange;
  resultingVerdict: Verdict;
  params?: Record<string, unknown>;
}

export interface AffordResult {
  verdict: Verdict;
  budget: number;
  currency: Currency;
  /** The full transparent breakdown behind the verdict (the "show your work"). */
  estimate: EstimateResult;
  /** Budget minus the top of the range: what is left if everything costs the most. Negative when that is over. */
  headroom: number;
  /** Most days the budget covers here at the top of the range, and at typical costs. */
  maxAffordableDays?: number;
  typicalAffordableDays?: number;
  /** Ranked best-saving-first. */
  levers: Lever[];
}

// ---- Data access (implemented by the repository; injected into the engine) ----

export interface CityRecord {
  id: string;
  name: string;
  country: string;
  /** ISO-3166 alpha-2, uppercase. */
  iso2: string;
  lat: number;
  lon: number;
  population: number;
  iata?: string;
}

export interface CostRecord {
  /** Daily food cost per person (USD). */
  foodDaily: number | null;
  /** Daily local-transit cost per person (USD). */
  transitDaily: number | null;
  /** Monthly rent / 30 for a one-bedroom flat outside the centre (USD). Not a nightly price: see accommodation.ts. */
  accLow: number | null;
  /** Monthly rent / 30 for a one-bedroom flat in the centre (USD). Not a nightly price: see accommodation.ts. */
  accMid: number | null;
  /** Source dataset's 0–5 quality flag, carried through for transparency. */
  dataQuality: number | null;
}

export interface DataContext {
  getCity(id: string): CityRecord | undefined;
  getCost(cityId: string): CostRecord | undefined;
  /** Country-level median cost (by ISO-2), used when a city has no row of its own. */
  getCountryMedian(iso2: string): CostRecord | undefined;
  searchCities(query: string, limit?: number): CityRecord[];
  /** All cities that have city-level cost data — used to find cheaper nearby
   *  destinations for the affordability levers. */
  costCities(): CityRecord[];
  /** False when the UK government warns against travel to any part of the city's country, or we hold no recent advice for it. */
  adviceClear?(city: Pick<CityRecord, 'iso2' | 'country' | 'lat'>): boolean;
  /** Whether an airport with scheduled flights is near enough to suggest flying there. */
  airportNear?(cityId: string): boolean;
  /** How many times dearer real rooms were than this model says, where our own check found them far dearer. */
  bedCheck?(cityId: string): number | undefined;
  meta(): DatasetMeta;
}

export interface DatasetMeta {
  source: string;
  /** Base year of the cost-of-living source data. */
  vintage: string;
  /** Year the costs were inflation-adjusted to (World Bank CPI), if adjusted. */
  adjustedYear?: string;
  inflationAdjusted?: boolean;
  builtAt: string;
  cityCount: number;
  costCityCount: number;
  countryCount: number;
  /** How many countries received a CPI factor ≠ 1 during the build. */
  adjustedCountryCount?: number;
  populationThreshold: number;
  fuzzyThreshold: number;
  /** Fixed display rates: units of each currency per 1 USD. The engine itself stays in USD. */
  fx?: { base: 'USD'; asOf: string; note: string; rates: Record<string, number> };
}
