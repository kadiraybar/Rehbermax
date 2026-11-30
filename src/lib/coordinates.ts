/**
 * KONUM KOORDİNATLARI — saf yardımcılar.
 *
 * Tek kural: geçerli bir konum için İKİ değer birlikte bulunmalıdır.
 * Eksik/aralık dışı değerler `null` döner; mevcut kayıtların koordinatsız
 * olması hiçbir akışta hata üretmez.
 */

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export function isValidLatitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLongitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -180 && value <= 180;
}

/** İki değer de geçerliyse normalize edilmiş konum, aksi halde null. */
export function normalizeCoordinates(
  latitude: unknown,
  longitude: unknown,
): Coordinates | null {
  if (!isValidLatitude(latitude) || !isValidLongitude(longitude)) return null;
  return { latitude, longitude };
}

/** Google Maps yol tarifi hedefi: koordinat varsa metin tahmini kullanılmaz. */
export function googleDirectionsUrl(coords: Coordinates): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${coords.latitude},${coords.longitude}`;
}

export function formatCoordinates(coords: Coordinates, digits = 6): string {
  return `${coords.latitude.toFixed(digits)}, ${coords.longitude.toFixed(digits)}`;
}

/** İki nokta arasındaki büyük daire mesafesi (km) — haversine. */
export function distanceKm(a: Coordinates, b: Coordinates): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Mesafeyi insan-okur biçime çevirir: 850 m / 1,2 km / 24 km. */
export function formatDistanceKm(km: number): string {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  const value = km < 10 ? km.toFixed(1).replace(".", ",") : String(Math.round(km));
  return `${value} km`;
}


/** PostgREST double precision değeri sayı ya da sayısal metin olabilir. */
export function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}
