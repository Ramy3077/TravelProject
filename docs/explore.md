# Where can I afford? Decisions and data sources

## What the map could not answer

We asked the old page three real questions (from London, December 2026).

| Question | What it said | Now |
|---|---|---|
| £400, one student, February (4 nights, budget style) | Vatican City at £161, then ten towns in Algeria and Tunisia, from thinly reported prices tagged "High" confidence | 15 countries, none both warm and dry. **Fits:** Tangier £215 to £378 (17°C), Tuzla £217 to £380, Bitola £221 to £375, Kragujevac £229 to £394. **Might fit:** 11 more, such as Tirana £266 to £477 |
| Two people, ten warm days in May (£1,500, balanced) | Cairo, Karachi, Istanbul, Tehran, Khartoum: biggest first, nothing about weather | Six cities, all in Morocco. **Fits:** Tetouan £611 to £1,061 (22°C), Oujda £666 to £1,142 (24°C). **Might fit:** Tangier £811 to £1,502, Kenitra, Rabat, Casablanca £951 to £1,769 |
| Somewhere cheap I would never have thought of (£400, February) | No way to ask | "Overlooked", 14 countries. **Fits:** Tetouan £187 to £320, Tuzla, Bitola, Kragujevac. **Might fit:** Liepāja £235 to £419, Jena £283 to £543 and eight more |

Degrees are average daily highs for the month. Well-reported prices only, one city per country for the first and third.

**Withdrawn.** Two earlier sets of answers. The first named Cairo, Baghdad, Tripoli, Sfax, Setif (£616), Monastir (£706), Canakkale, Vlorë and others: some had UK travel warnings, beds were at about half the real cost, and Vlorë has no airport near it. The second gave one figure a city and included Agadir (£1,009), where real beds cost about three times ours.

## When a trip fits

Every trip total is a range, and the verdict compares that range with the budget (`verdictFor` in `web/src/lib/engine/afford.ts`).

| Verdict | Means |
|---|---|
| Fits | Even the top of the range is within the budget |
| Might fit | The typical cost is, the top is not |
| Unlikely | Only the bottom is |
| Over budget | Not even the bottom |

Parts of a trip and costs a day are still shown as "about" in a few places, such as the city view's day figure, the charts and Grand Tour's day-by-day picture. The range is itself an estimate: it held 42 of the 52 bed prices we checked, so "fits" is not a promise.

## What the page will put forward

Every city stays on the map. The ranked list, the ready-made questions, "Surprise me", "Overlooked", "Warm and dry" and the "cheaper destination" idea on the single-trip page hold only places with no UK travel warning, an airport within 60 km, at least 150 km from home, and beds we have no reason to think far dearer.

- **Warnings** come from the UK government's own status for each country (`data/raw/travel-advice.json`). The status does not say which regions a partial warning covers, so Egypt and Libya look alike, and we do not guess. A box lets people add countries where the warning covers only some regions. A warning for a whole country never gets into an idea.
- **No row is not "safe".** Puerto Rico, Guam, Jersey, the Isle of Man, Greenland, the Faroe Islands, American Samoa, Vatican City and the UK itself have none, so they are left out too. The single-trip page and Grand Tour still offer UK cities.
- **Country names** that differ from GOV.UK's are matched by a written list (`adviceName` in `web/scripts/facts.ts`), never by likeness.
- **Typing a name** finds any city, with its warning beside it, from three letters. One or two are ignored, as "a" alone would list thousands of warned places. So does "List everywhere" under Filters.
- **Every label is dated**, and links to the country's official page. **After 30 days it no longer counts as safe:** all three pages stop suggesting anywhere until the reader chooses to go on with the old advice, and the "cheaper destination" idea disappears. So this table must be refreshed every month: `python3 scripts/fetch_travel_advice.py`, then `npm run build:facts` in `web/`.
- **Airports** (`data/raw/airports.json`) are medium and large ones marked as having scheduled flights in April 2023. 60 km in a straight line is our choice. 5,989 of 8,271 cities pass. It says nothing about routes, so the city view says a direct flight is unknown.
- **Next door:** nobody flies to Manhattan from New York. 150 km is our choice, and the fare model means nothing below it.
- **Beds far dearer than we say:** where the rooms we looked up cost more than the top of our range, the city is never suggested and never better than "might fit", and its page says why. Today: Agadir (3.2 times ours), Marrakech (2.6), Burgas (11.3), Sétif (2.5) and Oujda (1.8). `npm run build:facts` works the list out from `bed-prices.json`. We checked only 29 cities, so others like them are surely still listed.
- **"Check one trip" and Grand Tour** show the same warning, date and link. Under a warning the verdict reads "On money alone".
- **Grand Tour** follows the same rules, which today removes Chișinău and Burgas, and only flies to stops with an airport near. Its own limit for "too close to home" stays 50 km, as it travels overland.

## Beds

The source has no nightly prices, only 2019 monthly rent. Until 31 December 2026 a night cost 2.5 times a day's rent, about half the real price. It is now `8 × (rent a day)^0.8` US dollars, at least $30 a room before season (`web/src/lib/engine/accommodation.ts`). A power below 1 because cleaning, fees and empty nights cost much the same everywhere.

We looked up the first ten Booking.com results in 19 cities on 31 December 2026, and compared the middle price with "balanced" and the second cheapest with "budget". Only those summary figures are kept, in `web/scripts/bed-prices.json`, and the app reads only the list of cities that were far off.

| Cities | Used for | Half the estimates are within: middle | Cheap end |
|---|---|---|---|
| 11, ten nights in May, two people | fitting | 14% | 13% |
| 8 others, same dates | checking | 24% | 33% |
| 7, four nights in February, one person | checking | 15% | 23% |

Not a blind test: we picked the curve over a straight line after seeing the second set.

The reviewer's four:

| Stay | Before | Now | Range | Cheapest found |
|---|---|---|---|---|
| Sétif, 10 nights, 2 people, May | £87 | £237 | £154 to £379 | £560, of 3 listings |
| Monastir, 10 nights, 2 people, May | £118 | £274 | £178 to £439 | £264 |
| Sfax, 4 nights, 1 person, February | £31 | £81 | £52 to £129 | £113 |
| Seville, 4 nights, 1 person, February | £119 | £223 | £145 to £357 | £58, a hostel bed |

The first and last columns are the reviewer's. "Now" uses £0.79 to the dollar, so the page can differ by a few pounds.

Eight more stays were looked up later (`later` in the file), and are not in the accuracy figures: Oujda and Tangier in May, and Tangier, Tuzla, Bitola, Kragujevac, Sarajevo and Durrës in February. Only Oujda came out above our range, at a middle price of £469 for ten nights.

**How wrong it can still be.** The range (0.65 to 1.6 times) held 42 of the 52 prices we compared. The misses can be large: Sétif is still less than half the cheapest room found, Agadir a third of the typical price, and Burgas in May, a beach town, a tenth. Singapore came out 1.7 times too high. Hostel beds are not modelled. So a bed is never tagged above Medium.

## Data sources

| Layer | Source | Licence | Date | What to know |
|---|---|---|---|---|
| Trip and day costs | The existing engine and dataset | As before | 2019 prices, adjusted to 2024 | Estimates. "A day there" is the engine's bed, food and getting around for one person |
| Travel warnings | [GOV.UK foreign travel advice](https://www.gov.uk/foreign-travel-advice) | Open Government Licence v3.0 | Fetched 2026-12-31 | One status per country. See above |
| Airports | OurAirports, from the npm package `airports-json` 1.0.0 | Public domain | 2023-04-29 | Nearest one with scheduled flights. Not routes |
| Bed check | Booking.com search results, summary figures only | Not open: no listing is republished; four ratios are in `facts.json` | 2026-12-31 | Calibrates one formula, and names four cities it fails for |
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

Before: `explore/before-*.webp`. After: `explore/after-*.webp`, retaken on 31 December 2026 with ranges. Earlier versions in the history are withdrawn.
