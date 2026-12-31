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

The match is then weighed by how well known the place is, on a scale we call renown: half is Natural Earth's map rank for the city (how early an atlas names it), half is the number of cultural UNESCO World Heritage sites in the city's own country that are within 12 km, or that name the city and are within 60 km (the point given for Prague's is 14 km out). An unknown city keeps 5% of its match. Renown is not a rating: it says a place is famous, not that a visit is good. The best city then counts as 1.

A trip scores the sum of `match × (1 − e^(−nights/τ))`, plus up to 0.2 for each new country if ticked, and loses:

- 0.02 for each hour of travel and 0.05 for each move
- 0.1 for each hour of a journey past 4 hours, and 0.25 more once it passes 6.5, because the day is gone
- 0.0005 for each kilometre of backtracking
- 0.5 for each night in one city past 4, 5 or 8 (quick, steady, slow)

A flight under 400 km is never offered where a ground route exists. τ is 1.6, 2.6 or 4.5 for a quick, steady or slow pace, with at least 1, 2 or 3 nights a stop. A fixed stay or a hand-made order may shorten the others below that. Stops are at least 90 km apart. The total must fit the budget and the days.

These weights are judgement, not data. They live in `web/src/lib/tour/objective.ts`.

## Trips people would take

The first planner's default trip was Barcelona, Marseille, Genoa, Antwerp, Kiel, Copenhagen: a fine score and a strange holiday. We wrote down what makes a route feel natural and turned it into five checks (`web/src/lib/tour/natural.ts`):

| Check | Passes when |
|---|---|
| No wasteful hops | no journey over 6.5 hours, at most 2 hours in transit per night (3 if quick), no flight under 400 km |
| Little backtracking | the way round is at most 1.1 times the shortest loop through the same cities |
| A region or a line | all stops within 900 km, or the route at most 1.6 times its end-to-end distance |
| Known places | at least 60% of nights in well-known cities and at most one obscure stop (50% and two if "Smaller cities" is ticked) |
| Moves on | no stay over 4, 5 or 8 nights (quick, steady, slow) |

`npm run audit:tour` runs them over 36 varied requests; `-- held-out` runs 36 more that were not looked at until the weights were final.

| Best match passes all five | Before | After |
|---|---|---|
| The 36 used while adjusting | 3 | 32 |
| The held-out requests (35 have a trip in budget) | 2 | 29 |

Counting all three offers, 16 of 108 became 87, and on the held-out set 9 of 104 became 88. No trip in either set went over its budget or days. The default is now Barcelona, Nice, Rome, Naples.

Read those numbers with care:

- The planner is now rewarded for much of what the checks measure, so a high score is partly by design. The held-out set is the fairer figure.
- The fifth check was added late, after "Athens for 13 nights" passed the first four. The old planner was marked again with it.
- The four misses are close: 1.13 against 1.1 for backtracking, for instance.
- The second and third offers must avoid the first one's cities, so they are weaker. The default's second is Helsinki and Turku.

## How it searches

It builds trips night by night, keeping the few best partial trips for each city and number of nights used. It drops any that cannot finish within budget or cannot beat a trip already found. Single changes (swap, add, drop, move, shift a night) then improve the winner. Before that, a shortlist cuts the 392 cities to about 200.

The search is fast, not a proof. Results from `npm run bench:tour`:

| Compared with | Cases | Best found | Mean loss | Worst loss |
|---|---|---|---|---|
| Brute force, small cases (seeds 1, 2) | 383 | 380 (99%) | 0.1% | 19% |
| A much wider search, all cities (seeds 1 to 3) | 76 | 69 (91%) | 1.4% | 70% |

The worst small case used to lose 108%: on a tight budget the labels kept per city were the dear ones, and the affordable trip was dropped. When the best trip scores below zero the search now runs again, wider. The 70% is a trip of more than 14 nights with flights, where only two labels are kept to save time; eight roughly halved the average loss there but more than doubled the search time. In 67 more small cases both agree that nothing fits. The wider search is not exact either, so the second row is a lower bound on the loss. The number of full-size cases depends on the machine's speed.

One full-size search typically takes about 60 ms, and took 1.4 s at worst with three benchmarks running at once. A page load needs up to three plus the bends. The default three trips take about 0.4 s in Node, and the longest trips with flights about 2.5 s.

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

## The look

Ranked by how much each kept the pages from feeling finished, from screenshots at 390 and 1440 pixels:

1. The map was flat and pale, with 392 equal dots and white boxes over the names.
2. Three pages, three styles: black and grey, plain blue, and teal.
3. The day strip was a bar chart in loud colours, unrelated to the map.
4. A new plan replaced everything at once.
5. Panels, borders and shadows around every group of controls.
6. Paper was the screen squeezed onto A4, and there was nothing to send but a link.

What replaced them:

- **Relief maps of our own.** `npm run build:relief` paints Europe and the world from open height data: light from the north-west, sea depth, rivers, and excluded countries in quiet grey. They are committed WebP files, smaller ones for phones. `lib/tour/draw.ts` draws the route on top, for the screen, the printed sheet and the shared picture alike.
- **A camera.** On first load the journey is drawn city by city and the view follows (`lib/tour/stage.ts`). A tap on the map skips it. A re-plan keeps the shared start, fades the old end and draws the new one.
- **The stage profile.** Each day is a step as high as its cost (`lib/tour/profile.ts`). The flat part is the day's figure; only the slopes between days are decoration. It reshapes when the plan changes, and rows in the list slide to their new places.
- **One language.** Inks, type (Source Serif 4 for titles, places and money; Geist for controls), slider and header live in `globals.css` and are shared by all three pages.
- **Something to send.** "Picture" makes a PNG in the browser. "Print" gives a sheet of its own. Both carry the range and the warning that these are estimates.

With reduced motion the finished route appears at once and nothing slides.
