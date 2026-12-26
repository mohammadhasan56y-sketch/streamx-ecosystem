import Shell from '@/components/shell/Shell';
import { HelpView } from '@/features/legal/HelpView';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'Help Center',
  description: 'Help with watching, title requests and playback on STREAMX.',
  path: '/help',
});

export default function Page() {
  return <Shell><HelpView /></Shell>;
}
