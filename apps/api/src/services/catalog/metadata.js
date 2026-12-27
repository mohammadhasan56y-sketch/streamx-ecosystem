'use strict';
// ONE metadata truth for Add Content / Discover / rows:
// - country: every ISO code or name auto-maps to the canonical
//   country name (IT -> Italy, USA -> United States, ...);
//   unknown stays as typed, industry falls back to 'Other'.
// - language: ISO code or name -> canonical name (bn -> Bangla,
//   it -> Italian, ...), Bengali folds to Bangla.
// - genre: TMDB TV genres fold to the row genres the locked
//   preview uses (Sci-Fi & Fantasy -> Science Fiction,
//   Action & Adventure -> Action + Adventure, ...).
// - age rating: any certification (PG-13, TV-MA, U/A 16+, 15,
//   R15+, ...) folds to the 7+/13+/16+/18+ contract.
// - OTT: provider names fold to one spelling (Amazon Prime
//   Video -> Prime Video, Disney Plus -> Disney+, ...).
// Intl.DisplayNames does the full ISO tables; the explicit maps
// below pin the spellings the owner/admin form already uses.

const display = (type) => {
  try { return new Intl.DisplayNames(['en'], { type }); }
  catch { return null; }
};
const regionNames = display('region');
const languageNames = display('language');

const COUNTRY_ALIASES = {
  usa: 'United States', us: 'United States',
  'united states of america': 'United States',
  uk: 'United Kingdom', 'great britain': 'United Kingdom',
  england: 'United Kingdom', scotland: 'United Kingdom',
  wales: 'United Kingdom',
  korea: 'South Korea', 'republic of korea': 'South Korea',
  'korea, republic of': 'South Korea',
  türkiye: 'Turkey', turkiye: 'Turkey',
  uae: 'United Arab Emirates',
  russia: 'Russia', iran: 'Iran', vietnam: 'Vietnam',
  'viet nam': 'Vietnam', laos: 'Laos', syria: 'Syria',
  bolivia: 'Bolivia', venezuela: 'Venezuela',
  moldova: 'Moldova', tanzania: 'Tanzania',
  'czech republic': 'Czech Republic', czechia: 'Czech Republic',
  'cabo verde': 'Cape Verde', holland: 'Netherlands',
  bangladesh: 'Bangladesh', india: 'India', pakistan: 'Pakistan',
  italy: 'Italy', japan: 'Japan', china: 'China',
  france: 'France', spain: 'Spain', germany: 'Germany',
  canada: 'Canada', australia: 'Australia',
  'new zealand': 'New Zealand', ireland: 'Ireland',
  turkey: 'Turkey', 'south korea': 'South Korea',
  'north korea': 'North Korea', thailand: 'Thailand',
  indonesia: 'Indonesia', malaysia: 'Malaysia',
  philippines: 'Philippines', nepal: 'Nepal',
  'sri lanka': 'Sri Lanka', egypt: 'Egypt', nigeria: 'Nigeria',
  brazil: 'Brazil', mexico: 'Mexico', argentina: 'Argentina',
  sweden: 'Sweden', norway: 'Norway', denmark: 'Denmark',
  finland: 'Finland', poland: 'Poland', portugal: 'Portugal',
  greece: 'Greece', hungary: 'Hungary', romania: 'Romania',
  ukraine: 'Ukraine', israel: 'Israel',
  'saudi arabia': 'Saudi Arabia', qatar: 'Qatar',
  kuwait: 'Kuwait', iraq: 'Iraq', afghanistan: 'Afghanistan',
  myanmar: 'Myanmar', cambodia: 'Cambodia',
  'hong kong': 'Hong Kong', taiwan: 'Taiwan',
  singapore: 'Singapore', 'south africa': 'South Africa',
  kenya: 'Kenya', morocco: 'Morocco', algeria: 'Algeria',
  tunisia: 'Tunisia', lebanon: 'Lebanon', jordan: 'Jordan',
  yemen: 'Yemen', oman: 'Oman', bahrain: 'Bahrain',
  bhutan: 'Bhutan', maldives: 'Maldives',
};
const COUNTRY_CODES = {
  'united states': 'US', 'united kingdom': 'GB',
  bangladesh: 'BD', india: 'IN', pakistan: 'PK',
  'south korea': 'KR', turkey: 'TR', italy: 'IT',
  japan: 'JP', china: 'CN', france: 'FR', spain: 'ES',
  germany: 'DE', canada: 'CA', australia: 'AU',
  'new zealand': 'NZ', ireland: 'IE',
};
function normalizeCountry(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  // TMDB production_countries entries arrive as {iso_3166_1,name}
  // in some client shapes; the name is already canonical.
  const lower = raw.toLowerCase();
  if (COUNTRY_ALIASES[lower]) return COUNTRY_ALIASES[lower];
  if (/^[a-z]{2,3}$/i.test(raw) && regionNames) {
    try {
      const name = regionNames.of(raw.toUpperCase());
      if (name && name !== raw.toUpperCase())
        return COUNTRY_ALIASES[name.toLowerCase()] || name;
    } catch { /* fall through */ }
  }
  // Title-case a typed name so 'italy' and 'Italy' are one
  // value — but a mixed-case canonical name (Bosnia and
  // Herzegovina, Côte d'Ivoire) is kept exactly as sent.
  const collapsed = raw.replace(/\s+/g, ' ');
  if (/[a-z]/.test(collapsed) && /[A-Z]/.test(collapsed))
    return collapsed;
  return collapsed.toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
const countryCodeOf = (value) => {
  const name = normalizeCountry(value);
  return name ? (COUNTRY_CODES[name.toLowerCase()] || null) : null;
};

const LANGUAGE_ALIASES = {
  bn: 'Bangla', bengali: 'Bangla', bangla: 'Bangla',
  en: 'English', english: 'English', hi: 'Hindi', hindi: 'Hindi',
  ur: 'Urdu', urdu: 'Urdu', ko: 'Korean', korean: 'Korean',
  tr: 'Turkish', turkish: 'Turkish', ta: 'Tamil', tamil: 'Tamil',
  te: 'Telugu', telugu: 'Telugu', ml: 'Malayalam',
  malayalam: 'Malayalam', kn: 'Kannada', kannada: 'Kannada',
  mr: 'Marathi', marathi: 'Marathi', pa: 'Punjabi',
  punjabi: 'Punjabi', ar: 'Arabic', arabic: 'Arabic',
  es: 'Spanish', spanish: 'Spanish', fr: 'French', french: 'French',
  ja: 'Japanese', japanese: 'Japanese', zh: 'Chinese',
  chinese: 'Chinese', 'mandarin chinese': 'Chinese',
  mandarin: 'Chinese', cantonese: 'Chinese',
  th: 'Thai', thai: 'Thai', id: 'Indonesian',
  indonesian: 'Indonesian', fa: 'Persian', persian: 'Persian',
  farsi: 'Persian', it: 'Italian', italian: 'Italian',
  de: 'German', german: 'German', pt: 'Portuguese',
  portuguese: 'Portuguese', ru: 'Russian', russian: 'Russian',
  ne: 'Nepali', nepali: 'Nepali', si: 'Sinhala', sinhala: 'Sinhala',
  ms: 'Malay', malay: 'Malay', vi: 'Vietnamese',
  vietnamese: 'Vietnamese', he: 'Hebrew', hebrew: 'Hebrew',
  pl: 'Polish', polish: 'Polish', nl: 'Dutch', dutch: 'Dutch',
  sv: 'Swedish', swedish: 'Swedish', da: 'Danish', danish: 'Danish',
  no: 'Norwegian', norwegian: 'Norwegian', fi: 'Finnish',
  finnish: 'Finnish', el: 'Greek', greek: 'Greek',
  hu: 'Hungarian', hungarian: 'Hungarian', ro: 'Romanian',
  romanian: 'Romanian', uk: 'Ukrainian', ukrainian: 'Ukrainian',
  cs: 'Czech', czech: 'Czech', my: 'Burmese', burmese: 'Burmese',
  km: 'Khmer', khmer: 'Khmer', ps: 'Pashto', pashto: 'Pashto',
  ku: 'Kurdish', kurdish: 'Kurdish', az: 'Azerbaijani',
  ka: 'Georgian', hy: 'Armenian', tl: 'Tagalog', tagalog: 'Tagalog',
  filipino: 'Tagalog',
};
function normalizeLanguage(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (LANGUAGE_ALIASES[lower]) return LANGUAGE_ALIASES[lower];
  if (/^[a-z]{2,3}(-[a-z]{2})?$/i.test(raw) && languageNames) {
    try {
      const name = languageNames.of(lower);
      if (name && name.toLowerCase() !== lower)
        return LANGUAGE_ALIASES[name.toLowerCase()] || name;
    } catch { /* fall through */ }
  }
  return raw.replace(/\s+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
// Accept every shape senders use: array of names/codes,
// array of TMDB objects ({name}/{english_name}/{iso_639_1}),
// or one comma-joined string ("English, Hindi") — a bare
// string used to normalize to [] and lose the language.
const asList = (list) => (Array.isArray(list) ? list
  : typeof list === 'string'
    ? list.split(',').map((s) => s.trim()).filter(Boolean)
    : list && typeof list === 'object' ? [list] : []);
const normalizeLanguages = (list) => [...new Set(
  asList(list)
    .map((v) => normalizeLanguage(
      v && typeof v === 'object'
        ? (v.name || v.english_name || v.iso_639_1 || '') : v))
    .filter(Boolean))];

// TMDB genre name -> locked row genre(s). Unknown genres stay
// as-is (a new genre can still auto-create its row); the mapped
// canonical names are what row eligibility reads.
// Auto-fill truth: a genre the admin form knows (the locked
// 49 — History, Music, Mystery, War, Western, Kids, Animation
// …) is preserved as itself, never folded into a different
// genre chip. Only TMDB's compound TV genres split into their
// real parts, and non-genre TV formats fold to the nearest
// locked genre. Row eligibility for legacy spellings lives in
// GENRE_ROW_ALIASES below, not by rewriting the stored genre.
const GENRE_MAP = {
  'sci-fi & fantasy': ['Science Fiction', 'Fantasy'],
  'science fiction': ['Science Fiction'],
  'sci-fi': ['Science Fiction'],
  'action & adventure': ['Action', 'Adventure'],
  'war & politics': ['War'],
  reality: ['Documentary'],
  soap: ['Melodrama'],
  talk: ['Documentary'],
  news: ['Documentary'],
  'game show': ['Documentary'],
  'tv movie': ['Drama'],
  children: ['Kids'],
};
const ROW_GENRES = ['Action', 'Drama', 'Comedy', 'Crime',
  'Romance', 'Family', 'Horror', 'Science Fiction', 'Adventure',
  'Thriller', 'Fantasy', 'Documentary'];
function normalizeGenres(list) {
  const out = [];
  for (const g of asList(list)) {
    for (const part of String(g?.name || g || '').split(',')) {
      const raw = part.trim();
      if (!raw) continue;
      const mapped = GENRE_MAP[raw.toLowerCase()];
      if (mapped) out.push(...mapped);
      else {
        const collapsed = raw.replace(/\s+/g, ' ');
        out.push(/[a-z]/.test(collapsed) && /[A-Z]/.test(collapsed)
          ? collapsed
          : collapsed.toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase()));
      }
    }
  }
  return [...new Set(out)];
}
// Genre row slug -> stored genre spellings that belong in it
// (legacy rows saved before normalization still count).
const GENRE_ROW_ALIASES = {
  action: ['Action', 'Action & Adventure'],
  adventure: ['Adventure', 'Action & Adventure', 'Western'],
  'science-fiction': ['Science Fiction', 'Sci-Fi & Fantasy',
    'Sci-Fi'],
  drama: ['Drama', 'War & Politics', 'Soap', 'History', 'Music'],
  comedy: ['Comedy'], crime: ['Crime', 'Mystery'],
  romance: ['Romance'], family: ['Family', 'Kids'],
  horror: ['Horror'], thriller: ['Thriller'],
  fantasy: ['Fantasy', 'Sci-Fi & Fantasy'],
  documentary: ['Documentary'],
};

const AGE_MAP = {
  g: '7+', pg: '7+', u: '7+', 'tv-y': '7+', 'tv-y7': '7+',
  'tv-y7-fv': '7+', 'tv-g': '7+', 'tv-pg': '7+', all: '7+',
  'u/a 7+': '7+', 'ua 7+': '7+', '7': '7+', '7+': '7+',
  'pg-12': '13+', 'pg-13': '13+', 'tv-14': '13+', ua: '13+',
  'u/a 13+': '13+', 'ua 13+': '13+', '12': '13+', '12a': '13+',
  '12+': '13+', '13': '13+', '13+': '13+', m: '13+',
  '15': '16+', '15+': '16+', '16': '16+', '16+': '16+',
  'u/a 16+': '16+', 'ua 16+': '16+', ma15: '16+', 'ma15+': '16+',
  r15: '16+', 'r15+': '16+',
  r: '18+', 'nc-17': '18+', 'tv-ma': '18+', a: '18+',
  '18': '18+', '18+': '18+', '19': '18+', '19+': '18+',
  r18: '18+', 'r18+': '18+', x: '18+', 'r-18': '18+',
};
function normalizeAgeRating(value, { adult = false } = {}) {
  const raw = String(value || '').trim();
  if (['7+', '13+', '16+', '18+'].includes(raw)) return raw;
  const hit = AGE_MAP[raw.toLowerCase()];
  if (hit) return hit;
  // Numeric certifications from any country (14, 15, 17...):
  // bucket by the number itself, never drop the rating.
  const num = raw.match(/(\d{1,2})/);
  if (num) {
    const n = Number(num[1]);
    if (n >= 18) return '18+';
    if (n >= 15) return '16+';
    if (n >= 12) return '13+';
    if (n >= 7) return '7+';
    if (n > 0) return '7+';
  }
  return adult ? '18+' : null;
}

const OTT_ALIASES = {
  'amazon prime video': 'Prime Video',
  'amazon video': 'Prime Video',
  'prime video': 'Prime Video',
  'disney plus': 'Disney+', 'disney+': 'Disney+',
  'disney+ hotstar': 'Hotstar', 'hotstar': 'Hotstar',
  'jiohotstar': 'Hotstar', 'jio hotstar': 'Hotstar',
  'hbo max': 'Max', max: 'Max',
  'apple tv plus': 'Apple TV+', 'apple tv+': 'Apple TV+',
  'apple tv': 'Apple TV+',
  'paramount plus': 'Paramount+', 'paramount+': 'Paramount+',
  'netflix': 'Netflix', 'hulu': 'Hulu',
  'youtube': 'YouTube', 'zee5': 'ZEE5', 'sonyliv': 'SonyLIV',
  'sony liv': 'SonyLIV', 'mx player': 'MX Player',
  'hoichoi': 'Hoichoi', 'chorki': 'Chorki', 'bongo': 'Bongo',
  'toffee': 'Toffee', 'bioscope': 'Bioscope',
  'crunchyroll': 'Crunchyroll', 'viki': 'Viki',
  'rakuten viki': 'Viki', 'iqiyi': 'iQIYI', 'wetv': 'WeTV',
  'viu': 'Viu', 'mubi': 'MUBI', 'shahid': 'Shahid',
  'osn+': 'OSN+', 'zee5 ': 'ZEE5',
};
const normalizeOtt = (list) => [...new Set(
  asList(list)
    .map((v) => {
      const raw = String(v?.provider_name || v?.name || v || '')
        .trim();
      if (!raw) return null;
      return OTT_ALIASES[raw.toLowerCase()] || raw;
    }).filter(Boolean))];

// Industry (country row family) for a title: country first,
// language fallback only when the country is empty/unknown.
// Anything else (Italy, Japan, France...) is honestly 'Other' —
// it still fills genre/dub/OTT/New rows, never a wrong country
// row. Returns the home row slug or 'other'.
const HOLLYWOOD_COUNTRIES = ['United States', 'United Kingdom',
  'Canada', 'Australia', 'New Zealand', 'Ireland'];
function industryOf(title) {
  const country = normalizeCountry(title?.country);
  const langs = normalizeLanguages(title?.languages);
  const type = String(title?.type || '').toLowerCase();
  const series = type.includes('series');
  if (country === 'Bangladesh'
      || (!country && langs.includes('Bangla')))
    return series ? 'bangla-natok' : 'bangla-cinema';
  if (country === 'India') {
    if (langs.includes('Bangla')) return 'kolkata-bangla';
    if (langs.includes('Hindi') || !langs.length)
      return 'bollywood';
    return 'other'; // Tamil/Telugu/... Indian, not Bollywood
  }
  if (country === 'South Korea'
      || (!country && langs.includes('Korean'))) return 'korean';
  if (country === 'Turkey'
      || (!country && langs.includes('Turkish'))) return 'turkish';
  if (country === 'Pakistan'
      || (!country && langs.includes('Urdu')))
    return series ? 'pakistani-drama' : 'pakistani-movies';
  if (HOLLYWOOD_COUNTRIES.includes(country)
      || (!country && langs.includes('English')))
    return 'hollywood';
  if (!country && langs.includes('Hindi')) return 'bollywood';
  return 'other';
}

// Row display name truth: a seeded/legacy row whose stored
// name is the raw slug ("kolkata-bangla", "science-fiction")
// must never reach admin/public as-is. Known slugs map to the
// locked preview names; unknown slugs humanize.
const ROW_DISPLAY_NAMES = {
  'for-you': 'For You', 'continue-watching': 'Continue Watching',
  'because-you-watched': 'Because You Watched',
  'trending-now': 'Trending Now',
  'top-10-bangladesh': 'Top 10 Bangladesh',
  'ott-platform': 'OTT Platform', upcoming: 'Upcoming',
  'upcoming-animation': 'Upcoming Animation',
  'animation-upcoming': 'Upcoming Animation',
  'bangla-cinema': 'Bangla Cinema',
  'kolkata-bangla': 'Kolkata Bangla',
  'bangla-natok': 'Bangla Natok', hollywood: 'Hollywood',
  bollywood: 'Bollywood', korean: 'Korean', turkish: 'Turkish',
  'pakistani-drama': 'Pakistani Drama',
  'pakistani-movies': 'Pakistani Movies',
  'korean-bangla-dub': 'Korean Bangla Dub',
  'hollywood-bangla-dub': 'Hollywood Bangla Dub',
  'turkish-bangla-dub': 'Turkish Bangla Dub',
  'hindi-dub': 'Hindi Dub',
  'bangla-dub-animation': 'Bangla Dub Animation',
  'hindi-dub-animation': 'Hindi Dub Animation',
  'animation-movies': 'Animation Movies',
  'animation-series': 'Animation Series',
  'science-fiction': 'Science Fiction',
};
function rowDisplayName(slug, name) {
  const s = String(slug || '').toLowerCase();
  const n = String(name || '').trim();
  // A real owner-typed name (spaces/capitals, not the slug)
  // always wins; only raw-slug names are replaced.
  if (n && n.toLowerCase() !== s && !/^[a-z0-9]+(-[a-z0-9]+)+$/.test(n))
    return n;
  if (ROW_DISPLAY_NAMES[s]) return ROW_DISPLAY_NAMES[s];
  const base = s.replace(/-animation$/, '').replace(/^animation-/, '');
  const genre = ROW_GENRES.find(
    (g) => g.toLowerCase().replace(/[^a-z0-9]+/g, '-') === base);
  if (genre) return s.includes('animation')
    ? `${genre} Animation` : genre;
  return s.split('-').filter(Boolean)
    .map((w) => w === 'ott' ? 'OTT'
      : w.charAt(0).toUpperCase() + w.slice(1)).join(' ') || n;
}

module.exports = { normalizeCountry, countryCodeOf, rowDisplayName,
  normalizeLanguage, normalizeLanguages, normalizeGenres,
  GENRE_ROW_ALIASES, ROW_GENRES, normalizeAgeRating,
  normalizeOtt, industryOf, HOLLYWOOD_COUNTRIES };
