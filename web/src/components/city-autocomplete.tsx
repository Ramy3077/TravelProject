'use client';

import React, { useEffect, useId, useState } from 'react';
import { MapPin, Search, Loader2 } from 'lucide-react';
import { searchCities, type City } from '@/lib/api/tripApi';

interface CityAutocompleteProps {
  label: string;
  value: City | null;
  onChange: (city: City | null) => void;
  placeholder?: string;
  id?: string;
}

/** City search: an ARIA combobox, so arrows, Enter and Escape work as well as the mouse. */
export function CityAutocomplete({ label, value, onChange, placeholder = 'Enter city name', id }: CityAutocompleteProps) {
  const listId = useId();
  const [inputValue, setInputValue] = useState(value?.name || '');
  const [isOpen, setIsOpen] = useState(false);
  const [cities, setCities] = useState<City[]>([]);
  const [active, setActive] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Debounced search, only while the person is typing.
  useEffect(() => {
    if (!isOpen || inputValue.length < 2) return;
    let stale = false;
    const timer = setTimeout(async () => {
      setIsLoading(true);
      setError(null);
      try {
        const results = await searchCities(inputValue);
        if (stale) return;
        setCities(results);
        setActive(0);
      } catch {
        if (stale) return;
        setError('Failed to search cities');
        setCities([]);
      } finally {
        if (!stale) setIsLoading(false);
      }
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [inputValue, isOpen]);

  const options = isOpen && inputValue.length >= 2 ? cities : [];

  const select = (city: City) => {
    setInputValue(city.name);
    onChange(city);
    setCities([]);
    setIsOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
    } else if (options.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        select(options[active]);
      }
    }
  };

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-foreground">
        {label}
      </label>
      <div className="relative">
        <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-muted-foreground pointer-events-none" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={options.length > 0 ? `${listId}-${active}` : undefined}
          value={inputValue}
          onChange={(e) => {
            setInputValue(e.target.value);
            setIsOpen(true);
            onChange(null); // typing clears the selection
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setIsOpen(false)}
          placeholder={placeholder}
          className="w-full pl-10 pr-10 py-3 bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
          autoComplete="off"
        />
        {isLoading ? (
          <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 size-5 text-muted-foreground animate-spin" />
        ) : (
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 size-5 text-muted-foreground pointer-events-none" />
        )}

        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          hidden={options.length === 0}
          // Keep focus in the input, so choosing an option is not a blur first.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-30 w-full mt-1 bg-card border border-border rounded-lg shadow-lg max-h-60 overflow-y-auto"
        >
          {options.map((city, i) => (
            <li
              key={city.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onClick={() => select(city)}
              onMouseMove={() => setActive(i)}
              className={`px-4 py-3 flex items-center gap-3 cursor-pointer ${i === active ? 'bg-accent' : ''}`}
            >
              <MapPin className="size-4 text-muted-foreground shrink-0" />
              <span>
                {city.name}, {city.country}
              </span>
            </li>
          ))}
        </ul>

        {isOpen && inputValue.length >= 2 && cities.length === 0 && !isLoading && (
          <div role="status" className="absolute z-30 w-full mt-1 bg-card border border-border rounded-lg shadow-lg p-4 text-center text-muted-foreground">
            {error || 'No cities found'}
          </div>
        )}
      </div>
    </div>
  );
}
