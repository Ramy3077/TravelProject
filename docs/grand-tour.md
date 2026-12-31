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
| Brute force, small cases (seeds 1, 2) | 585 | 573 (98%) | 0.1% | 25% |
| A much wider search, all cities (seeds 1 to 3) | 118 | 95 (81%) | 1.0% | 31% |

In 98 more small cases both agree that nothing fits. The wider search is not exact either, so the second row is a lower bound on the loss. The number of full-size cases depends on the machine's speed. The 31% loss was a trip where "Big cities" and "The north" were ticked: it went to Finland instead of staying around Germany and Poland.

One full-size search typically takes about 30 ms, and took 0.5 s at worst. A page load needs up to three plus the bends. In headless Chromium the default three trips took about 0.25 s in the worker. 31 days at a quick pace with flights allowed took about 1.2 s, which misses the one-second target.

## How close the ground times are

The first model used 130 km/h for every train and 70 km/h for every coach, which made trains away from fast lines far too quick. We now use one average speed per area, over the modelled distance:

| km/h | Western Europe | South-east | Elsewhere |
|---|---|---|---|
| Train | 125 | 50 | 85 |
| Coach | 75 | 50 | 75 |

West is Austria, Belgium, France, Germany, Great Britain, Italy, Luxembourg, the Netherlands, Spain and Switzerland. South-east is Albania, Bosnia, Bulgaria, Croatia, Greece, Kosovo, Moldova, Montenegro, North Macedonia, Romania, Serbia and Slovenia. A journey between two areas takes half its distance at each speed.

We collected 42 published times (32 train, 10 coach) and drew the split, 21 to fit and 21 held out, before collecting any. The speeds are the least-squares fit to the first set, to the nearest 5 km/h. Time on board, without the 45 minutes (`npm run bench:ground`):

| Held-out routes | Mean error before | Mean error after | Average lean before | Average lean after |
|---|---|---|---|---|
| Train (16) | 116 min, 39% | 67 min, 28% | 22% too fast | 16% too slow |
| Coach (5) | 96 min, 29% | 54 min, 15% | 5% too fast | 1% too fast |
| All (21) | 111 min, 36% | 64 min, 25% | 18% too fast | 12% too slow |

Zagreb to Split by train now comes out at 6.4 hours, against 6.5 published. What is still wrong:

- One speed cannot describe both a fast line and a mountain railway. Paris to Bordeaux is shown at 4.8 hours and takes 2.3; Zurich to Milan is shown at 2.2 and takes 3.6. Stockholm to Gothenburg and Helsinki to Oulu got worse, about 2 hours too slow.
- The times were read from search results that quote booking and travel sites; the pages themselves could not be opened from where this was done. The sites often disagree by an hour, and some averages include changes. We took the middle one.
- The areas follow geography, but they were chosen after both sets had been seen. Only the speeds are blind to the held-out set.

Routes, quoted times and links are in `web/scripts/journey-times.json`.

## Decisions

- **Ground fares are an assumption.** Train: $9 + $0.13 a km. Coach: $5 + $0.06 a km. Distances add 20% for detours. The range shown is −30% to +50%. We found no open fare data to check these against.
- **Ground times are estimates fitted to published ones.** See below. Each journey adds 45 minutes, and none runs over 9 hours.
- **No trains across four countries' borders.** Albania, North Macedonia, Kosovo and Greece have no regular international passenger trains (checked December 2026), so journeys there go by coach. Elsewhere the model is generous: it offers a train wherever there is a way over land, and it looks only at the two ends, not the countries between.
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
