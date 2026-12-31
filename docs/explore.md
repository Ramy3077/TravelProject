# Where can I afford? Decisions and data sources

## What the map could not answer

We asked the old page three real questions (from London, December 2026).

| Question | What it said | Now |
|---|---|---|
| £400, one student, February (4 nights, budget style) | Vatican City at £161, then ten towns in Algeria and Tunisia, from thinly reported prices tagged "High" confidence | 37 countries fit. None is both warm and dry, and the page says so. Warmest that fit: Cairo 21°C £380, Agadir 21°C £242, Baghdad, Tripoli, Sevilla 18°C £384, Sfax 18°C £221 |
| Two people, ten warm days in May (£1,500, balanced) | Cairo, Karachi, Istanbul, Tehran, Khartoum: biggest first, nothing about weather | 14 countries are warm, dry and within budget. Cheapest: Setif 23°C £616, Tetouan 22°C £644, Monastir 26°C £706, Canakkale 23°C £746. In the EU: Burgas 22°C £1,374, Cartagena 24°C £1,407 |
| Somewhere cheap I would never have thought of (£400, February) | No way to ask | "Overlooked": Setif £178, Monastir £207, Tetouan £191, Tuzla £231, Jena £299, Vlorë £230, Çanakkale £228, Bitola £236, Liepāja £250 |

Degrees are average daily highs for the month. Lists show one city per country, well-reported prices only.

These are answers on cost and weather only. The lists can include places that are unsafe to visit; the page says so beside the list and links to official advice.

## Data sources

| Layer | Source | Licence | Date | What to know |
|---|---|---|---|---|
| Trip and day costs | The existing engine and dataset | As before | 2019 prices, adjusted to 2024 | Estimates. "A day there" is the engine's bed, food and getting around for one person |
| Few price reports | `dataQuality` in the same cost dataset | As before | 2019 | We read 0 as "the source wants more contributors". 3,621 of 4,527 cities with their own prices are 0. That reading is from memory of the dataset's description, not checked again here |
| Daylight | Calculated from latitude and date (Spencer's series, sunrise at −0.833°) | None needed | | Within five minutes of almanac figures in the tests |
| World Heritage nearby | Wikidata, `web/scripts/heritage-sites.json` | CC0 1.0 | 2026-12-31 | Cultural sites within 50 km, straight line. The snapshot covers Europe and its edges: 2,093 cities. The other 6,178 say "not known", never 0 |
| Season | The engine's rule by hemisphere and month | | | It moves the price. It is not a measure of crowds, and the city view says so |
| Warmth and wet days | [CRU TS 4.08](https://doi.org/10.1038/s41597-020-0453-3), Climatic Research Unit, University of East Anglia. `data/raw/climate-normals.csv.gz` | Open Database License 1.0 (contents: Database Contents License 1.0) | 1991 to 2020, fetched 2026-12-31 | Monthly averages for half-degree squares, about 50 km. See "The weather" |

Left out: crowding (we found no open source we could reach), visitor ratings, and anything whose licence was unclear.

## The weather

**Licence.** CRU TS is under the ODbL, so any table made from it is shared under the same licence. It stays in files of its own, each with a notice beside it: `data/raw/` (`NOTICE.txt`) and `web/public/climate/` (`NOTICE.txt`). `npm run build:climate` writes the second from the first. The browser downloads it separately and joins it to the other data there. Do not merge it into `facts.json`. The page credits the Climatic Research Unit and links to the licence and to our table. This is our reading of the licence, not legal advice.

**Warm and dry** means an average daily high of 22 to 31°C and at most 8 wet days in the month. A wet day has at least 0.1 mm of rain or snow, so many are only a shower. The limits are our choice; each chart can be dragged to others.

**What a 50 km square hides.**

- Hills: 1,446 cities have neighbouring squares at least 5°C apart over the year. The list marks them "~23°C hilly", and the city view says the town may be much colder or warmer.
- Coasts: 1,937 cities have sea next to their square, and the city view says the shore is often cooler and windier. For 11 the grid has sea where the city is, so the figures come from the next square, and the city view says that too.
- Left out: two squares by the Dead Sea (31.25, 35.25 and 31.75, 35.75) have January near 25°C and July near 28°C, while their neighbours run from 14 to 34°C. We took that for a fault in the source and did not repair it. `doubtedSquares` in `web/scripts/facts.ts` holds the test. A milder fault could pass it.
- Eight cities have no figures: Amman and five others near the Dead Sea, plus Yokosuka and Kulhudhuffushi, which the grid shows as sea. They say so, and never pass "warm and dry".

The averages end in 2020. Recent years have often been warmer. We had no second source to compare the figures with.

To refresh: `python3 scripts/fetch_open_data.py`, then `npm run build:climate` in `web/`, then the tests. `web/test/fixture-data/climate-MADE-UP.json` holds invented numbers for tests only.

## How it works

- `lib/explore/metrics.ts` lists every measure once. Map colours, charts, ranking and comparison all read that list.
- A chart shows the cities that pass every filter but its own, so a brush never empties the chart it is drawn on. An unknown value never passes a brush.
- "Overlooked" is the trip's cost over the median of the 300 cities at the most similar distance. It leaves out cities of a million or more, each country's biggest, and any without well-reported prices.
- `tourLink.ts` carries budget, dates, people, style and the chosen cities into Grand Tour as must-sees. The pace is quick when there are under two nights a city, and flights are allowed when a city is over 700 km from the rest. Cities Grand Tour cannot plan are named, not dropped in silence.
- `facts.json` is baked by `npm run build:facts`. Rerun it after `build:data`, `build:tour` or `fetch:heritage`.

## Pictures

Before: `explore/before-*.webp`. After: `explore/after-*.webp`.
