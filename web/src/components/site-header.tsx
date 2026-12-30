import Link from 'next/link';
import { Globe2, Wallet } from 'lucide-react';

/** Page title plus the switch between the two questions the app answers. */
export function SiteHeader({
  title, subtitle, current, tripHref = '/', exploreHref = '/explore',
}: {
  title: string;
  subtitle: string;
  current: 'trip' | 'explore';
  tripHref?: string;
  exploreHref?: string;
}) {
  const tab = (active: boolean) =>
    `inline-flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors ${
      active ? 'bg-card text-foreground shadow-sm' : 'text-foreground/70 hover:text-foreground'
    }`;
  return (
    <header className="bg-card border-b border-border">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-primary text-primary-foreground rounded-lg shrink-0">
            {current === 'explore' ? <Globe2 className="size-6" /> : <Wallet className="size-6" />}
          </div>
          <div>
            <h1 className="text-foreground text-xl font-semibold leading-tight">{title}</h1>
            <p className="text-muted-foreground text-sm">{subtitle}</p>
          </div>
        </div>
        <nav aria-label="Views" className="flex gap-1 p-1 bg-muted rounded-lg">
          {/* These links change with every input, so prefetching would refetch on each slider step. */}
          <Link href={tripHref} prefetch={false} aria-current={current === 'trip' ? 'page' : undefined} className={tab(current === 'trip')}>
            Check one trip
          </Link>
          <Link href={exploreHref} prefetch={false} aria-current={current === 'explore' ? 'page' : undefined} className={tab(current === 'explore')}>
            Where can I go?
          </Link>
        </nav>
      </div>
    </header>
  );
}
