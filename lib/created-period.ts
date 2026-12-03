/**
 * Filter bulan dan tahun dibuat di Policy Database (Agus, 3 Desember 2026), dari tanggal record
 * dicatat di sistem (WIB), bukan periode polis. Satu pilihan untuk sebulan atau setahun; hanya bulan
 * yang ada datanya yang tampil.
 */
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

export function inCreatedPeriod(date: string | null | undefined, period: string) {
  return period === ALL_CREATED || Boolean(date?.startsWith(period))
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
