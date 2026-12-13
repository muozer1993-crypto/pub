// Shared constants: vibe scale, importance weights, result bands, categories.
// Isomorphic (server + browser).

/** Hidden judgement a quiz owner attaches to an answer. */
export const VIBES = [
  { v: -2, key: 'deal', emoji: '⛔', label: 'kırmızı çizgi', hint: 'bunu seçen direkt eksi yazar, toplam uyum ciddi düşer', score: 0 },
  { v: -1, key: 'red', emoji: '🚩', label: 'red flag', hint: 'hoşuna gitmez', score: 0.15 },
  { v: 0, key: 'neutral', emoji: '😐', label: 'nötr', hint: 'umurunda değil', score: 0.5 },
  { v: 1, key: 'green', emoji: '💚', label: 'green flag', hint: 'hoşuna gider', score: 0.85 },
  { v: 2, key: 'ideal', emoji: '💖', label: 'tam aradığım', hint: 'tam puan', score: 1 },
  { v: 3, key: 'gold', emoji: '🌟', label: 'altın cevap', hint: 'tam puan + toplama bonus', score: 1 },
];
export const VIBE_BY_V = Object.fromEntries(VIBES.map((x) => [x.v, x]));
export const VIBE_MIN = -2;
export const VIBE_MAX = 3;

/** Hidden importance of a question and its weight in the weighted mean. */
export const IMPORTANCE = [
  { v: 0, label: 'sadece eğlence', weight: 0, hint: 'puana hiç etki etmez' },
  { v: 1, label: 'az önemli', weight: 1 },
  { v: 2, label: 'biraz önemli', weight: 2 },
  { v: 3, label: 'önemli', weight: 4 },
  { v: 4, label: 'çok önemli', weight: 7 },
  { v: 5, label: 'hayati', weight: 12 },
];
export const WEIGHTS = IMPORTANCE.map((x) => x.weight);

/** What one red line (⛔) does to the total. */
export const DEAL_MODES = {
  soft: { mult: 0.75, label: 'yumuşak', hint: 'her kırmızı çizgi toplamı %25 düşürür' },
  normal: { mult: 0.5, label: 'normal', hint: 'her kırmızı çizgi toplamı yarıya indirir' },
  brutal: { mult: 0.2, label: 'acımasız', hint: 'kırmızı çizgiye basan neredeyse sıfırlanır' },
};

export const GOLD_BONUS = 0.07; // +7 points per golden answer
export const GOLD_CAP = 0.2; // at most +20 points in total
export const TIMEOUT_SCORE = 0.25; // unanswered (time ran out) preference question
export const TIME_GRACE_MS = 2500; // network slack on timed questions

export const TIME_LIMITS = [0, 10, 15, 20, 30, 45, 60, 90, 120];

export const TYPES = {
  single: { label: 'tek seçim', icon: '◉', hint: 'bir seçenek seçer' },
  multi: { label: 'çoklu seçim', icon: '☑', hint: 'istediği kadar seçer (red flag avı)' },
  number: { label: 'sayı / aralık', icon: '↔', hint: 'boy, kilo, saat... idealine yakınlık puanlanır' },
  rank: { label: 'sıralama', icon: '⇅', hint: 'senin ideal sırana yakınlık puanlanır' },
  text: { label: 'yazılı cevap', icon: '✎', hint: 'meme, zeka, genel kültür, tuzak soru' },
};

export const CATEGORIES = {
  fizik: { label: 'fiziksel', emoji: '📏' },
  yasam: { label: 'yaşam tarzı', emoji: '🛋️' },
  yemek: { label: 'yemek & içecek', emoji: '🍳' },
  iliski: { label: 'ilişki & değerler', emoji: '💞' },
  eksi: { label: 'ekşi kültürü', emoji: '🍋' },
  muzik: { label: 'müzik', emoji: '🎧' },
  ekran: { label: 'dizi, film, oyun', emoji: '🎬' },
  meme: { label: 'meme & obscure', emoji: '🐸' },
  zeka: { label: 'zeka & trick', emoji: '🧠' },
  kultur: { label: 'genel kültür', emoji: '📚' },
};

/** Fun label for a compatibility percentage. */
export const BANDS = [
  { min: 97, label: 'tencere kapak', emoji: '💞', bkz: 'yuvarlanmış kapağını bulmuş', line: 'olm siz evlenin, düğüne bütün başlık gelir' },
  { min: 90, label: 'kafa dengi', emoji: '🔥', bkz: 'aynı anda aynı şeyi düşünmek', line: 'bu kadarı tesadüf olamaz, biri kopya çekti (çekemez, baktık)' },
  { min: 80, label: 'şükela uyum', emoji: '😍', bkz: 'şükela', line: 'mesaj kutusu seni bekler, ilk adımı kim atacak' },
  { min: 70, label: 'bi kahve içilir', emoji: '☕', bkz: 'tanışma kahvesi', line: 'potansiyel var. kahve senden, menemen kavgası sonra' },
  { min: 60, label: 'kısmetse olur', emoji: '😏', bkz: 'kısmet', line: 'olur mu olur, ama nazar değmesin diye kimseye söylemeyin' },
  { min: 50, label: 'yazı tura', emoji: '🤔', bkz: 'fifty fifty', line: 'para havada. siz de biraz havadasınız' },
  { min: 40, label: 'kanka zone', emoji: '🤝', bkz: 'friendzone', line: 'iyi arkadaş olursunuz, maça beraber gidilir' },
  { min: 30, label: 'elma ile armut', emoji: '🍐', bkz: 'elma ile armutu toplamak', line: 'ikiniz de güzel meyvesiniz ama aynı kasada durmuyorsunuz' },
  { min: 15, label: 'zorlama aşk', emoji: '😬', bkz: 'zorlama aşk', line: 'olmayınca olmuyor, zorlarsan kapı menteşesinden çıkar' },
  { min: 0, label: 'kedi köpek', emoji: '🐾', bkz: 'kedi köpek gibi', line: 'sözlük geniş, herkesin bir kapağı var. bu o kapak değil' },
];

export function band(percent) {
  const p = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  return BANDS.find((b) => p >= b.min) || BANDS[BANDS.length - 1];
}

/** OkCupid-style mutual match: geometric mean of both directions. */
export function mutualPercent(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round(Math.sqrt(Math.max(0, a) * Math.max(0, b)));
}
