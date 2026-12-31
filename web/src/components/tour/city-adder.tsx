'use client';

import { useId, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { TourAdvice } from '@/lib/tour/worker';
import type { Candidate } from '@/lib/tour/planner';

const fold = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Search the cities the planner knows and add one to the trip. */
export function CityAdder({ cities, advice, inTrip, onAdd }: { cities: Candidate[]; advice: TourAdvice | null; inTrip: ReadonlySet<string>; onAdd: (c: Candidate) => void }) {
  const listId = useId();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const found = useMemo(() => {
    const q = fold(text.trim());
    if (!q) return [];
    const free = cities.filter((c) => !inTrip.has(c.id));
    const starts = free.filter((c) => fold(c.name).startsWith(q));
    return [...starts, ...free.filter((c) => !starts.includes(c) && (fold(c.name).includes(q) || fold(c.country).startsWith(q)))].slice(0, 7);
  }, [text, cities, inTrip]);
  const options = open ? found : [];
  const add = (c: Candidate) => {
    onAdd(c);
    setText('');
    setOpen(false);
  };
  return (
    <div className="t-adder">
      <Search aria-hidden />
      <input
        type="text"
        role="combobox"
        aria-label="Add a city you must see"
        placeholder="Add a city you must see"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={options.length ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          if (!options.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            add(options[active]);
          }
        }}
      />
      <ul id={listId} role="listbox" aria-label="Cities" hidden={!options.length} onMouseDown={(e) => e.preventDefault()}>
        {options.map((c, i) => (
          <li key={c.id} id={`${listId}-${i}`} role="option" aria-selected={i === active} onClick={() => add(c)} onMouseMove={() => setActive(i)}>
            {c.name}, {c.country}{!c.priced && <small>No local prices</small>}{c.country !== 'United Kingdom' && advice?.of[c.id].short && <small>{advice.of[c.id].short}</small>}
          </li>
        ))}
      </ul>
      {open && text.trim().length > 1 && !found.length && <p role="status">No match among the {cities.length} cities it knows.</p>}
    </div>
  );
}
