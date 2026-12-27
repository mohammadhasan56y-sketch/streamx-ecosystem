'use client';
import { useEffect } from 'react';
import { startPresence } from '@/lib/presence';

/* Mounted once in the root layout so every public page counts
   toward Online Now. Renders nothing. */
export default function Presence() {
  useEffect(() => {
    startPresence();
    /* PWA installability (v1.0.20): register the no-cache service
       worker so Android installs STREAMX standalone instead of a
       browser shortcut. Production only; failure is silent. */
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }
  }, []);
  return null;
}
