'use client';
import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { tabFromParam, urlWithParams } from '@/lib/utils/urlTab';

// Dedicated tab link for every admin page (same pattern Library
// already had): clicking a tab writes ?tab=<id> into the URL —
// including the first tab, so every tab has its own link — and
// refresh / back / forward stay on that exact tab. The page
// using this hook must sit inside a <Suspense> boundary
// (useSearchParams), like Library / Add Content already do.
//
// useUrlState: [params, update] — update({tab:'audit',
// filter:null}) patches several params in ONE navigation (two
// separate pushes would race and the second would drop the
// first). scroll:false: a tab click never jumps the page.
export function useUrlState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const update = useCallback(patch => {
    router.push(urlWithParams(pathname, params.toString(), patch),
      { scroll: false });
  }, [params, pathname, router]);
  return [params, update];
}

// [tab, setTab] for the common one-param case. `extra` patch
// entries ride along in the same navigation (e.g. clearing a
// sub-filter when the main tab changes).
export function useUrlTab(ids, { param = 'tab', fallback, extra } = {}) {
  const [params, update] = useUrlState();
  const tab = tabFromParam(params.get(param), ids, fallback);
  const setTab = useCallback(id => {
    update({ ...(extra || {}), [param]: id });
  }, [update, param, extra]);
  return [tab, setTab];
}
