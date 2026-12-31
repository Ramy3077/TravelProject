/**
 * Asks Wikidata for the cultural World Heritage sites of Europe and commits them
 * to scripts/heritage-sites.json, so build-renown.ts needs no network.
 *
 *   npm run fetch:heritage
 *
 *   Source:  Wikidata Query Service, https://query.wikidata.org
 *   Licence: CC0 1.0 (https://www.wikidata.org/wiki/Wikidata:Licensing)
 *
 * The query and the rules that turn its rows into sites are in heritage.ts.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { QUERY, toSites, type Row } from './heritage';

async function main(): Promise<void> {
  const res = await fetch('https://query.wikidata.org/sparql', {
    method: 'POST',
    headers: { accept: 'application/sparql-results+json', 'user-agent': 'heritage-count/1.0', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ query: QUERY }),
  });
  if (!res.ok) throw new Error(`Wikidata returned ${res.status}`);
  const { results } = (await res.json()) as { results: { bindings: Record<string, { value: string }>[] } };
  const sites = toSites(results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])) as Row));
  if (sites.length < 300) throw new Error(`Only ${sites.length} sites: the answer looks cut short`);
  const about = { source: 'Wikidata Query Service, https://query.wikidata.org', date: new Date().toISOString().slice(0, 10), licence: 'CC0 1.0', query: QUERY.split('\n') };
  // One line per site, so a refresh is easy to read as a diff.
  writeFileSync(path.join(process.cwd(), 'scripts/heritage-sites.json'), `${JSON.stringify(about, null, 2).slice(0, -2)},\n  "sites": [\n${sites.map((s) => `    ${JSON.stringify(s)}`).join(',\n')}\n  ]\n}\n`);
  console.log(`${results.bindings.length} rows, ${sites.length} cultural sites`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
