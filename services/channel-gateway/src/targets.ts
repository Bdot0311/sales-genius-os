/** A phone already in international form ("+…" or "00…"). Others need the identity row ingest creates. */
export function normalizeDigits(raw: string | null, _country: string | null): string | null {
  if (!raw) return null;
  const s = raw.trim();
  let digits = s.replace(/\D/g, "");
  if (s.startsWith("00")) digits = digits.slice(2);
  else if (!s.startsWith("+")) {
    // A 10-digit North American number with no country code.
    if (digits.length === 10 && (!_country || /^(us|usa|united states|ca|canada)$/i.test(_country))) digits = `1${digits}`;
    else return null;
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function slugFrom(url: string | null): string | null {
  const m = url?.match(/linkedin\.com\/in\/([^/?#\s]+)/i);
  if (!m) return null;
  try { return decodeURIComponent(m[1]).toLowerCase(); } catch { return m[1].toLowerCase(); }
}
