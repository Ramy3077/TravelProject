# Can I Afford This Trip?

[![CI](https://github.com/Ramy3077/TravelProject/actions/workflows/ci.yml/badge.svg)](https://github.com/Ramy3077/TravelProject/actions/workflows/ci.yml)

Enter a trip and a budget. Get a yes or no, how many days the budget covers, and the changes that would bring the cost down.

**Live demo: https://web-production-a9b34.up.railway.app**

**These are estimates, not live prices.** They come from a 2019 cost-of-living dataset adjusted for inflation to 2024, plus modelled fares. Nothing is fetched from a booking site.

## Where can I afford?

The same question turned around, at [`/explore`](https://web-production-a9b34.up.railway.app/explore). Enter where you start, your dates, travellers, style and budget, and see all 8,271 cities coloured by verdict on a world map, with a ranked list beside it. Drag the budget and the whole map updates. Click a city to open its full trip verdict with everything filled in.

![World map of cities coloured by how well a £1,500 budget covers them, with a ranked list](docs/explore.png)

- **Same answers as the single-trip check.** The page runs the same engine functions over the same data. A test compares every city's map verdict and totals with the function behind `POST /api/trips/afford`.
- **Honest about weak data.** A filled dot uses the city's own cost data, a ring uses the country average, and a hollow diamond means at least one figure is a world average. You can hide the last two.
- **Shareable.** Trip, budget, filters, ranking, selected city and map position are all in the URL. Single-trip verdicts now have shareable URLs too.
- **Keyboard and touch.** Arrow keys move between cities, Enter opens the trip, `+` `-` `0` zoom and reset, Shift with arrows pans. Drag, pinch and tap work on a phone. The list holds the same cities as the map.
- **Ideas you could act on.** Lists and suggestions leave out countries with a UK travel warning and cities with no airport near. The map keeps them, labelled and dated. It does not know visas or which routes are flown.

## Grand Tour

At `/tour`: give it a budget, a number of days, a starting city and what you care about, and it plans a multi-city trip through Europe. It chooses the cities, their order and the nights in each together, then draws the route across a relief map, city by city, above what each day costs. Save it as a picture or print it as a one-page itinerary.

![A route from Barcelona to Naples drawn on a relief map of Europe](docs/grand-tour.png)

- **Three different trips.** The best match, a slower trip through other cities, and one that spends at most two thirds of the budget. Later trips avoid the area around the earlier ones.
- **Bend it.** Keep or skip a city, drag to reorder, change nights or slide the budget. The rest re-plans and one sentence says what you gave up and why.
- **No invented ratings.** The data does not say how interesting a city is, so you choose from what it does hold: size, distance to the sea, latitude, cost and new countries.
- **Ground travel is modelled, not looked up.** Times come from distance and an average speed for each part of Europe, fitted to published journey times. On 21 routes kept aside, they were off by about an hour on average (25%). Fares come from a stated price per km. No timetable, operator or live fare is checked, and a direct service may not exist.
- **Shareable and printable.** The trip and every change are in the URL. Print fits on one page, tested up to the longest trip (31 days, 28 cities).

How good is the search? `npm run bench:tour` compares it with exact answers. Method, results and decisions are in [docs/grand-tour.md](docs/grand-tour.md).

## Check one trip

![The app estimating a week in Paris from London for two people on a $2,500 budget](docs/screenshot.png)

## How the estimate works

The cost model is a pure TypeScript engine inside the app, so every request gets an answer without calling an outside API.

- **Fallback chain.** Accommodation, food and local transport come from cost-of-living data for the destination city. If the city has no data, the country median is used, then a global default. Each step down lowers the confidence tag on that line. A gap inside a city's or country's row is filled with a world average, and that line is tagged low. A bed is worked out from local rent, so it is never tagged above Medium ([how far out it can be](docs/explore.md#beds)).
- **Levers.** The engine reruns itself with one change at a time: a cheaper tier, fewer nights, a cheaper month, a cheaper substitute city, or one fewer traveller. Substitutes must be in the same country, or a neighbour in the same region within 600 km, and of similar city size, so Lisbon never gets Morocco. Changes that save money are ranked by saving, and clicking one applies it.
- **Tiers.** Budget, Balanced and Comfort change every category: airfare class, type of stay, food spend and local transport. They are defined in one file, [`tiers.ts`](web/src/lib/engine/tiers.ts).
- **Seasonality.** The trip month sets a peak (x1.2), shoulder (x1.0) or off-season (x0.85) multiplier, flipped for the southern hemisphere.
- **Transport.** Return airfare comes from a distance-banded curve, so short hops cost more per km than long-haul. It is a model, not a live fare, so its confidence is capped at medium.
- **Verdict.** Every total is a range. A trip fits only when the top of the range is within the budget. If only the typical cost is, it might fit; if only the bottom is, it is unlikely; otherwise it is over.
- **Currency.** The engine works in USD. The page converts at the edges (budget in, figures out) to GBP, USD or EUR using fixed reference rates stored in the dataset meta, with their date shown in the footer.

## Architecture (v2)

```mermaid
flowchart LR
  UI[React UI] -->|POST /api/trips/afford| R[Next.js route handlers]
  R --> RL[Per-IP rate limit]
  RL --> V[zod validation]
  V --> E[Pure TypeScript engine]
  E --> D[(Baked JSON dataset<br/>8,271 cities)]
  E -->|verdict, levers, breakdown| UI
  D -->|packed once at build, 210 KB| W[Web worker<br/>same engine, every city]
  W -->|totals per city| M[Map and list at /explore]
```

One Next.js 16 app, deployed on Railway from `web/Dockerfile` (standalone output): React 19, TypeScript, Tailwind v4, zod. The engine in [`web/src/lib/engine`](web/src/lib/engine) has no framework imports and no I/O, so it is unit-tested directly with vitest. The dataset is built from CSVs by [`web/scripts/build-dataset.ts`](web/scripts/build-dataset.ts) and committed as JSON, so there is no database.

API: `POST /api/trips/afford`, `POST /api/trips/estimate`, `GET /api/locations/cities?q=`, `GET /api/health`, and `GET /api/explore/dataset` (the map's data, a static gzip file).

## The v1 backend

`api/` and `worker/` hold the first version (Spring Boot, a Python ETL worker, Postgres, live Amadeus fares). It is kept for reference, not deployed, and CI still builds the Java module. v2 replaced it with the single app above.

## Design decisions and trade-offs

- **TypeScript rewrite instead of keeping Spring Boot.** The alternative was to keep v1 (Spring Boot, a Python worker, Postgres, Amadeus fares) and fix it. The real logic is a distance calculation, table lookups and some multiplication, so a JVM service added cold starts for little gain, and Amadeus is shutting down its self-service API. Cost: no live fares, and the v1 code still sits in the repo.
- **Baked JSON instead of Postgres.** v1 read city and cost data from Supabase, whose free tier pauses on inactivity, which broke the app when nobody used it. The data is static reference data (1.4 MB of JSON), so it is built from CSVs and committed. SQLite was the other option; JSON avoided a native module across dev, CI and Docker, behind the same `DataContext` interface. Cost: every instance holds the whole dataset in memory, and new data needs a rebuild and redeploy.
- **In-memory, per-instance rate limit.** A sliding window per client IP, held in an LRU, instead of a shared store such as Redis. The app runs as one instance, so this stops bursts from one client with no extra service. Cost: counts are per instance and reset on restart, so scaling out would loosen the limit.
- **2019 data adjusted by CPI instead of fresh paid data.** Current city-level cost data is paid (Numbeo API). The 2019 Kaggle figures are scaled per country by World Bank CPI (2019 to 2024) at build time. Cost: general CPI is not the same as hotel or restaurant inflation, and countries without a CPI factor keep their 2019 numbers.
- **Fixed FX rates instead of a live feed.** GBP and EUR use ECB reference rates stored in the dataset meta, with their date in the footer. This keeps every request free of outside calls. Cost: conversions drift from the market until the rates are updated by hand.
- **Modelled airfare instead of a fare API.** A distance-banded curve, with confidence capped at medium. Skyscanner is partner-only and Kiwi needs an existing audience, so a model was the free option. Cost: real fares on a given route and date can sit well outside the range.

- **The map runs the engine in the browser.** Only the verdict depends on the budget, so a worker prices every city when the trip changes and the slider just compares cached totals. Pricing all cities takes about 25 ms in the worker; judging them against a new budget takes about 0.2 ms; drawing them takes about 3 ms, or 15 ms with the CPU slowed 4x (headless Chromium, no GPU). Cost: a 210 KB download on first visit.
- **A drawn map instead of map tiles.** The coastline is Natural Earth data baked into the repo by [`build-worldmap.ts`](web/scripts/build-worldmap.ts), so there is no tile server or key. Cost: no streets or terrain when you zoom in.

## Known limitations

- Costs are estimates from 2019 data, not prices. Cities without their own cost data fall back to the country median or a global default.
- 1,774 cities have a cost row with gaps, which the engine fills with world averages. Those lines are tagged low confidence and named in both views, but the amounts are still guesses.
- Outside Grand Tour, every trip is priced as a flight, even between neighbouring cities.
- Grand Tour covers 392 European cities. Its ground fares are our assumptions, its ground times are rough estimates, ferries are not modelled, and its search can miss the best trip.
- With the CPU slowed 4x and no GPU, dragging the budget runs at about 24 frames a second, not 60. The list waits for a pause in dragging so that it does not slow this further.
- Airfare ignores airline, route competition and how far ahead you book.
- The rate limit is per instance and resets on restart.
- FX rates are fixed and go stale until updated.
- The engine works in USD only; GBP and EUR are converted at the edges.
- Trips are capped at 30 nights and 8 travellers.

## Run locally

```bash
cd web && npm install && npm run dev
```

Then open http://localhost:3000. Checks: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`. `npm test` runs the engine unit tests and the integration tests in [`web/test/integration`](web/test/integration), which call the real route handlers over the real dataset (valid trips, 400s, 404s and 429s).

## Data sources

SimpleMaps World Cities (cities and coordinates), Natural Earth (map outline, public domain), Wikidata (World Heritage sites, CC0), OurAirports (airport codes), a Numbeo-derived cost-of-living dataset from Kaggle (~2019), and World Bank CPI (`FP.CPI.TOTL`). The engine's figures are USD estimates, not quotes.
