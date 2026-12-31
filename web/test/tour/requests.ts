import { repository } from '@/lib/data/repository';
import type { Care, Pace, TourSettings } from '@/lib/tour/types';
import { ALL_CARES } from '@/lib/tour/objective';
import { mulberry32 } from './random';
import type { Tier } from '@/lib/engine/types';

const at = (place: string) => {
  const [name, iso2] = place.split('|');
  return repository.searchCities(name, 20).find((c) => c.name === name && c.iso2 === iso2)!.id;
};
/**
 * The budgets below were set when beds cost 2.5 × rent. The new bed model made these same trips cost 19% more in the
 * middle case (14% to 40%), so every budget is raised by that. Unraised, 26 of the 36 pass the five checks instead of 30 or more.
 */
const BED_RISE = 1.19;

type Row = [origin: string, start: string, days: number, people: number, tier: Tier, usd: number, cares: string, pace: Pace, fly?: boolean];

/** 36 requests chosen before any weight was changed: origins, seasons, lengths, budgets, tastes and paces. The first is the page's default. */
const ROWS: Row[] = [
  ['London|GB', '2027-03-01', 14, 2, 'balanced', 4000, 'big sea borders', 'steady'],
  ['London|GB', '2027-05-10', 14, 2, 'balanced', 4000, 'big', 'steady'],
  ['London|GB', '2027-05-10', 10, 2, 'balanced', 3000, 'sea south', 'steady'],
  ['London|GB', '2027-07-05', 7, 2, 'comfort', 4000, 'big borders', 'quick'],
  ['London|GB', '2027-06-01', 21, 1, 'budget', 2200, 'borders value', 'quick'],
  ['London|GB', '2027-09-10', 10, 4, 'balanced', 6000, 'small south', 'slow'],
  ['Manchester|GB', '2027-04-10', 8, 2, 'balanced', 2600, 'north big', 'steady'],
  ['Edinburgh|GB', '2027-08-01', 14, 2, 'balanced', 4500, 'north sea', 'steady'],
  ['Dublin|IE', '2027-05-20', 12, 2, 'balanced', 3800, 'big south', 'steady'],
  ['Dublin|IE', '2027-10-02', 5, 2, 'balanced', 1700, 'big', 'quick'],
  ['Paris|FR', '2027-06-12', 14, 2, 'balanced', 3600, 'sea south borders', 'steady'],
  ['Paris|FR', '2027-04-02', 7, 1, 'budget', 800, 'big borders', 'steady'],
  ['Berlin|DE', '2027-07-15', 14, 2, 'budget', 2400, 'sea', 'steady'],
  ['Berlin|DE', '2027-05-01', 10, 2, 'balanced', 2600, 'value big', 'steady'],
  ['Munich|DE', '2027-09-01', 9, 2, 'comfort', 5000, 'south big', 'steady'],
  ['Amsterdam|NL', '2027-05-05', 12, 2, 'balanced', 3400, 'small', 'steady'],
  ['Madrid|ES', '2027-06-20', 15, 2, 'balanced', 4200, 'north borders', 'steady'],
  ['Madrid|ES', '2027-03-10', 8, 3, 'budget', 2000, 'sea', 'steady'],
  ['Rome|IT', '2027-05-12', 14, 2, 'balanced', 4000, 'big borders', 'steady'],
  ['Milan|IT', '2027-08-08', 10, 2, 'balanced', 3000, 'sea value', 'slow'],
  ['Warsaw|PL', '2027-06-06', 12, 2, 'budget', 1800, 'value borders', 'steady'],
  ['Stockholm|SE', '2027-07-01', 14, 2, 'balanced', 4500, 'south sea', 'steady'],
  ['Copenhagen|DK', '2027-05-28', 9, 2, 'balanced', 3000, 'big value', 'quick'],
  ['Athens|GR', '2027-04-20', 14, 2, 'balanced', 3800, 'big borders', 'steady'],
  ['Vienna|AT', '2027-09-15', 8, 2, 'balanced', 2400, '', 'steady'],
  ['Zurich|CH', '2027-06-15', 16, 2, 'comfort', 9000, 'big sea', 'steady'],
  ['New York|US', '2027-05-10', 14, 2, 'balanced', 6000, 'big borders', 'steady'],
  ['New York|US', '2027-09-05', 21, 2, 'balanced', 8500, 'big sea south', 'slow'],
  ['Toronto|CA', '2027-07-10', 18, 4, 'budget', 9000, 'big', 'quick'],
  ['Sydney|AU', '2027-06-01', 28, 2, 'balanced', 12000, 'big borders', 'steady'],
  ['Mumbai|IN', '2027-05-15', 12, 2, 'balanced', 5000, 'big', 'steady'],
  ['London|GB', '2027-05-10', 14, 2, 'balanced', 5500, 'big sea', 'steady', true],
  ['Berlin|DE', '2027-06-10', 12, 1, 'balanced', 2500, 'south sea borders', 'steady', true],
  ['New York|US', '2027-04-15', 16, 2, 'comfort', 12000, 'big', 'steady', true],
  ['London|GB', '2027-06-20', 31, 2, 'budget', 5500, 'big borders', 'quick'],
  ['Lisbon|PT', '2027-05-03', 11, 2, 'balanced', 3200, 'small sea', 'steady'],
];
const requests = (rise: number): TourSettings[] => ROWS.map(([origin, start, days, travellers, tier, budget, cares, pace, fly = false]) => ({
  originId: at(origin), start, days, travellers, tier, budget: Math.round(budget * rise), cares: cares.split(' ').filter(Boolean) as Care[], pace, fly,
}));
export const REQUESTS = requests(BED_RISE);
/** The same trips on the budgets they were first given, so that a further drop in what the money buys shows. */
export const OLD_BUDGETS = requests(1);

/** Another 36, drawn at random and looked at only once the weights were settled. */
export const HELD_OUT: TourSettings[] = (() => {
  const rnd = mulberry32(2027);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
  const homes = ['London|GB', 'Paris|FR', 'Berlin|DE', 'Madrid|ES', 'Rome|IT', 'Dublin|IE', 'Vienna|AT', 'Warsaw|PL', 'Stockholm|SE', 'New York|US', 'Glasgow|GB', 'Lyon|FR', 'Istanbul|TR', 'Singapore|SG'].map(at);
  return Array.from({ length: 36 }, () => {
    const days = 5 + Math.floor(rnd() * 15);
    const travellers = 1 + Math.floor(rnd() * 4);
    const tier = pick(['budget', 'balanced', 'comfort'] as const);
    const perDay = { budget: 85, balanced: 130, comfort: 260 }[tier] * (0.8 + 0.6 * rnd());
    return {
      originId: pick(homes), start: pick(['2027-02-10', '2027-05-10', '2027-07-10', '2027-10-04']), days, travellers, tier,
      budget: Math.round((perDay * days * travellers + 300 * travellers) * BED_RISE),
      cares: ALL_CARES.filter(() => rnd() < 0.35), pace: pick(['quick', 'steady', 'slow'] as const), fly: rnd() < 0.2,
    };
  });
})();
