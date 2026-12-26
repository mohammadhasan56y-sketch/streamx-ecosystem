'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { cachedAuth } from '@/components/shell/authCache';

// Root: a known signed-in owner (localStorage hint) goes straight to
// the dashboard shell — no "Checking sign-in" card in a new tab; the
// shell re-verifies in the background and only a real logged-out
// answer lands on /login. No hint = /login (setup or sign-in form).
export default function Page() {
  const router = useRouter();
  useEffect(() => {
    router.replace(cachedAuth() ? '/dashboard' : '/login');
  }, [router]);
  return null;
}
