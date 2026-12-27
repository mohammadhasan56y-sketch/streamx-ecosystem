import Shell from '@/components/shell/Shell';
import AnimationView from '@/features/catalog/AnimationView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'Animation',
  description: 'Watch animation movies and series in HD on STREAMX, including Bangla and Hindi dub animation for the whole family.',
  path: '/animation',
});

export default function Page() {
  return <Shell><AnimationView /></Shell>;
}
