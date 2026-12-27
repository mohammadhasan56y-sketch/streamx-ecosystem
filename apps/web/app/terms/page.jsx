import Shell from '@/components/shell/Shell';
import TermsView from '@/features/legal/TermsView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'Terms & Conditions',
  description: 'The terms for watching on STREAMX. No account needed.',
  path: '/terms',
});

export default function Page() {
  return <Shell><TermsView /></Shell>;
}
