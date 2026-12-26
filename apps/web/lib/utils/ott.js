/* OTT platform wordmark styles — ONE map shared by the OTT page
   tiles and the detail popup platform logo chips, so a platform
   looks the same everywhere. [wordmark, colour, tile gradient].
   Unknown platforms fall back to their real name, never a
   made-up logo. */
export const OTT_STYLE = {
  netflix: ['NETFLIX', '#e50914', 'linear-gradient(135deg,#2b0508,#570a10 55%,#12040a)'],
  'prime video': ['prime video', '#7fd4ff', 'linear-gradient(135deg,#04121f,#0a2a44 55%,#030a12)'],
  chorki: ['Chorki', '#ffd23f', 'linear-gradient(135deg,#1f1804,#443a0a 55%,#120e03)'],
  hoichoi: ['hoichoi', '#ff4d6d', 'linear-gradient(135deg,#22050d,#4d0d1f 55%,#140309)'],
  bongo: ['BONGO', '#3ddc97', 'linear-gradient(135deg,#04201a,#0a4436 55%,#03120e)'],
  'disney+': ['Disney+', '#cfe6ff', 'linear-gradient(135deg,#050a24,#0d1d57 55%,#030612)'],
  'hbo max': ['MAX', '#9a7bff', 'linear-gradient(135deg,#12052b,#2a0d57 55%,#080312)'],
  max: ['MAX', '#9a7bff', 'linear-gradient(135deg,#12052b,#2a0d57 55%,#080312)'],
  zee5: ['ZEE5', '#ff8a3d', 'linear-gradient(135deg,#241004,#572a0d 55%,#140903)'],
  sonyliv: ['Sony LIV', '#4cc9f0', 'linear-gradient(135deg,#04141f,#0a3244 55%,#030d12)'],
  'apple tv+': ['Apple TV+', '#f5f5f3', 'linear-gradient(135deg,#101013,#26262c 55%,#0a0a0c)'],
  binge: ['Binge', '#ff5c8a', 'linear-gradient(135deg,#220511,#4d0d26 55%,#14030a)'],
  toffee: ['Toffee', '#ffb224', 'linear-gradient(135deg,#211503,#47300a 55%,#130c02)'],
};

export function ottStyle(name) {
  return OTT_STYLE[String(name || '').trim().toLowerCase()] || null;
}
