import Shell from '@/components/shell/Shell';
import OttView from '@/features/catalog/OttView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'OTT Platforms',
  description: 'Every OTT platform in one place on STREAMX — Netflix, Prime Video, Chorki, Hoichoi, Bongo and more, mixed or by platform.',
  path: '/ott',
});

export default function Page() {
  return <Shell><OttView /></Shell>;
}
