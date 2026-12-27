'use client';
import Link from 'next/link';
import { CatalogSkeleton, EmptyState } from '@/components/ui';
import { CatalogHeader, Hero, Row, TitleGrid } from '@/components/catalog';
import { useCatalogSection } from './use-catalog-section';

// Dedicated /animation page: own heading, own title filter,
// own composition. Shared parts live in components/catalog.
const keepAnimation = (t) => t.isAnim;

export default function AnimationView() {
  const {
    loaded, titles, heroItems, rows,
    rowsMode, toggleRowsMode, count, loadMore,
  } = useCatalogSection('animation', keepAnimation, { animationOnly: true });

  if (!loaded) return <CatalogSkeleton grid heading="Animation" label="Loading Animation…" />;
  return (
    <>
      <Hero items={heroItems} animationOnly />
      <CatalogHeader heading="Animation" showToggle={titles.length > 0}
        rowsMode={rowsMode} onToggleRows={toggleRowsMode} />
      {titles.length === 0 ? (
        <div className="page" style={{ paddingTop: 34 }}>
          <EmptyState title="No animation published yet"
            body="This section fills up as titles are added. Check back soon, or request a title and our team will review it.">
            <Link className="btn btn-ghost" href="/">Back to Home</Link>
          </EmptyState>
        </div>
      ) : rowsMode ? (
        <div className="rows" style={{ marginTop: 14 }}>
          {rows.length
            ? rows.map((r, i) => <Row key={`${r.title}-${i}`} title={r.title} items={r.items} rank={r.rank} seeAll={r.seeAll} />)
            : <EmptyState title="Not enough titles for rows yet" body="Switch back to Serial to see everything in one list." />}
        </div>
      ) : (
        <div className="page" style={{ paddingTop: 34 }}>
          <TitleGrid items={titles} count={count} onLoadMore={loadMore}
            loadMoreLabel={`Load More (${titles.length - count} more)`} />
        </div>
      )}
    </>
  );
}
