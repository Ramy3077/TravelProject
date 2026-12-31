import { dateText, staleDays, type Advice } from '@/lib/explore/advice';

/** The official advice for a place, in the same words, with the same date and link, on every page. */
export function AdviceNote({ advice, fetched, today }: { advice: Advice; fetched: string; today: string }) {
  const stale = staleDays(fetched, today);
  const calm = advice.level === 'none';
  return (
    <div className={`text-sm ${calm ? 'text-muted-foreground' : 'border-l-4 border-[#a32c16] pl-3'}`}>
      <p className={calm ? '' : 'font-semibold'}>{advice.text}</p>
      <p className="text-xs text-muted-foreground">
        As fetched on {dateText(fetched)}{stale !== null && <strong className="text-foreground">, {stale} days ago, so it may have changed</strong>}.{' '}
        <a className="underline underline-offset-2" href={advice.url} target="_blank" rel="noreferrer">Read the official advice</a>
      </p>
    </div>
  );
}
