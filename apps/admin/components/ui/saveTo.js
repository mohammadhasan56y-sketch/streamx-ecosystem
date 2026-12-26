'use client';
import { apiSend } from '@/lib/api';
import { toast } from './Toast';
import { invalidateResource } from './useResource';
import { forgetAuth, clearDashboardCache } from '../shell/authCache';

// Save helper: POSTs and reports honestly. Returns true only on real success.
// On success the saved resource + sidebar dashboard counts are
// invalidated immediately, so badges/lists never lag behind a mutation.
export async function saveTo(resource, body, okMsg = 'Saved') {
  const r = await apiSend(`/admin/${resource}`, 'POST', body);
  if (r.ok) {
    toast(okMsg);
    invalidateResource(resource);
    if (resource === 'titles') invalidateResource('dashboard');
    clearDashboardCache();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sx-dashboard-stale'));
    }
    return true;
  }
  toast(`Not saved — ${r.error}`, true);
  // Session expired/absent: send the owner to the login gate instead of
  // leaving them on a panel where every save keeps failing.
  if (r.status === 401 && typeof window !== 'undefined') {
    forgetAuth(); clearDashboardCache();
    window.location.assign('/login');
  }
  return false;
}
