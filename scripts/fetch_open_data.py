#!/usr/bin/env python3
"""Fetch monthly climate normals for the map on /explore, and boil them down to one small file.

    python3 scripts/fetch_open_data.py

Standard library only. It opens only the addresses listed in SOURCES and LICENCE_PAGES, one at a
time with a pause between them, and writes only to data/raw/. It keeps no big files: each download is
read as it arrives, averaged over 1991 to 2020, and thrown away. It stops at MAX_BYTES or MAX_SECONDS.

What it fetches
    CRU TS, a grid of monthly climate over land, half a degree (about 50 km) to a side, by the
    Climatic Research Unit, University of East Anglia.
      tmx  average daily maximum temperature
      wet  days with at least 0.1 mm of rain or snow
    Version 4.08, or 4.07 if that is gone. Three files of ten years for each: six downloads.

Licence
    Believed to be the Open Government Licence v3.0, which asks for credit. This was NOT checked when
    the script was written, because the site could not be reached from there. So the script saves what
    CRU's own page says about licensing to data/raw/sources.json. READ IT BEFORE USING THE DATA. If it
    is not an open licence, do not commit the output.
    Credit: Harris, Osborn, Jones and Lister (2020), Scientific Data 7:109, doi 10.1038/s41597-020-0453-3

What it writes
    data/raw/climate-normals.csv.gz   lat, lon, twelve monthly highs (C), twelve counts of wet days
    data/raw/sources.json             addresses, sizes, SHA-256 sums, date, licence text found

Written on 2026-12-31. The addresses are from memory and untested; a wrong one fails with its name.
"""
import datetime
import gzip
import hashlib
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.request
import zlib
from array import array

BASE = "https://crudata.uea.ac.uk/cru/data/hrg"
DECADES = ("1991.2000", "2001.2010", "2011.2020")
VERSIONS = {"4.08": "cruts.2406270035.v4.08", "4.07": "cruts.2304141047.v4.07"}
# How many units of the file make one degree or one day, and the range a monthly mean can lie in.
VARIABLES = {"tmx": (10, -75.0, 55.0), "wet": (100, 0.0, 31.0)}
SOURCES = {
    version: {
        name: [f"{BASE}/cru_ts_{version}/{run}/{name}/cru_ts{version}.{d}.{name}.dat.gz" for d in DECADES]
        for name in VARIABLES
    }
    for version, run in VERSIONS.items()
}
LICENCE_PAGES = [f"{BASE}/", "https://crudata.uea.ac.uk/cru/data/availability/"]

OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw"
MAX_BYTES = 200_000_000
MAX_SECONDS = 600
PAUSE = 2.0
AGENT = "climate-normals-fetch/1.0"  # generic on purpose: it says nothing about who runs it

ROWS, COLS, MONTHS = 360, 720, 120  # the first row is the southernmost, the first column the westernmost
CELLS = ROWS * COLS
MISSING = -999

started = time.monotonic()
downloaded = 0


def fetch(url):
    """Yield the body of an address in pieces, within the limits."""
    global downloaded
    time.sleep(PAUSE)
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        if not response.geturl().startswith("https://crudata.uea.ac.uk/"):
            sys.exit(f"{url} sent us to another site: {response.geturl()}")
        while piece := response.read(1 << 16):
            downloaded += len(piece)
            if downloaded > MAX_BYTES:
                sys.exit(f"Stopped: more than {MAX_BYTES:,} bytes")
            if time.monotonic() - started > MAX_SECONDS:
                sys.exit(f"Stopped: more than {MAX_SECONDS} seconds")
            yield piece


def lines(url, about):
    """Yield the lines of a gzipped text file while it downloads."""
    digest, size = hashlib.sha256(), 0
    unzip, rest = zlib.decompressobj(16 + zlib.MAX_WBITS), b""
    for piece in fetch(url):
        digest.update(piece)
        size += len(piece)
        *whole, rest = (rest + unzip.decompress(piece)).split(b"\n")
        yield from whole
    if not unzip.eof:
        sys.exit(f"{url} arrived incomplete")
    if rest.strip():
        yield rest
    about.append({"url": url, "bytes": size, "sha256": digest.hexdigest()})


def add_decade(rows, name, url, total, count):
    """Add ten years of monthly grids to the running sums, one per month of the year and cell."""
    n = 0
    for line in rows:
        if n >= ROWS * MONTHS:
            if line.strip():
                sys.exit(f"{url}: more rows than ten years should have")
            continue
        values = array("i", map(int, line.split()))
        if len(values) != COLS:
            sys.exit(f"{url}: row {n + 1} has {len(values)} values, not {COLS}")
        month, row = divmod(n, ROWS)
        start = (month % 12) * CELLS + row * COLS
        for col, value in enumerate(values):
            if value != MISSING:
                total[start + col] += value
                count[start + col] += 1
        n += 1
    if n != ROWS * MONTHS:
        sys.exit(f"{url}: {n} rows, not {ROWS * MONTHS}")
    print(f"  {name} {url.rsplit('/', 1)[1]}: {downloaded / 1e6:.0f} MB so far", flush=True)


def normals(name, urls, about):
    """Thirty-year mean by month and cell; None where any year is missing."""
    unit, low, high = VARIABLES[name]
    total, count = array("q", bytes(8 * 12 * CELLS)), array("i", bytes(4 * 12 * CELLS))
    for url in urls:
        add_decade(lines(url, about), name, url, total, count)
    out = [t / n / unit if n == 10 * len(urls) else None for t, n in zip(total, count)]
    known = [v for v in out if v is not None]
    if not known or min(known) < low or max(known) > high:
        sys.exit(f"{name}: means run from {min(known, default=None)} to {max(known, default=None)}, so the units are not what we expect")
    return out


def cell(lat, lon):
    return int((lat + 90) * 2) * COLS + int((lon + 180) * 2)


def check(tmx, wet):
    """Facts anyone can look up, so an upside-down or shifted grid cannot pass."""
    def at(grid, lat, lon, month):
        return grid[(month - 1) * CELLS + cell(lat, lon)]
    tests = [
        ("Cairo's July highs are 32 to 39 C", 32 < (at(tmx, 30.1, 31.4, 7) or 0) < 39),
        ("Moscow's January highs are below 0 C", (at(tmx, 55.7, 37.6, 1) or 0) < 0),
        ("Alice Springs is hotter in January than in July", (at(tmx, -23.7, 133.9, 1) or 0) > (at(tmx, -23.7, 133.9, 7) or 99)),
        ("Mumbai has over 15 wet days in July and under 3 in January", (at(wet, 19.2, 73.1, 7) or 0) > 15 and (at(wet, 19.2, 73.1, 1) or 99) < 3),
    ]
    failed = [name for name, ok in tests if not ok]
    if failed:
        sys.exit("The grid does not fit known facts: " + "; ".join(failed))


def licence():
    """What CRU's own pages say about licensing, for a person to read."""
    found = {}
    for url in LICENCE_PAGES:
        try:
            html = b"".join(fetch(url)).decode("utf-8", "replace")
        except (urllib.error.URLError, TimeoutError) as error:
            found[url] = [f"could not be read: {error}"]
            continue
        text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", re.sub(r"(?is)<(script|style).*?</\1>", " ", html)))
        links = re.findall(r'href="([^"]*(?:licen[cs]e|creativecommons|opendatacommons)[^"]*)"', html, re.I)
        found[url] = [s.strip()[:600] for s in re.split(r"(?<=[.!?]) ", text) if re.search(r"licen[cs]e", s, re.I)] + links
    return found


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    said = licence()
    for version, files in SOURCES.items():
        about = []
        try:
            print(f"CRU TS {version}", flush=True)
            tmx = normals("tmx", files["tmx"], about)
            wet = normals("wet", files["wet"], about)
            break
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            print(f"  not there: {error.url}", flush=True)
    else:
        sys.exit("None of the listed versions is there. Look for the current one at " + BASE)
    check(tmx, wet)

    table = ["lat,lon," + ",".join([f"tmx{m}" for m in range(1, 13)] + [f"wet{m}" for m in range(1, 13)])]
    for c in range(CELLS):
        values = [grid[m * CELLS + c] for grid in (tmx, wet) for m in range(12)]
        if None not in values:
            table.append(f"{c // COLS / 2 - 89.75},{c % COLS / 2 - 179.75}," + ",".join(f"{v:.1f}" for v in values))
    # No name or time inside the gzip file, so the same data always gives the same bytes.
    (OUT / "climate-normals.csv.gz").write_bytes(gzip.compress(("\n".join(table) + "\n").encode(), 9, mtime=0))
    (OUT / "sources.json").write_text(json.dumps({
        "climate-normals.csv.gz": {
            "source": f"CRU TS {version}, Climatic Research Unit, University of East Anglia",
            "period": "1991-2020",
            "fetched": datetime.date.today().isoformat(),
            "credit": "Harris et al. (2020), doi 10.1038/s41597-020-0453-3",
            "licence": "TO CONFIRM from licenceTextFound",
            "licenceTextFound": said,
            "files": about,
        },
    }, indent=2) + "\n")
    print(f"{len(table) - 1:,} land cells, {downloaded / 1e6:.0f} MB downloaded, {time.monotonic() - started:.0f} s")
    print("Now read licenceTextFound in data/raw/sources.json. If the licence is open, write its name in")
    print("'licence', then run 'npm run build:facts' in web/ and commit data/raw and the changed JSON.")


if __name__ == "__main__":
    main()
