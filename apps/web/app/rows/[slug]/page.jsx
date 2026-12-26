import Shell from '@/components/shell/Shell';
import RowView from '@/features/catalog/RowView';
import { rowTitleGuess } from '@/lib/utils/title';
import { pageMetadata } from '@/lib/seo/metadata';

/* Explore All page for one row (genre / country / dub /
   computed collection). ?page= keeps Movies/Series/Animation
   rows inside their own section. */
export async function generateMetadata({ params }) {
  const { slug } = await params;
  const title = rowTitleGuess(slug);
  return pageMetadata({
    title,
    description: `Explore all ${title} titles on STREAMX — movies, series, Bangla natok and animation in HD.`,
    path: `/rows/${slug}`,
  });
}

export default async function Page({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;
  const page = ['movies', 'series', 'animation'].includes(sp?.page)
    ? sp.page : 'home';
  return <Shell><RowView key={`${page}:${slug}`} slug={slug} page={page} /></Shell>;
}
