import Shell from '@/components/shell/Shell';
import CookieView from '@/features/legal/CookieView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'Cookie Policy',
  description: 'How STREAMX uses cookies and browser storage. There is no sign-in.',
  path: '/cookie',
});

export default function Page() {
  return <Shell><CookieView /></Shell>;
}
