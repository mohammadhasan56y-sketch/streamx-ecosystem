import { Suspense } from 'react';
import Shell from '@/components/shell/Shell';
import SearchView from '@/features/search/SearchView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = {
  ...pageMetadata({
  title: 'Search',
  description: 'Search movies, series, Bangla natok and animation on STREAMX by title, genre, language or STREAMX ID.',
  path: '/search',
  }),
  robots: { index: false, follow: true },
};

export default function Page() {
  return <Shell><Suspense fallback={null}><SearchView /></Suspense></Shell>;
}
