#!/usr/bin/env python3
"""Fetch the UK government's travel advice status for every country, as one small dated table.

    python3 scripts/fetch_travel_advice.py

Standard library only. Reads GOV.UK's public content API and nothing else, about four pages a second.
Writes data/raw/travel-advice.json. Any page that fails is listed under "failed": treat it as not checked.
Contains public sector information licensed under the Open Government Licence v3.0.
"""
import datetime
import json
import pathlib
import sys
import time
import urllib.request

BASE = "https://www.gov.uk/api/content/foreign-travel-advice"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw" / "travel-advice.json"


def get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "travel-advice-fetch/1.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        if not response.geturl().startswith("https://www.gov.uk/"):
            raise ValueError("redirected away from GOV.UK")
        return json.load(response)


def main():
    countries, failed = [], []
    pages = get(BASE)["links"]["children"]
    if len(pages) < 200:
        sys.exit(f"Only {len(pages)} countries listed, so the index has changed")
    for page in pages:
        slug = page["base_path"].rsplit("/", 1)[1]
        time.sleep(0.2)
        try:
            body = get(f"{BASE}/{slug}")
            details = body["details"]
            countries.append({
                "slug": slug,
                "name": details["country"]["name"],
                "alertStatus": details["alert_status"],  # an empty list means no warning against travel
                "updated": body["public_updated_at"][:10],
                "url": f"https://www.gov.uk/foreign-travel-advice/{slug}",
            })
        except (OSError, ValueError, KeyError) as error:
            failed.append({"slug": slug, "error": f"{type(error).__name__}: {error}"[:120]})
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "source": "GOV.UK foreign travel advice",
        "licence": "Open Government Licence v3.0",
        "fetched": datetime.date.today().isoformat(),
        "countries": countries,
        "failed": failed,
    }, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(countries)} countries, {len(failed)} failed")


if __name__ == "__main__":
    main()
