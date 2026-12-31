/**
 * What is new in the travel advice table, as a short list for a pull request.
 *
 *   npx tsx scripts/advice-changes.ts <old table> <new table>
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export interface AdviceTable {
  fetched: string;
  countries: { slug: string; name: string; alertStatus: string[]; updated: string }[];
  failed: { slug: string; error: string }[];
}

/** More pages than this unread and the table is not worth proposing. */
const MOST_FAILED = 20;

/** GOV.UK's own words: "avoid_all_travel_to_parts" is "avoid all travel to parts". */
const say = (alerts: readonly string[]): string => (alerts.length ? [...alerts].sort().map((a) => a.replaceAll('_', ' ')).join('; ') : 'no warning');
/** Names and errors come from outside, so nothing in them may become a link, a mention or markup. */
const plain = (s: string): string => s.replace(/[^\p{L}\p{N} .,;:'’“”()-]/gu, ' ').slice(0, 120);

export function adviceChanges(old: AdviceTable, now: AdviceTable): string {
  if (now.failed.length > MOST_FAILED) throw new Error(`${now.failed.length} pages could not be read`);
  const before = new Map(old.countries.map((c) => [c.slug, c]));
  const after = new Map(now.countries.map((c) => [c.slug, c]));
  const lost = new Set(now.failed.map((f) => f.slug));
  const lines: string[] = [];
  for (const c of [...now.countries].sort((a, b) => a.name.localeCompare(b.name))) {
    const was = before.get(c.slug);
    if (!was) lines.push(`${c.name}: new in the table, ${say(c.alertStatus)}`);
    else if (say(was.alertStatus) !== say(c.alertStatus)) lines.push(`${c.name}: was “${say(was.alertStatus)}”, now “${say(c.alertStatus)}”`);
  }
  for (const c of old.countries) if (!after.has(c.slug) && !lost.has(c.slug)) lines.push(`${c.name}: no longer listed, so it will not be suggested`);
  const edited = now.countries.filter((c) => before.has(c.slug) && before.get(c.slug)!.updated !== c.updated).length;
  return [
    `Fetched on ${plain(now.fetched)}. The table it replaces is from ${plain(old.fetched)}.`, '',
    '## Warnings that changed', '',
    ...(lines.length ? lines.map((l) => `- ${plain(l)}`) : ['None.']), '',
    `${now.countries.length} countries read. GOV.UK edited ${edited} of the pages since last time.`,
    ...(lost.size ? ['', `**Could not be read, so not suggested until the next try:** ${[...lost].map(plain).join(', ')}.`] : []),
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [old, now] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')) as AdviceTable);
  console.log(adviceChanges(old, now));
}
