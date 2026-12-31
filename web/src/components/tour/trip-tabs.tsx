import { VARIANTS, variantName, type Variant } from '@/lib/tour/plan';
import { rangeText } from '@/lib/verdictStyle';
import { toMap } from '@/lib/tour/projection';
import type { Outcome, Pace, Plan } from '@/lib/tour/types';

/** The route's own shape, as a thumbnail. */
function Sketch({ plan }: { plan: Plan }) {
  const pts = plan.stops.map((s) => toMap(s.city.lat, s.city.lon));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 60);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const at = pts.map(([x, y]) => [24 + ((x - cx) / span) * 36, 24 + ((y - cy) / span) * 36]);
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <polyline points={at.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')} />
      {at.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={2.6} />)}
    </svg>
  );
}

export function TripTabs({ offers, weakThird, variant, pace, bent, onPick, money }: {
  offers: Outcome[];
  weakThird: boolean;
  variant: Variant;
  pace: Pace;
  bent: boolean;
  onPick: (v: Variant) => void;
  money: (usd: number) => string;
}) {
  return (
    <fieldset className="t-tabs">
      <legend>{weakThird && variant !== 2 ? 'Two' : 'Three'} different trips</legend>
      <div>
        {VARIANTS.map((v, i) => {
          const o = offers[i];
          // A weak third trip is not suggested, unless a link or a change of budget already has it open.
          if (i === 2 && weakThird && variant !== 2) {
            return <p key={v.name} className="t-tab t-only-two"><small>Only two today. A third trip would mean long hops or places few would choose.</small></p>;
          }
          return (
            <label key={v.name} className={o && !o.ok ? 'none' : undefined}>
              <input type="radio" name="trip" checked={variant === i} disabled={!o?.ok && variant !== i} onChange={() => onPick(i as Variant)} />
              <span className="t-tab">
                {o?.ok ? <Sketch plan={o.plan} /> : <svg viewBox="0 0 48 48" aria-hidden />}
                <span>
                  <b><span>{variantName(i as Variant, pace)}</span></b>
                  {o?.ok && <em>{rangeText(o.plan.total, money)}</em>}
                  <small>{o?.ok ? `${bent && variant === i ? 'First offered as ' : ''}${o.plan.stops.map((s) => s.city.name).join(', ')}` : o ? 'Nothing else fits this budget' : i > 0 && offers.length ? 'Looking for this one…' : v.what}</small>
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
