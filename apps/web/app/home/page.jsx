import { redirect } from 'next/navigation';

/* Home lives at '/' now; /home stays only as a redirect for old
   links/bookmarks/PWA installs. */
export default function Page() {
  redirect('/');
}
