import Shell from '@/components/shell/Shell';
import DmcaView from '@/features/legal/DmcaView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'DMCA',
  description: 'Copyright and takedown information for STREAMX.',
  path: '/dmca',
});

export default function Page() {
  return <Shell><DmcaView /></Shell>;
}
