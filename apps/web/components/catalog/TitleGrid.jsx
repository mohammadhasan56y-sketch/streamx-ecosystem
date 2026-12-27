import { Card } from './Card';

// Serial title grid with Load More (catalog sections + OTT page).
// Portrait poster cards on every screen (owner v1.0.30).
export function TitleGrid({ items, count, onLoadMore, loadMoreLabel, hasMore = null }) {
  return (
    <>
      <div className="grid">
        {items.slice(0, count).map((t, i) => (
          <Card key={`${t.id}-${i}`} t={t} />
        ))}
      </div>
      {(hasMore ?? count < items.length) && (
        <div className="load-more">
          <button type="button" className="btn btn-ghost" onClick={onLoadMore}>
            {loadMoreLabel}
          </button>
        </div>
      )}
    </>
  );
}
