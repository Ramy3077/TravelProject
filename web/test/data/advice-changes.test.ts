import { describe, expect, it } from 'vitest';
import { adviceChanges, type AdviceTable } from '../../scripts/advice-changes';

const row = (slug: string, name: string, alertStatus: string[] = [], updated = '2026-12-01') => ({ slug, name, alertStatus, updated });
const table = (countries: AdviceTable['countries'], failed: AdviceTable['failed'] = []): AdviceTable => ({ fetched: '2027-01-08', countries, failed });

describe('what changed in the travel advice', () => {
  const old = { ...table([row('peru', 'Peru', ['avoid_all_travel_to_parts']), row('chad', 'Chad'), row('fiji', 'Fiji'), row('togo', 'Togo')]), fetched: '2026-12-31' };

  it('lists only warnings that differ, in GOV.UK’s words, and what is missing', () => {
    const text = adviceChanges(old, table([row('chad', 'Chad', ['avoid_all_travel_to_whole_country']), row('peru', 'Peru', [], '2027-01-02'), row('mali', 'Mali')], [{ slug: 'togo', error: 'x' }]));
    expect(text.split('\n').filter((l) => l.startsWith('- '))).toEqual([
      '- Chad: was “no warning”, now “avoid all travel to whole country”',
      '- Mali: new in the table, no warning',
      '- Peru: was “avoid all travel to parts”, now “no warning”',
      '- Fiji: no longer listed, so it will not be suggested',
    ]);
    expect(text).toContain('from 2026-12-31');
    expect(text).toContain('not suggested until the next try:** togo.');
    expect(text).toContain('edited 1 of the pages');
  });
  it('says when nothing changed', () => expect(adviceChanges(old, { ...old, fetched: '2027-01-08' })).toContain('None.'));
  it('gives up when too many pages failed', () => {
    expect(() => adviceChanges(old, table(old.countries, Array.from({ length: 21 }, (_, i) => ({ slug: `s${i}`, error: '' }))))).toThrow('21 pages');
  });
  it('lets nothing in a name become a link, a mention or markup', () => {
    const line = adviceChanges(old, table([...old.countries, row('x', '[a](http://b.c) @someone <img> `x`')])).split('\n').find((l) => l.startsWith('- '))!;
    expect(line).not.toMatch(/[[\]@<>`/]/);
  });
});
