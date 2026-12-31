import { vi } from 'vitest';

// Suggestions stop when the travel advice is over 30 days old, so tests run on the day it was fetched.
// Only the date is held: timers and performance.now() are real.
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T12:00:00Z') });
