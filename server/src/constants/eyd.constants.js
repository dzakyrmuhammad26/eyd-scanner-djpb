export const GENERIC_PLACE_MARKERS = new Set(['jalan', 'kabupaten', 'kecamatan', 'kelurahan', 'desa']);

export const ABBREVIATIONS_BEFORE_DOT = new Set([
  'a.n',
  'u.b',
  's.d',
  'dll',
  'dst',
  'dkk',
  'no',
  'tgl',
  'yth',
  'dr',
  'drs',
  'ir',
  'rp',
  'hal',
  'lamp',
  'kep',
  'thn',
  'bpk',
  'ibu',
  'sdr',
  'sdri',
  'prof',
  'hj',
  'h',
  'st',
  'sh',
  'se',
  'mm',
  'ak',
  'ca',
  'm.si',
  'm.ak',
  'm.ba',
  'm.sc',
  'm.kom',
  'm.pd',
  'm.hum',
  's.kom',
  's.ak',
  's.sos',
  's.ip',
  's.tp',
  's.hut',
  's.pt',
  'a.md',
  'ph.d',
  'jl',
  'jln',
]);

export const ROMAN_NUMERAL_REGEX =
  /^(?=[MDCLXVI]+$)M{0,4}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

// Bentuk terikat (bound prefixes) yang sah saat dirangkai dengan tanda hubung (mis. multi-gedung, non-aktif)
export const BOUND_HYPHEN_PREFIXES = new Set([
  'multi',
  'non',
  'sub',
  'pra',
  'pasca',
  'antar',
  'intra',
  'ekstra',
  'ultra',
  'infra',
  'semi',
  'anti',
  'pro',
  'eks',
  'swa',
  'dwi',
  'tri',
  'panca',
  'mikro',
  'makro',
  'inter',
  'trans',
  're',
  'bi',
  'e',
]);

// Bentuk terikat (bound prefixes) yang sah saat dirangkai dengan kata dasar Bahasa Indonesia (mis. nontunai, subkomponen)
export const BOUND_COMPOUND_PREFIXES = [
  'non',
  'sub',
  'pra',
  'pasca',
  'antar',
  'intra',
  'ekstra',
  'ultra',
  'infra',
  'semi',
  'anti',
  'swa',
  'dwi',
  'tri',
  'panca',
  'mikro',
  'makro',
  'multi',
  'inter',
  'trans',
];

// Gabungan kata yang ditulis serangkai saat mendapat imbuhan depan + belakang (mis. penindaklanjutan, ditatausahakan)
export const COMPOUND_AFFIX_STEMS = new Set([
  'tindaklanjut',
  'tatausaha',
  'tanggungjawab',
  'sebarluas',
  'serahterima',
  'alihfungsi',
  'tandatangan',
  'ujicoba',
  'ambilalih',
  'lipatganda',
  'jualbeli',
  'beritahu',
  'anaktiri',
  'kambinghitam',
  'hancurlebur',
  'kacaubalau',
]);

// Enklitik yang sah saat dirangkai dengan tanda hubung setelah singkatan/kata asing (mis. PPA-nya, DIPA-nya)
export const BOUND_HYPHEN_ENCLITICS = new Set(['nya', 'lah', 'kah', 'pun']);

export const ENCLITICS = ['nya', 'lah', 'kah', 'pun', 'ku', 'mu'];
export const SUFFIXES = ['', 'kan', 'an', 'i'];

/**
 * Aturan morfologi Bahasa Indonesia termasuk Peluluhan K-T-S-P:
 * - meng- / peng- + [k]onfigurasi -> mengonfigurasi / pengonfigurasian
 * - men-  / pen-  + [t]indak      -> menindak / penindakan
 * - meny- / peny- + [s]osialisasi -> menyosialisasikan / penyosialisasian
 * - mem-  / pem-  + [p]ublikasi   -> memublikasikan / pemublikasian
 * - menge-/ penge-+ kata 1 suku   -> mengecek / pengesahan
 * - ketidak-...-an                -> ketidakhadiran / ketidakpastian
 */
export const PREFIX_RULES = [
  { prefix: 'ketidak', restore: [''], minRoot: 3, requiredSuffix: 'an' },
  { prefix: 'menge', restore: [''], minRoot: 3, maxRoot: 4 },
  { prefix: 'penge', restore: [''], minRoot: 3, maxRoot: 4 },
  { prefix: 'meng', restore: ['', 'k', 'g', 'h'], minRoot: 6, enforceKtsp: true },
  { prefix: 'peng', restore: ['', 'k', 'g', 'h'], minRoot: 6, enforceKtsp: true },
  { prefix: 'meny', restore: ['s'], minRoot: 6 },
  { prefix: 'peny', restore: ['s'], minRoot: 6 },
  { prefix: 'mem', restore: ['', 'p'], minRoot: 6, enforceKtsp: true },
  { prefix: 'pem', restore: ['', 'p'], minRoot: 6, enforceKtsp: true },
  { prefix: 'men', restore: ['', 't'], minRoot: 6, enforceKtsp: true },
  { prefix: 'pen', restore: ['', 't'], minRoot: 6, enforceKtsp: true },
  { prefix: 'me', restore: [''], minRoot: 6 },
  { prefix: 'pe', restore: [''], minRoot: 6 },
  { prefix: 'diper', restore: [''], minRoot: 5 },
  { prefix: 'memper', restore: [''], minRoot: 5 },
  { prefix: 'keber', restore: [''], minRoot: 5, requiredSuffix: 'an' },
  { prefix: 'keter', restore: [''], minRoot: 5, requiredSuffix: 'an' },
  { prefix: 'ber', restore: [''], minRoot: 6 },
  { prefix: 'ter', restore: [''], minRoot: 6 },
  { prefix: 'per', restore: [''], minRoot: 6, requiredSuffix: 'an' },
  { prefix: 'se', restore: [''], minRoot: 7 },
  // Konfiks ke-...-an wajib berakhiran -an (mencegah "kerana" lolos sebagai ke+rana)
  { prefix: 'ke', restore: [''], minRoot: 5, requiredSuffix: 'an' },
];
