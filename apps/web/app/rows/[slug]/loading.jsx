import { RowSkeleton } from '@/features/catalog/RowView';

/* Explore All: heading + grid skeleton (no hero, owner v1.0.31)
   on the first frame while the row page chunk loads. */
export default function Loading() {
  return <RowSkeleton title="collection" />;
}
