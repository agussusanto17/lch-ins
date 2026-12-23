/**
 * Cut off produksi (Harry dan Agus, 4 Desember 2026): produksi satu bulan masih bisa direvisi
 * sampai tanggal 5 bulan berikutnya (WIB). Sesudah itu bulannya ditutup:
 * - nilai polis di bulan itu tidak bisa diubah dan polisnya tidak bisa dihapus, kecuali oleh Admin;
 *   koreksi nilai dibuat lewat endorsement di bulan yang masih terbuka;
 * - polis yang dicatat terlambat masuk bulan produksi terbuka paling awal.
 *
 * Bulan produksi ditulis "YYYY-MM" dan disimpan di `policies.production_month` sebagai tanggal 1.
 * Rekap Produksi, Reserve Basis, dan Laporan MOM memakai bulan ini (kolom thn, mth, year's, dan
 * bulan prod LCH), seperti kolom bulan prod LCH di rekap LCH.
 */

import { addMonths } from "./date"
import { dateLong, monthLabel } from "./format"

/** Tanggal terakhir produksi satu bulan masih bisa direvisi, di bulan berikutnya. */
export const CUTOFF_DAY = 5

/** "YYYY-MM" dari tanggal ISO "YYYY-MM-DD". */
export const monthOf = (iso: string) => iso.slice(0, 7)

/** Tanggal 1 bulan produksi, nilai yang disimpan di database. */
export const monthStartIso = (month: string) => `${month}-01`

/** Batas revisi bulan produksi: tanggal 5 bulan berikutnya, "YYYY-MM-DD". */
export function cutoffDate(month: string) {
  return addMonths(`${month}-${String(CUTOFF_DAY).padStart(2, "0")}`, 1)
}

/** Bulan produksi sudah ditutup pada tanggal WIB `today`. */
export function isMonthClosed(month: string, today: string) {
  return today > cutoffDate(month)
}

/** Bulan produksi paling awal yang masih terbuka pada tanggal WIB `today`. */
export function earliestOpenMonth(today: string) {
  const previous = monthOf(addMonths(monthStartIso(monthOf(today)), -1))
  return isMonthClosed(previous, today) ? monthOf(today) : previous
}

/**
 * Bulan produksi polis yang baru dicatat atau tanggal mulainya diganti ke bulan lain: bulan tanggal
 * mulai, atau bulan terbuka paling awal kalau bulan itu sudah ditutup. Polis yang mulai di bulan
 * depan tetap di bulan mulainya.
 */
export function productionMonthFor(inceptionDate: string, today: string) {
  const own = monthOf(inceptionDate)
  const open = earliestOpenMonth(today)
  return own < open ? open : own
}

/** "November 2026" */
export function productionMonthLabel(month: string) {
  const [year, m] = month.split("-").map(Number)
  return monthLabel(m - 1, year)
}

/**
 * Bulan produksi dari kolom year's dan bulan prod LCH (format rekap LCH). Kosong keduanya berarti
 * otomatis; selain itu pesan kesalahan.
 */
export function parseProductionMonth(
  yearText: string,
  monthText: string
): { month: string | null } | { error: string } {
  const y = yearText.trim()
  const m = monthText.trim()
  if (!y && !m) return { month: null }
  if (!y || !m) return { error: "isi year's dan bulan prod LCH bersamaan, atau kosongkan keduanya" }
  const year = Number(y)
  const month = Number(m)
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    return { error: `year's "${y}" dan bulan prod LCH "${m}" harus tahun dan bulan (1–12)` }
  }
  return { month: `${year}-${String(month).padStart(2, "0")}` }
}

/** Kalimat bulan yang sudah ditutup, untuk pesan kesalahan dan banner form. */
export function closedMonthText(month: string) {
  return `Bulan produksi ${productionMonthLabel(month)} sudah ditutup (cut off ${dateLong(cutoffDate(month))})`
}

/**
 * Isian yang masih bisa diubah setelah bulan produksinya ditutup: administrasi dan klasifikasi
 * report, bukan nilai produksi. Berkas polis juga tetap bisa diunggah.
 */
export const AFTER_CUTOFF_FIELDS = [
  "no. polis",
  "berkas",
  "tanggal premi dibayar",
  "remarks",
  "grouping insured",
  "klasifikasi OJK",
  "lokasi penempatan",
  "source",
  "model pembayaran premi",
  "polis nota EF MAG",
  "penerima referral fee",
] as const
