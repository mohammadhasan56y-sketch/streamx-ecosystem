// Add Content pick-lists, exactly as the locked admin preview
// (OTT 75 / genre 49 collapsed lists, rows per type). Owner-editable
// lists (collections) are added through the API, not by editing here.
export const GENRES = ['Action','Adventure','Animation','Biography','Comedy','Crime','Documentary','Drama','Family','Fantasy','History','Horror','Music','Musical','Mystery','Romance','Science Fiction','Sport','Thriller','War','Western','Action Comedy','Action Thriller','Black Comedy','Coming of Age','Courtroom','Dark Comedy','Disaster','Epic','Espionage','Film Noir','Gangster','Heist','Horror Comedy','Kids','Legal','Martial Arts','Melodrama','Monster','Period','Political','Psychological','Religious','Romantic Comedy','Satire','Slapstick','Social','Superhero','Survival'];
export const OTT = ['Netflix','Amazon Prime Video','Disney+','Hotstar','HBO Max','Apple TV+','Hulu','Paramount+','Peacock','YouTube','Chorki','Hoichoi','Bongo','Bioscope','Toffee','Addatimes','KLick','Fridaay','Deepto Play','Binge','ZEE5','SonyLIV','Voot','Alt Balaji','MX Player','JioCinema','Discovery+','BBC iPlayer','ITVX','Channel 4','Crunchyroll','Funimation','Hidive','Shahid','OSN+','StarzPlay','TOD','beIN','Viu','Iflix','Hooq','CatchPlay','Now TV','Stan','Binge AU','Paramount AU','Hayu','Shudder','Mubi','Criterion Channel','BritBox','Acorn TV','AMC+','Showtime','Starz','Epix','MGM+','Lionsgate Play','BookMyShow Stream','Myplex','ManoramaMAX','Sun NXT','aha','ETV Win','Simply South','Chaupal','Stage','ULLU','Prime Flix','Voovi','Hotshots','Fliz Movies','MovieSaints','Planet Marathi','DocuBay'];
// Every language the owner may pick, main ones first (Malayalam
// included), then the rest A-Z — Language and Dub are BOTH
// multiple-select chip pickers with search, so a title can
// carry several languages at once. Auto-fill values outside
// this list still show as AUTO-FILLED chips (MultiSelect).
export const LANGS = ['Bangla','English','Hindi','Urdu','Korean','Turkish','Tamil','Telugu','Malayalam','Kannada','Marathi','Punjabi','Arabic','Spanish','French','Japanese','Chinese','Thai','Indonesian','Persian','Italian','German','Portuguese','Russian','Vietnamese','Nepali','Sinhala','Malay','Burmese','Khmer','Pashto','Kurdish','Azerbaijani','Georgian','Armenian','Tagalog','Hebrew','Polish','Dutch','Swedish','Danish','Norwegian','Finnish','Greek','Hungarian','Romanian','Ukrainian','Czech','Serbian','Croatian','Bulgarian','Slovak','Slovenian','Lithuanian','Latvian','Estonian','Albanian','Macedonian','Bosnian','Mongolian','Kazakh','Uzbek','Tajik','Kyrgyz','Turkmen','Amharic','Swahili','Hausa','Yoruba','Igbo','Somali','Assamese','Odia','Gujarati','Bhojpuri','Rajasthani','Haryanvi','Maithili','Sanskrit','Tibetan','Lao','Javanese','Sundanese','Catalan','Basque','Galician','Irish','Welsh','Icelandic','Maltese','Luxembourgish','Belarusian','Yiddish','Latin'];
export const SPECIAL = ['All Marvel','DC','Eid Special','Dubbed','Kids','Award Winner',"Director's Cut",'4K','StreamX Pick'];
export const COLLECTIONS = ['MCU','Spider-Man','Baahubali','Dune','Ramayana'];
export const QUALITIES = ['1080p','720p','480p','360p'];
// Every country (ISO names), the owner's main ones first — an
// Italian title must find "Italy", never fall into a blank select.
// 'Other' stays last for anything the API invents; the original
// name is kept beside it (see normalizeCountry + DetailsCard).
export const COUNTRIES = ['Bangladesh','India','United States','United Kingdom','South Korea','Turkey','Pakistan','Japan','China','France','Spain','Italy','Germany','Canada','Australia','Afghanistan','Albania','Algeria','Andorra','Angola','Argentina','Armenia','Austria','Azerbaijan','Bahamas','Bahrain','Barbados','Belarus','Belgium','Belize','Benin','Bhutan','Bolivia','Bosnia and Herzegovina','Botswana','Brazil','Brunei','Bulgaria','Burkina Faso','Burundi','Cambodia','Cameroon','Cape Verde','Central African Republic','Chad','Chile','Colombia','Comoros','Congo','Costa Rica','Croatia','Cuba','Cyprus','Czech Republic','Denmark','Djibouti','Dominican Republic','Ecuador','Egypt','El Salvador','Equatorial Guinea','Eritrea','Estonia','Eswatini','Ethiopia','Fiji','Finland','Gabon','Gambia','Georgia','Ghana','Greece','Grenada','Guatemala','Guinea','Guinea-Bissau','Guyana','Haiti','Honduras','Hong Kong','Hungary','Iceland','Indonesia','Iran','Iraq','Ireland','Israel','Ivory Coast','Jamaica','Jordan','Kazakhstan','Kenya','Kosovo','Kuwait','Kyrgyzstan','Laos','Latvia','Lebanon','Lesotho','Liberia','Libya','Liechtenstein','Lithuania','Luxembourg','Madagascar','Malawi','Malaysia','Maldives','Mali','Malta','Mauritania','Mauritius','Mexico','Moldova','Monaco','Mongolia','Montenegro','Morocco','Mozambique','Myanmar','Namibia','Nepal','Netherlands','New Zealand','Nicaragua','Niger','Nigeria','North Korea','North Macedonia','Norway','Oman','Palestine','Panama','Papua New Guinea','Paraguay','Peru','Philippines','Poland','Portugal','Qatar','Romania','Russia','Rwanda','Saudi Arabia','Senegal','Serbia','Seychelles','Sierra Leone','Singapore','Slovakia','Slovenia','Somalia','South Africa','South Sudan','Sri Lanka','Sudan','Suriname','Sweden','Switzerland','Syria','Taiwan','Tajikistan','Tanzania','Thailand','Timor-Leste','Togo','Trinidad and Tobago','Tunisia','Turkmenistan','Uganda','Ukraine','United Arab Emirates','Uruguay','Uzbekistan','Vanuatu','Venezuela','Vietnam','Yemen','Zambia','Zimbabwe','Other'];

// What TMDB/OMDb actually send -> the name in the list above.
// Codes (IT, US…), native names (Italia) and long forms all map;
// anything still unknown becomes 'Other' WITH the original kept,
// never a blank country.
const COUNTRY_ALIASES = {
  it: 'Italy', italia: 'Italy', us: 'United States', usa: 'United States',
  'united states of america': 'United States', america: 'United States',
  gb: 'United Kingdom', uk: 'United Kingdom', england: 'United Kingdom',
  'great britain': 'United Kingdom', kr: 'South Korea', korea: 'South Korea',
  'republic of korea': 'South Korea', tr: 'Turkey', turkiye: 'Turkey',
  'türkiye': 'Turkey', bd: 'Bangladesh', in: 'India', pk: 'Pakistan',
  jp: 'Japan', cn: 'China', fr: 'France', es: 'Spain', de: 'Germany',
  deutschland: 'Germany', ca: 'Canada', au: 'Australia', ru: 'Russia',
  'russian federation': 'Russia', ir: 'Iran', ae: 'United Arab Emirates',
  uae: 'United Arab Emirates', cz: 'Czech Republic', czechia: 'Czech Republic',
  nl: 'Netherlands', holland: 'Netherlands', vn: 'Vietnam', 'viet nam': 'Vietnam',
  mm: 'Myanmar', burma: 'Myanmar', lk: 'Sri Lanka', np: 'Nepal',
  id: 'Indonesia', th: 'Thailand', my: 'Malaysia', ph: 'Philippines',
  eg: 'Egypt', ng: 'Nigeria', za: 'South Africa', br: 'Brazil',
  mx: 'Mexico', ar: 'Argentina', se: 'Sweden', no: 'Norway', dk: 'Denmark',
  fi: 'Finland', pl: 'Poland', pt: 'Portugal', gr: 'Greece', ua: 'Ukraine',
  iq: 'Iraq', af: 'Afghanistan', sa: 'Saudi Arabia', qa: 'Qatar',
  kw: 'Kuwait', om: 'Oman', jo: 'Jordan', lb: 'Lebanon', sy: 'Syria',
  ye: 'Yemen', ps: 'Palestine', il: 'Israel', tw: 'Taiwan', hk: 'Hong Kong',
  sg: 'Singapore', nz: 'New Zealand', ie: 'Ireland', ch: 'Switzerland',
  at: 'Austria', be: 'Belgium', hu: 'Hungary', ro: 'Romania', bg: 'Bulgaria',
  hr: 'Croatia', rs: 'Serbia', sk: 'Slovakia', si: 'Slovenia',
  'bosnia': 'Bosnia and Herzegovina', 'north macedonia': 'North Macedonia',
  macedonia: 'North Macedonia', kp: 'North Korea',
  "korea, north": 'North Korea', "korea, south": 'South Korea',
  'ivory coast': 'Ivory Coast', "côte d'ivoire": 'Ivory Coast',
  laos: 'Laos', "lao people's democratic republic": 'Laos',
  moldova: 'Moldova', 'republic of moldova': 'Moldova',
  czechia: 'Czech Republic', 'cabo verde': 'Cape Verde',
  'timor-leste': 'Timor-Leste', 'east timor': 'Timor-Leste',
  eswatini: 'Eswatini', swaziland: 'Eswatini',
  tanzania: 'Tanzania', 'united republic of tanzania': 'Tanzania',
  venezuela: 'Venezuela', bolivia: 'Bolivia', 'plurinational state of bolivia': 'Bolivia',
};
export function normalizeCountry(raw) {
  // Accept every shape auto-fill sends: 'Italy', 'IT',
  // ['IT'], [{iso_3166_1:'IT',name:'Italy'}], {name:'Italy'}.
  let input = raw;
  if (Array.isArray(input)) input = input[0];
  if (input && typeof input === 'object')
    input = input.name || input.iso_3166_1 || input.code || '';
  const v = String(input || '').trim();
  if (!v) return { country: '', other: '' };
  const hit = COUNTRIES.find(c => c.toLowerCase() === v.toLowerCase());
  if (hit) return { country: hit, other: '' };
  const alias = COUNTRY_ALIASES[v.toLowerCase()];
  if (alias) return { country: alias, other: '' };
  return { country: 'Other', other: v };
}

// TMDB genre names -> the locked 49. Unmapped genres are NOT
// dropped: the caller keeps them as custom selected chips so the
// owner sees exactly what auto-fill brought (MultiSelect renders them).
const GENRE_ALIASES = {
  'sci-fi': 'Science Fiction', 'science-fiction': 'Science Fiction',
  scifi: 'Science Fiction',
  'war & politics': 'War', kids: 'Kids', children: 'Kids',
  'tv movie': 'Drama', soap: 'Melodrama', talk: 'Documentary',
  news: 'Documentary', reality: 'Documentary', 'game show': 'Documentary',
};
// TMDB compound TV genres split into BOTH real genres —
// 'Action & Adventure' ticking only Action lost Adventure.
const GENRE_SPLITS = {
  'action & adventure': ['Action', 'Adventure'],
  'sci-fi & fantasy': ['Science Fiction', 'Fantasy'],
};
// One list-shape truth for every picker map: array, comma
// string, or TMDB objects ({name}/{english_name}/{iso_639_1})
// all become plain strings. A bare string used to iterate
// character by character and lose the value.
const asNames = list => {
  const items = Array.isArray(list) ? list
    : typeof list === 'string' ? list.split(',')
    : list && typeof list === 'object' ? [list] : [];
  return items.map(x => String(
    x && typeof x === 'object'
      ? (x.name || x.english_name || x.iso_639_1 || x.provider_name || '')
      : (x || '')).trim()).filter(Boolean);
};
export function mapGenres(list) {
  const out = [];
  for (const v of asNames(list)) {
    const hits = GENRE_SPLITS[v.toLowerCase()]
      || [GENRES.find(x => x.toLowerCase() === v.toLowerCase())
        || GENRE_ALIASES[v.toLowerCase()] || v];
    for (const hit of hits) if (!out.includes(hit)) out.push(hit);
  }
  return out;
}
const OTT_ALIASES = {
  'prime video': 'Amazon Prime Video', 'amazon video': 'Amazon Prime Video',
  max: 'HBO Max', 'disney plus': 'Disney+', hotstar: 'Hotstar',
  'disney+ hotstar': 'Hotstar', 'apple tv': 'Apple TV+',
  'paramount plus': 'Paramount+', 'zee5': 'ZEE5', 'sony liv': 'SonyLIV',
  'mx player': 'MX Player', 'jio cinema': 'JioCinema',
  'discovery plus': 'Discovery+', 'youtube premium': 'YouTube',
  'chorki': 'Chorki', 'hoichoi': 'Hoichoi', 'bongo': 'Bongo',
};
export function mapOtt(list) {
  const out = [];
  for (const v of asNames(list)) {
    const hit = OTT.find(x => x.toLowerCase() === v.toLowerCase())
      || OTT_ALIASES[v.toLowerCase()] || v;
    if (!out.includes(hit)) out.push(hit);
  }
  return out;
}
const LANG_ALIASES = {
  bn: 'Bangla', en: 'English', hi: 'Hindi', ur: 'Urdu',
  ko: 'Korean', tr: 'Turkish', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam',
  kn: 'Kannada', mr: 'Marathi', pa: 'Punjabi', ar: 'Arabic', es: 'Spanish',
  fr: 'French', ja: 'Japanese', zh: 'Chinese', mandarin: 'Chinese',
  cantonese: 'Chinese', th: 'Thai', id: 'Indonesian', fa: 'Persian',
  farsi: 'Persian', italian: 'Italian', it: 'Italian', german: 'German', de: 'German',
  portuguese: 'Portuguese', pt: 'Portuguese', russian: 'Russian',
  ru: 'Russian', vietnamese: 'Vietnamese', vi: 'Vietnamese',
  ne: 'Nepali', si: 'Sinhala', ms: 'Malay', my: 'Burmese',
  km: 'Khmer', ps: 'Pashto', ku: 'Kurdish', az: 'Azerbaijani',
  ka: 'Georgian', hy: 'Armenian', tl: 'Tagalog', filipino: 'Tagalog',
  he: 'Hebrew', pl: 'Polish', nl: 'Dutch', sv: 'Swedish',
  da: 'Danish', no: 'Norwegian', nb: 'Norwegian', fi: 'Finnish',
  el: 'Greek', hu: 'Hungarian', ro: 'Romanian', uk: 'Ukrainian',
  cs: 'Czech', sr: 'Serbian', hr: 'Croatian', bg: 'Bulgarian',
  sk: 'Slovak', sl: 'Slovenian', lt: 'Lithuanian', lv: 'Latvian',
  et: 'Estonian', sq: 'Albanian', mk: 'Macedonian', bs: 'Bosnian',
  mn: 'Mongolian', kk: 'Kazakh', uz: 'Uzbek', tg: 'Tajik',
  ky: 'Kyrgyz', tk: 'Turkmen', am: 'Amharic', sw: 'Swahili',
  ha: 'Hausa', yo: 'Yoruba', ig: 'Igbo', so: 'Somali',
  as: 'Assamese', or: 'Odia', gu: 'Gujarati', sa: 'Sanskrit',
  bo: 'Tibetan', lo: 'Lao', jv: 'Javanese', su: 'Sundanese',
  ca: 'Catalan', eu: 'Basque', gl: 'Galician', ga: 'Irish',
  cy: 'Welsh', is: 'Icelandic', mt: 'Maltese', lb: 'Luxembourgish',
  be: 'Belarusian', yi: 'Yiddish', la: 'Latin', bengali: 'Bangla',
};
export function mapLangs(list) {
  const out = [];
  for (const v of asNames(list)) {
    const hit = LANGS.find(x => x.toLowerCase() === v.toLowerCase())
      || LANG_ALIASES[v.toLowerCase()] || v;
    if (!out.includes(hit)) out.push(hit);
  }
  return out;
}
// Certification from TMDB/OMDb (PG-13, TV-MA, R…) -> locked
// 7+/13+/16+/18+. Unknown stays empty for the owner to pick —
// never guessed.
export function normalizeAge(raw) {
  const v = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!v) return '';
  if (['7+', '13+', '16+', '18+'].includes(v)) return v;
  if (['G', 'TV-G', 'TV-Y', 'TV-Y7', 'U', 'PG', 'TV-PG', '7', '6+', '0+'].includes(v)) return '7+';
  if (['PG-13', 'TV-14', '12', '12A', '13', 'UA', 'U/A'].includes(v)) return '13+';
  if (['16', '15', 'TV-16'].includes(v)) return '16+';
  if (['R', 'NC-17', 'TV-MA', '18', 'A', 'X', 'NR-18'].includes(v)) return '18+';
  return '';
}
// No "New on StreamX" / "New Animation" row anymore (owner
// v1.0.25) — new titles surface through Trending/genre/industry
// rows. Trending stays a manual/system row here, but it is
// NEVER auto-detected in Add Content (it comes from views).
export const ROWS_BY_TYPE = {
  Movie: [['Top', ['Trending Now','OTT Platform','Upcoming']],
    ['Country & Industry', ['Bangla Cinema','Kolkata Bangla','Hollywood','Bollywood','Korean','Turkish','Pakistani Movies']],
    ['Dub', ['Korean Bangla Dub','Hollywood Bangla Dub','Turkish Bangla Dub','Hindi Dub']],
    ['Genre', ['Action','Drama','Comedy','Crime','Romance','Family','Horror','Science Fiction','Adventure','Thriller','Fantasy','Documentary']],
    ['Special', SPECIAL]],
  Series: [['Top', ['Trending Now','OTT Platform','Upcoming']],
    ['Country & Industry', ['Bangla Natok','Hollywood','Bollywood','Korean','Turkish','Pakistani Drama']],
    ['Dub', ['Korean Bangla Dub','Hollywood Bangla Dub','Turkish Bangla Dub','Hindi Dub']],
    ['Genre', ['Action','Drama','Comedy','Crime','Romance','Family','Horror','Science Fiction','Adventure','Thriller','Fantasy','Documentary']],
    ['Special', SPECIAL]],
  Animation: [['Top', ['Animation Movies','Animation Series','Trending Now','Upcoming']],
    ['Dub', ['Bangla Dub Animation','Hindi Dub']],
    ['Genre', ['Action','Adventure','Comedy','Family','Fantasy','Science Fiction','Thriller','Documentary']],
    ['Special', SPECIAL]],
};

// ── Auto row detect (Add Content) ─────────────────────────────
// Reads ONLY real title facts: type/animKind, genre, original
// + audio language, country, OTT platform, dub language,
// special category and release date. It never invents a row:
//   · Trending Now is NOT auto — the system fills it from views.
//   · Rating never creates a row (no invented "Top Rated").
//   · There is no New row anymore.
// Industry is country-first where language alone would lie:
// an English-language Indian film is not Hollywood, a US film
// is Hollywood whatever its language, Bollywood is India +
// Hindi only, Urdu alone does not make a title Pakistani when
// the country says India. Bangla splits by type/country:
// Bangladesh movie = Bangla Cinema, India Bangla movie =
// Kolkata Bangla, Bangla series = Bangla Natok.
// Dub rows: Bangla dub exists only for Korean / Hollywood /
// Turkish (plus Bangla Dub Animation inside Animation); Hindi
// Dub never when the original language is already Hindi.
export function detectAutoRows({
  type = 'Movie', animKind = '', langs = [], genres = [],
  ott = [], dubs = [], country = '', countryOther = '',
  original = '', rating = '', special = [], releaseDate = '',
} = {}) {
  void rating; // rating is read by the caller, never a row here
  const rawType = String(type || 'Movie').toLowerCase();
  const isAnim = rawType.startsWith('animation');
  const isSeries = rawType === 'series'
    || rawType === 'animation_series'
    || (isAnim && /series/i.test(String(animKind || '')));
  const kind = isAnim ? 'Animation' : isSeries ? 'Series' : 'Movie';
  const audio = mapLangs(langs);
  const orig = mapLangs([original].filter(Boolean))[0] || '';
  // Original language decides industry; audio is only the
  // fallback when the original is unknown (a Bangla-dubbed
  // Korean title must not become Bangla Cinema from its audio).
  const mainLang = orig || audio[0] || '';
  const homeHit = normalizeCountry(country).country;
  const home = homeHit === 'Other' && countryOther
    ? normalizeCountry(countryOther).country : homeHit;
  const dubSet = new Set(mapLangs(dubs));
  // A Bangla/Hindi audio track on a title whose original is a
  // different language IS a dub track, even when the dub picker
  // was left empty.
  for (const l of audio) {
    if ((l === 'Bangla' || l === 'Hindi') && orig && l !== orig) {
      dubSet.add(l);
    }
  }

  const industry = [];
  if (!isAnim) {
    if (mainLang === 'Bangla') {
      if (isSeries) industry.push('Bangla Natok');
      else if (home === 'India') industry.push('Kolkata Bangla');
      else industry.push('Bangla Cinema');
    }
    const hollywood = home === 'United States'
      || (!home && mainLang === 'English')
      || (['United Kingdom', 'Canada', 'Australia',
        'New Zealand', 'Ireland'].includes(home)
        && mainLang === 'English');
    if (hollywood) industry.push('Hollywood');
    if (home === 'India' && mainLang === 'Hindi') {
      industry.push('Bollywood');
    }
    if (home === 'South Korea' || mainLang === 'Korean') {
      industry.push('Korean');
    }
    if (home === 'Turkey' || mainLang === 'Turkish') {
      industry.push('Turkish');
    }
    if (home === 'Pakistan' || (!home && mainLang === 'Urdu')) {
      industry.push(isSeries ? 'Pakistani Drama' : 'Pakistani Movies');
    }
  }

  const dubRows = [];
  if (dubSet.has('Bangla') && orig !== 'Bangla') {
    if (isAnim) dubRows.push('Bangla Dub Animation');
    else {
      for (const base of ['Korean', 'Hollywood', 'Turkish']) {
        if (industry.includes(base)) dubRows.push(`${base} Bangla Dub`);
      }
    }
  }
  if (dubSet.has('Hindi') && orig !== 'Hindi'
      && !industry.includes('Bollywood')) {
    dubRows.push('Hindi Dub');
  }

  const genreRowsAllowed = (ROWS_BY_TYPE[kind]
    .find(([group]) => group === 'Genre') || [, []])[1];
  const genreRows = mapGenres(genres)
    .filter(g => genreRowsAllowed.includes(g));
  const specialRows = asNames(special)
    .filter(s => SPECIAL.includes(s));

  const release = releaseDate instanceof Date
    ? releaseDate.toLocaleDateString('en-CA')
    : String(releaseDate || '').slice(0, 10);
  const upcoming = !!release
    && release > new Date().toLocaleDateString('en-CA');

  const out = [];
  const add = rows => {
    for (const r of rows) if (r && !out.includes(r)) out.push(r);
  };
  // Priority order (owner v1.0.49): the FIRST row is the
  // title's primary home-scroll row — Bangla/Kolkata/
  // Bollywood/industry first, then dub, genre, special, and
  // the mixed OTT row last. Trending (views, 15 days) claims
  // ahead of all of these while it lasts, then the title
  // falls back to this primary row automatically.
  if (upcoming) add(['Upcoming']);
  if (isAnim) {
    add([isSeries ? 'Animation Series' : 'Animation Movies']);
  }
  // Bangla-dubbed Korean/Hollywood/Turkish titles live in
  // their dub row, not the country row (computed country
  // rows exclude Bangla dub) — never both.
  const dubBases = dubRows.filter(r => r.endsWith(' Bangla Dub'))
    .map(r => r.replace(/ Bangla Dub$/, ''));
  add(industry.filter(r => !dubBases.includes(r)));
  add(dubRows);
  add(genreRows);
  add(specialRows);
  if (!isAnim && asNames(ott).length) add(['OTT Platform']);
  return out;
}

// ── Trailer link safety ───────────────────────────────────────
// Only a real YouTube video id (strict charset, known hosts)
// becomes an embed preview; any other trailer value is shown
// as a plain click link only when it is a valid http(s) URL.
// javascript:/data: values never reach an href or iframe.
export function youtubeIdOf(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { return ''; }
  const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, '');
  let id = '';
  if (host === 'youtu.be') id = u.pathname.split('/')[1] || '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.searchParams.get('v')
      || (u.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/) || [])[1]
      || '';
  }
  return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : '';
}
export function trailerEmbedUrl(url) {
  const id = youtubeIdOf(url);
  return id ? `https://www.youtube-nocookie.com/embed/${id}` : '';
}
export function safeTrailerLink(url) {
  const v = String(url || '').trim();
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:')
      ? u.href : '';
  } catch { return ''; }
}
