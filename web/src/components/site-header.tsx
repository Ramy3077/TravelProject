import Link from 'next/link';

/** Page title plus the switch between the questions the app answers. */
export function SiteHeader({
  title, subtitle, current, tripHref = '/', exploreHref = '/explore', tourHref = '/tour',
}: {
  title: string;
  subtitle: string;
  current: 'trip' | 'explore' | 'tour';
  tripHref?: string;
  exploreHref?: string;
  tourHref?: string;
}) {
  const tab = (active: boolean) =>
    `inline-flex items-center min-h-11 text-sm whitespace-nowrap border-b-2 transition-colors ${
      active ? 'border-[var(--route)] text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
    }`;
  return (
    <header className="border-b border-border">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 pt-3 sm:pt-0 sm:min-h-16 flex flex-wrap items-center justify-between gap-x-8">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 className="display text-foreground text-2xl">{title}</h1>
          <p className="text-muted-foreground text-sm">{subtitle}</p>
        </div>
        <nav aria-label="Views" className="flex gap-5 sm:gap-7 -mb-px sm:self-end">
          {/* These links change with every input, so prefetching would refetch on each slider step. */}
          <Link href={tripHref} prefetch={false} aria-current={current === 'trip' ? 'page' : undefined} className={tab(current === 'trip')}>
            Check one trip
          </Link>
          <Link href={exploreHref} prefetch={false} aria-current={current === 'explore' ? 'page' : undefined} className={tab(current === 'explore')}>
            Where can I go?
          </Link>
          <Link href={tourHref} prefetch={false} aria-current={current === 'tour' ? 'page' : undefined} className={tab(current === 'tour')}>
            Grand Tour
          </Link>
        </nav>
      </div>
    </header>
  );
}
