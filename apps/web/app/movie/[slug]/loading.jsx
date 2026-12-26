import { DetailSkeleton } from '@/components/ui';

/* Canonical detail route: skeleton on the first frame while
   the server canonical check + TitleView chunk load, never a
   blank page (card click / direct visit / refresh). */
export default function Loading() {
  return <DetailSkeleton />;
}
