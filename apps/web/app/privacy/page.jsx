import Shell from '@/components/shell/Shell';
import PrivacyView from '@/features/legal/PrivacyView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'Privacy Policy',
  description: 'What STREAMX collects, how it is used, and your choices.',
  path: '/privacy',
});

export default function Page() {
  return <Shell><PrivacyView /></Shell>;
}
