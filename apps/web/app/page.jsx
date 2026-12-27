import Shell from '@/components/shell/Shell';
import HomeView from '@/features/catalog/HomeView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: { absolute: 'STREAMX — Watch Movies, Series & Animation' },
  description: 'Movies, series, Bangla natok and animation in HD. No account needed — just press play. Made for Bangladesh, Watch Everywhere.',
  path: '/',
  openGraph: false,
});

/* Root is the home/catalog itself (v1.0.26: no login-first gate,
   no account at all — everyone watches as a guest). */
export default function Page() {
  return <Shell><HomeView /></Shell>;
}
