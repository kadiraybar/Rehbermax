import { normalizeSearch } from "./slug";

/**
 * ARAMA ALAKA DÜZEYİ — saf yardımcılar.
 *
 * Kurallar:
 *  - Türkçe karakterler normalize edilir (ık/ş/ğ/ü/ö/ç) — `slug.ts` tek kaynak.
 *  - Sorgu kelimelere ayrılır; her kelime firmanın en az bir alanında geçmeli.
 *  - Kısa kelimelerde (≤3) tolerans yok; 4-6 harfte 1, 7+ harfte 2 harf hata
 *    payı tanınır. Tolerans kelimenin aynı uzunluktaki önekiyle karşılaştırılır:
 *    böylece Türkçe ek ve ünsüz yumuşaması da yakalanır
 *    ("kasap" → "kasabı", "restoran" → "restorant").
 *  - Sıralama puanı: ad eşleşmesi kategori/ilçe/açıklamadan üstündür.
 */

export interface SearchFields {
  name: string;
  category?: string;
  district?: string;
  description?: string;
}

/** Sınırlı Levenshtein mesafesi; sınır aşılırsa erken döner. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = new Array<number>(b.length + 1);
  const next = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    next[0] = i;
    let rowMin = next[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + cost);
      if (next[j] < rowMin) rowMin = next[j];
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = next[j];
  }
  return prev[b.length];
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** Bir sorgu kelimesi, hedef kelime(ler)den biriyle eşleşiyor mu? */
function tokenMatches(token: string, haystack: string): boolean {
  if (!haystack) return false;
  if (haystack.includes(token)) return true;
  if (token.length < 4) return false;
  const limit = token.length >= 7 ? 2 : 1;
  for (const word of words(haystack)) {
    if (word.startsWith(token)) return true;
    // Ek/yumuşama toleransı: kelimenin sorguyla aynı uzunluktaki öneki
    // ("kasap" ↔ "kasabı") veya bir harf uzunu.
    for (let extra = 0; extra <= 1; extra++) {
      const len = token.length + extra;
      if (len > word.length) break;
      if (editDistance(token, word.slice(0, len), limit) <= limit) return true;
    }
    if (editDistance(token, word, limit) <= limit) return true;
  }
  return false;
}

/**
 * Firma için arama puanı; sorgunun hiçbir kelimesi eşleşmiyorsa `null`.
 * Boş sorgu 0 döner (filtre yok).
 */
export function searchScore(fields: SearchFields, rawQuery: string): number | null {
  const query = normalizeSearch(rawQuery).replace(/\s+/g, " ").trim();
  if (!query) return 0;

  const name = normalizeSearch(fields.name);
  const nameWords = words(name);
  const category = normalizeSearch(fields.category ?? "");
  const district = normalizeSearch(fields.district ?? "");
  const description = normalizeSearch(fields.description ?? "");
  const tokens = query.split(" ");

  let score = 0;
  for (const token of tokens) {
    let best = 0;
    if (name === token) best = 120;
    else if (name.startsWith(token)) best = 90;
    else if (nameWords.some((word) => word.startsWith(token))) best = 70;
    else if (nameWords.some((word) => tokenMatches(token, word))) best = 55;
    else if (name.includes(token)) best = 50;
    else if (tokenMatches(token, category)) best = 35;
    else if (tokenMatches(token, district)) best = 25;
    else if (tokenMatches(token, description)) best = 10;

    if (!best) return null;
    score += best;
  }

  // Tam ifade ad içinde geçiyorsa ek bonus (ör. "inci sac").
  if (name.includes(query)) score += 30;
  return score;
}
