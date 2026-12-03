/**
 * Tanggal bisnis disimpan sebagai ISO "YYYY-MM-DD" dan "hari ini" dihitung di WIB (PRD bagian 8),
 * supaya status polis dan jatuh tempo tidak bergeser saat server berjalan di UTC.
 */

export const APP_TIME_ZONE = "Asia/Jakarta"

/** Tanggal hari ini di WIB, format "YYYY-MM-DD". */
export function todayIso(now: Date = new Date()) {
  // en-CA menghasilkan format YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now)
}

/**
 * Tanggal WIB "YYYY-MM-DD" dari timestamp. WIB selalu UTC+7, jadi tanpa Intl yang lambat untuk
 * ribuan baris.
 */
export function wibDate(d: Date) {
  return new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10)
}

/** Nomor hari sejak epoch untuk tanggal ISO, bebas zona waktu. */
function dayNumber(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/** Selisih hari dari `from` ke `to` (positif bila `to` di masa depan). */
export function daysBetween(from: string, to: string) {
  return dayNumber(to) - dayNumber(from)
}

export function addDays(iso: string, days: number) {
  const date = new Date((dayNumber(iso) + days) * 86_400_000)
  return date.toISOString().slice(0, 10)
}

/** Tambah bulan kalender, dipakai untuk default periode satu tahun. */
export function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  const date = new Date(Date.UTC(y, m - 1 + months, d))
  return date.toISOString().slice(0, 10)
}

/** Bagian tahun dan bulan (1-12) dari tanggal ISO, untuk penomoran dokumen. */
export function yearMonth(iso: string) {
  const [y, m] = iso.slice(0, 10).split("-").map(Number)
  return { year: y, month: m }
}
