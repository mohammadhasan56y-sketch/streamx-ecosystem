import Shell from '@/components/shell/Shell';
import MoviesView from '@/features/catalog/MoviesView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'Movies',
  description: 'Watch movies in HD on STREAMX — Bangla cinema, Hollywood, Bollywood, Korean and Turkish films with Bangla and Hindi dub.',
  path: '/movies',
});

export default function Page() {
  return <Shell><MoviesView /></Shell>;
}
