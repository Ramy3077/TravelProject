import { readFileSync } from 'node:fs';
import { vi } from 'vitest';

// Suggestions stop when the travel advice is over 30 days old, so tests run on the day it was fetched,
// whichever day that is. Only the date is held: timers and performance.now() are real.
const { advice } = JSON.parse(readFileSync(new URL('../src/lib/data/generated/facts.json', import.meta.url), 'utf8')) as { advice: { fetched: string } };
vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${advice.fetched}T12:00:00Z`) });
