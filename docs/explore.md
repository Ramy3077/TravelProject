# Where can I afford? Decisions and data sources

## What the map could not answer

We asked the old page three real questions (from London, December 2026).

| Question | What it said | Now |
|---|---|---|
| £400, one student, February | Vatican City at £161, then ten towns in Algeria and Tunisia, from thinly reported prices tagged "High" confidence | One city per country, well-reported prices only: Istanbul, Casablanca, Damascus, Algiers, Tripoli, Lviv, Tunis, in that order. Three of those are in or near war zones, which cost data cannot see |
| Two people, ten warm days in May | Cairo, Karachi, Istanbul, Tehran, Khartoum: biggest first, nothing about weather | Needs climate data, see below. Ready, but hidden until it is in the repo |
| Somewhere cheap I would never have thought of | No way to ask | "Overlooked": Setif, Monastir, Tetouan, Tuzla, Jena, Vlorë, Bitola, Liepāja |

These are cost answers only. The lists can include places that are unsafe to visit; the page says so beside the list and links to official advice.

## Data sources

| Layer | Source | Licence | Date | What to know |
|---|---|---|---|---|
| Trip and day costs | The existing engine and dataset | As before | 2019 prices, adjusted to 2024 | Estimates. "A day there" is the engine's bed, food and getting around for one person |
| Few price reports | `dataQuality` in the same cost dataset | As before | 2019 | We read 0 as "the source wants more contributors". 3,621 of 4,527 cities with their own prices are 0. That reading is from memory of the dataset's description, not checked again here |
| Daylight | Calculated from latitude and date (Spencer's series, sunrise at −0.833°) | None needed | | Within five minutes of almanac figures in the tests |
| World Heritage nearby | Wikidata, `web/scripts/heritage-sites.json` | CC0 1.0 | 2026-12-31 | Cultural sites within 50 km, straight line. The snapshot covers Europe and its edges: 2,093 cities. The other 6,178 say "not known", never 0 |
| Season | The engine's rule by hemisphere and month | | | It moves the price. It is not a measure of crowds, and the city view says so |
| Weather | **Not in the repo yet** | To confirm | | See below |

Left out: crowding (we found no open source we could reach), visitor ratings, and anything whose licence was unclear.

## Adding the weather

The build environment could not reach any climate source, so a script does it elsewhere:

```bash
python3 scripts/fetch_open_data.py
```

It downloads CRU TS (monthly climate on a half-degree grid) and keeps only 1991 to 2020 averages: daily highs and wet days, in `data/raw/`. Then:

1. Read `licenceTextFound` in `data/raw/sources.json`. If the licence is open, write its name in `licence`. While that says "TO CONFIRM", the build leaves the data out.
2. In `web/`, run `npm run build:facts`, then the tests.
3. Commit `data/raw/`, `facts.json` and `factsVersion.json`.

Warmth and wet days then appear by themselves: as map colours, charts, rankings, in the city view and comparison, and as the question "Ten warm, dry days in May for two". The addresses in the script are from memory and untested. The script was rehearsed against a fake server with invented grids. `web/test/fixture-data/climate-MADE-UP.json` holds invented numbers for tests only.

## How it works

- `lib/explore/metrics.ts` lists every measure once. Map colours, charts, ranking and comparison all read that list.
- A chart shows the cities that pass every filter but its own, so a brush never empties the chart it is drawn on. An unknown value never passes a brush.
- "Overlooked" is the trip's cost over the median of the 300 cities at the most similar distance. It leaves out cities of a million or more, each country's biggest, and any without well-reported prices.
- `tourLink.ts` carries budget, dates, people, style and the chosen cities into Grand Tour as must-sees. The pace is quick when there are under two nights a city, and flights are allowed when a city is over 700 km from the rest. Cities Grand Tour cannot plan are named, not dropped in silence.
- `facts.json` is baked by `npm run build:facts`. Rerun it after `build:data`, `build:tour` or `fetch:heritage`.

## Pictures

Before: `explore/before-*.webp`. After: `explore/after-*.webp`.
