# Grand Tour: decisions and evidence

## What "best" means

Each city gets a match from 0 to 1: the average of the things the traveller ticked, squared so that standouts win.

| Choice | Measured by |
|---|---|
| Big cities, smaller cities | population |
| By the sea | distance to the coast |
| The south, the north | latitude |
| Cheap days | the engine's cost per person per day |
| New countries | each country on the route, counted once |

A trip scores the sum of `match × (1 − e^(−nights/τ))`, plus 0.2 for each new country if ticked, minus 0.03 for each hour of travel. τ is 1.6, 2.6 or 4.5 for a quick, steady or slow pace, with at least 1, 2 or 3 nights a stop. A fixed stay or a hand-made order may shorten the others below that. Stops are at least 90 km apart. The total must fit the budget and the days.

These weights are judgement, not data. They live in `web/src/lib/tour/objective.ts`.

## How it searches

It builds trips night by night, keeping the few best partial trips for each city and number of nights used. It drops any that cannot finish within budget or cannot beat a trip already found. Single changes (swap, add, drop, move, shift a night) then improve the winner. Before that, a shortlist cuts the 392 cities to about 200.

The search is fast, not a proof. Results from `npm run bench:tour`:

| Compared with | Cases | Best found | Mean loss | Worst loss |
|---|---|---|---|---|
| Brute force, small cases (seeds 1, 2) | 424 | 409 (96%) | 0.1% | 11% |
| A much wider search, all cities (seeds 1 to 3) | 84 | 71 (85%) | 0.6% | 23% |

In 81 more small cases both agree that nothing fits. The wider search is not exact either, so the second row is a lower bound on the loss. The number of full-size cases depends on the machine's speed. The 23% loss was a trip where only "New countries" was ticked: it found another cluster of small countries.

One search takes about 60 ms. A page load needs up to three plus the bends. In headless Chromium the default three trips took 0.3 to 0.4 s in the worker. The slowest setting found, 31 days at a quick pace with flights allowed, took 1.5 to 1.9 s, which misses the one-second target.

## Decisions

- **Ground travel is an assumption.** Train: $9 + $0.13 a km at 130 km/h. Coach: $5 + $0.06 a km at 70 km/h. Each adds 20% for detours and 45 minutes, and no journey runs over 9 hours. The range shown is −30% to +50%. We found no open fare data to check these against.
- **No trains across four countries' borders.** Albania, North Macedonia, Kosovo and Greece have no regular international passenger trains (checked December 2026), so journeys there go by coach. Elsewhere the model is generous: Zagreb to Split comes out near 3 hours, against more than 6 in reality.
- **Distances follow land.** They come from the shortest path over a 6 km land grid, with the Channel Tunnel, the Danish and Swedish bridges and the Messina train ferry added by hand. Other ferries are missing, so islands are reached by air.
- **Flights use the engine's fare,** half the return each way.
- **Bending keeps the trip recognisable.** Cities already on the route get a head start of 0.35 in match. Without it, skipping one city replaced the whole trip.
- **A hand-made order wins.** All its cities stay if the budget allows, and a leg with no ground route is flown.
- **Links hold the choices, not the result.** A link gives the same trip until the data or the model changes.
- **Left out:** Russia, Belarus, Ukraine and Transnistria, because of the war and official warnings. Two bad rows in the source data (Aves and Vila Nova de Gaia) are dropped and one population (Tilburg) corrected in `build-tour.ts`.
- **Czechia has no cost data,** so Prague is never suggested. It can be added at a world-average price, and the page says so.
- **The engine is unchanged.**

## Rounds of review

1. The rough version overflowed on phones, drew stiff straight routes and had no character. Fixed with a new layout, overland paths and its own typeface.
2. The map and the money could not be seen together, the sentence explaining a change appeared off screen, and the animation told no story. Fixed with one panel for map and days, a message that follows you, and a day and spend counter that moves with the route.
3. Long trips broke the layout and printed on two pages, city names collided, and the counter covered the starting city. All fixed.
