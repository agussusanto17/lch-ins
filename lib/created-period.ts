/**
 * Filter bulan dan tahun dibuat di Policy Database (Agus, 3 Desember 2026), dari tanggal record
 * dicatat di sistem (WIB), bukan periode polis. Satu pilihan untuk sebulan atau setahun; hanya bulan
 * yang ada datanya yang tampil.
 */
import { addMonths } from "./date"
import { MONTH_NAMES_SHORT, monthLabel } from "./format"

export const ALL_CREATED = "all"

export interface CreatedPeriodItem {
  label: string
  /** "all", "2026", atau "2026-12": awalan tanggal yang cocok. */
  value: string
}

/** Semua, lalu tiap tahun beserta bulannya, terbaru lebih dulu. */
export function createdPeriodItems(
  dates: readonly (string | null | undefined)[]
): CreatedPeriodItem[] {
  const months = [...new Set(dates.flatMap((d) => (d ? [d.slice(0, 7)] : [])))].sort().reverse()
  const items: CreatedPeriodItem[] = [{ label: "Semua bulan dibuat", value: ALL_CREATED }]
  let year = ""
  for (const month of months) {
    if (month.slice(0, 4) !== year) {
      year = month.slice(0, 4)
      items.push({ label: `Tahun ${year}`, value: year })
    }
    items.push({ label: monthLabel(Number(month.slice(5)) - 1, Number(year)), value: month })
  }
  return items
}

/** Bulan yang polis terakhirnya baru dihapus tidak lagi ada di pilihan: kembali ke semua. */
export function knownCreatedPeriod(items: readonly CreatedPeriodItem[], period: string) {
  return items.some((i) => i.value === period) ? period : ALL_CREATED
}

/** Waktu record dicatat untuk satu bulan atau tahun: dari awal periode sampai sebelum yang berikutnya, WIB. */
export function createdRange(period: string): { gte: Date; lt: Date } {
  const yearly = period.length === 4
  const start = yearly ? `${period}-01-01` : `${period}-01`
  return {
    gte: new Date(`${start}T00:00:00+07:00`),
    lt: new Date(`${addMonths(start, yearly ? 12 : 1)}T00:00:00+07:00`),
  }
}

/**
 * Teks tombol filter. "Dibuat" ditulis supaya tidak terbaca sebagai periode polis, kolom lain di
 * tabel yang sama.
 */
export function createdPeriodText(period: string) {
  if (period === ALL_CREATED) return "Semua bulan dibuat"
  const [year, month] = period.split("-")
  return month ? `Dibuat ${MONTH_NAMES_SHORT[Number(month) - 1]} ${year}` : `Dibuat ${year}`
}
