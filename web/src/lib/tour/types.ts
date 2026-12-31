import type { Confidence, CostRange, DataCoverage, LivingCostLine, Tier } from '@/lib/engine/types';

/** What a traveller can say they care about. Each is measured from data in the repo. */
export type Care = 'big' | 'small' | 'sea' | 'south' | 'north' | 'value' | 'borders';
export type Pace = 'quick' | 'steady' | 'slow';
export type Mode = 'coach' | 'train' | 'flight';

export interface TourSettings {
  originId: string;
  /** ISO date of day 1. */
  start: string;
  /** Days including travel days. Nights are one fewer, as in the engine. */
  days: number;
  travellers: number;
  tier: Tier;
  /** USD, the engine's currency. */
  budget: number;
  cares: Care[];
  pace: Pace;
  /** Allow flights between stops as well as to and from home. */
  fly: boolean;
}

/** The traveller's own changes to a trip. */
export interface Bends {
  pins: string[];
  bans: string[];
  /** When set, only these cities, visited in this order. */
  order: string[] | null;
  /** Exact nights, by city id. */
  nights: Record<string, number>;
}
export const NO_BENDS: Bends = { pins: [], bans: [], order: null, nights: {} };

export interface TourCity {
  id: string;
  name: string;
  country: string;
  iso2: string;
  lat: number;
  lon: number;
  population: number;
  coastKm: number;
  coverage: DataCoverage;
  /** Whether an airport with scheduled flights is near enough to fly to. */
  airport: boolean;
  /** How many times dearer real beds were in our own check, where that was far off. */
  bedCheck?: number;
  /** Living costs with no local figure, filled with a world average. */
  guessed: LivingCostLine[];
  /** Typical spend per person per night at the chosen style: bed, food and getting around. USD. */
  perDay: number;
}

export interface Leg {
  fromId: string;
  toId: string;
  mode: Mode;
  /** Great-circle km for flights, estimated route km on the ground. */
  km: number;
  /** Door to door, modelled. */
  hours: number;
  /** Everyone's fares, USD. */
  cost: CostRange;
  /** Points along the overland way, map units, between the two cities. */
  via: [number, number][];
}

export interface Stop {
  city: TourCity;
  nights: number;
  /** Day numbers on the ground: `nights`, plus the departure day at the last stop. */
  days: number;
  /** Index of the arrival day, 0-based. */
  firstDay: number;
  accommodation: CostRange;
  food: CostRange;
  localTransport: CostRange;
  /** 0 to 1: how well it matches what the traveller cares about. */
  match: number;
}

export interface DayCost {
  day: number;
  date: string;
  stop: number;
  travel: number;
  bed: number;
  food: number;
  around: number;
  total: number;
  /** Legs taken on this day, as indexes into `legs`. */
  legs: number[];
}

export interface Plan {
  origin: { id: string; name: string; country: string; lat: number; lon: number; airport: boolean };
  stops: Stop[];
  /** Out, between stops, home: one more than `stops`. */
  legs: Leg[];
  days: DayCost[];
  total: CostRange;
  travelConfidence: Confidence;
  hours: number;
  countries: string[];
  /** The objective value the optimiser maximised. */
  score: number;
}

export type Outcome =
  | { ok: true; plan: Plan }
  | { ok: false; reason: 'budget'; needed: number }
  | { ok: false; reason: 'nights' | 'unreachable' };
