import { Suspense } from 'react';
import Shell from '@/components/shell/Shell';
import { DetailSkeleton } from '@/components/ui';
import TitleView from './TitleView';

/* Shared server shell for the canonical detail routes
   (/movie/[slug], /series/[slug]). */
export default function TitlePage({ id }) {
  return (
    <Shell>
      <Suspense fallback={<DetailSkeleton />}>
        <TitleView id={id} />
      </Suspense>
    </Shell>
  );
}
