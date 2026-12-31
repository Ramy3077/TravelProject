import { BED_ERROR } from '@/lib/verdictStyle';
import { FLIGHT, GROUND } from '@/lib/tour/ground';
import { COUNTRY_BONUS, EASY_HOURS, HOUR_PENALTY, MIN_APART_KM, PACES } from '@/lib/tour/objective';
import { HEAD_START } from '@/lib/tour/plan';
import type { DatasetMeta } from '@/lib/engine/types';
import metaJson from '@/lib/data/generated/meta.json';
import type { Pace } from '@/lib/tour/types';

const meta = metaJson as unknown as DatasetMeta;

/** How the answer was reached and where it is weak, in plain words. */
export function Notes({ pace }: { pace: Pace }) {
  const { train, coach } = GROUND;
  return (
    <section className="t-notes" aria-labelledby="t-notes-h">
      <h2 id="t-notes-h">What this can and cannot tell you</h2>
      <div>
        <div>
          <h3>What “best” means</h3>
          <p>Each city gets a match from 0 to 1 on the things you ticked, averaged and then squared so standouts win. Well-known places keep more of it: half of that comes from how early Natural Earth’s map makers name the city, half from its cultural UNESCO World Heritage sites, as recorded in Wikidata. Neither is a rating of how good a visit is. A stay earns match × (1 − e<sup>−nights/{PACES[pace].tau}</sup>), so each extra night adds less. New countries add up to {COUNTRY_BONUS} each if you ticked them. Every hour of travel takes off {HOUR_PENALTY}, and journeys over {EASY_HOURS} hours, zigzags and stays past {PACES[pace].maxNights} nights cost extra. The planner looks for the highest total that fits your budget and days, with stops at least {MIN_APART_KM} km apart.</p>
          <p>When you bend a trip, its first cities get a head start of {HEAD_START} on that match, so one change does not replace the lot.</p>
          <p>It is a fast search, not a proof. On 600 small cases that we also solved exactly, it found the best trip in all but one, which lost 19% of the score. Against a much wider search of all the cities it lost about 0.2% on average, and 13% at worst. Long trips with flights can lose more.</p>
        </div>
        <div>
          <h3>Trains, coaches and flights</h3>
          <p>No timetable, operator or fare was looked up. A direct service may not exist. Ground distance is the shortest way over land, using the Channel Tunnel, the Danish and Swedish bridges and the Messina train ferry, plus {Math.round((GROUND.detour - 1) * 100)}%. Trains are assumed to cost ${train.base} + ${train.perKm.toFixed(2)} a km, coaches ${coach.base} + ${coach.perKm.toFixed(2)} a km. Those are our assumptions, not surveyed fares.</p>
          <p>Times are estimates too. Trains average {train.kmh.west} km/h in western Europe, {train.kmh.southEast} in the south-east and {train.kmh.other} elsewhere; coaches {coach.kmh.southEast} in the south-east and {coach.kmh.west} elsewhere. Each journey has 45 minutes to spare, and none runs over {GROUND.maxHours} hours. We fitted those speeds to 21 published journey times and checked them on 21 others: they were off by about an hour on average, or 25%. Trains on the fastest lines can take half as long as shown, and mountain routes much longer. No train is offered across the borders of Albania, North Macedonia, Kosovo or Greece, because no regular one runs. Other ferries are not modelled.</p>
          <p>Flights use this site’s fare model, half the return fare each way, plus {FLIGHT.overheadHours} hours for airports. We only fly to cities with an airport marked as having scheduled flights within 60 km, in a list from April 2023. Whether it has a direct flight is not known.</p>
        </div>
        <div>
          <h3>Prices and places</h3>
          <p>Beds, food and getting around come from the same engine as the rest of this site: {meta.vintage} living costs, adjusted to {meta.adjustedYear} prices. They are estimates, not quotes. The planner fits typical prices to your budget, so a trip “fits” only if the top of its range does too, and otherwise “might fit”. Beds are worked out from local rents and are the weakest figure: {BED_ERROR}</p>
          <p>Czechia has no cost data here, so Prague is never suggested. You can add it, but at a world-average price. Russia, Belarus, Ukraine and Transnistria are left out because of the war and official warnings. Countries with a UK government travel warning are never suggested, which today means Moldova, and neither is anywhere once that advice is over 30 days old. Nor is a city where our own check found beds far dearer than this model says, which today means Burgas. You can still add any of them. Visas are not covered, so check official travel advice before you book.</p>
          <p>City fame: Natural Earth, public domain, and World Heritage sites from Wikidata, CC0. Coasts and rivers: Natural Earth. Relief from the open Terrain Tiles set (Mapzen, AWS; ETOPO1 and GMTED2010).</p>
        </div>
      </div>
    </section>
  );
}
