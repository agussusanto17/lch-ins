/**
 * Periode Report Operational: bulanan, kuartalan, tahunan, atau rentang tanggal bebas (Agus, 13
 * November 2026). Pilihannya disimpan di URL dan angkanya dihitung server (23 Desember 2026).
 */

import { yearMonth } from "@/lib/date"
import { dateShort, MONTH_NAMES_ID } from "@/lib/format"
import { parsePaging, queryValue, setPaging, type Paging } from "@/lib/url-query"

export type ReportPeriod = "monthly" | "quarterly" | "yearly" | "custom"

export const REPORT_PERIODS: { label: string; value: ReportPeriod }[] = [
  { label: "Bulanan", value: "monthly" },
  { label: "Kuartalan", value: "quarterly" },
  { label: "Tahunan", value: "yearly" },
  { label: "Rentang tanggal", value: "custom" },
]

export interface ReportRange {
  /** Tanggal awal dan akhir, format YYYY-MM-DD, keduanya ikut dihitung. */
  start: string
  end: string
  label: string
}

/** `page` dan `pageSize` milik tabel Polis. */
export interface ReportFilter extends Paging {
  period: ReportPeriod
  /** Bulan acuan "YYYY-MM" untuk periode selain rentang tanggal. */
  month: string
  /** Isian rentang tanggal, "YYYY-MM-DD" atau kosong. */
  from: string
  to: string
}

/** 12 bulan terakhir sampai bulan berjalan, sebagai bulan acuan periode. */
export function monthOptions(today: string) {
  const { year, month } = yearMonth(today)
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - i, 1))
    const y = d.getUTCFullYear()
    const m = d.getUTCMonth()
    return {
      label: `${MONTH_NAMES_ID[m]} ${y}`,
      value: `${y}-${String(m + 1).padStart(2, "0")}`,
    }
  })
}

function periodRange(period: Exclude<ReportPeriod, "custom">, anchor: string): ReportRange {
  const [y, m] = anchor.split("-").map(Number)
  const pad = (n: number) => String(n).padStart(2, "0")
  const lastDay = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate()
  if (period === "yearly") {
    return { start: `${y}-01-01`, end: `${y}-12-31`, label: `Tahun ${y}` }
  }
  if (period === "quarterly") {
    const q = Math.ceil(m / 3)
    const first = (q - 1) * 3 + 1
    return {
      start: `${y}-${pad(first)}-01`,
      end: `${y}-${pad(first + 2)}-${lastDay(y, first + 2)}`,
      label: `Kuartal ${q} ${y}`,
    }
  }
  return {
    start: `${y}-${pad(m)}-01`,
    end: `${y}-${pad(m)}-${lastDay(y, m)}`,
    label: `${MONTH_NAMES_ID[m - 1]} ${y}`,
  }
}

/**
 * Rentang dari isian Dari dan Sampai. Isian kosong memakai tanggal lainnya (atau `fallback`),
 * dan tanggal tertukar dibalik, supaya report tetap terisi selama user mengetik.
 */
export function customRange(from: string, to: string, fallback: string): ReportRange {
  const a = from || to || fallback
  const b = to || from || fallback
  const [start, end] = a <= b ? [a, b] : [b, a]
  return { start, end, label: `${dateShort(start)} s/d ${dateShort(end)}` }
}

/** Rentang tanggal satu filter, tanggal awal dan akhir ikut dihitung. */
export function reportRange(filter: ReportFilter, today: string): ReportRange {
  return filter.period === "custom"
    ? customRange(filter.from, filter.to, today)
    : periodRange(filter.period, filter.month)
}

/** Jumlah hari dalam rentang, tanggal awal dan akhir ikut dihitung. */
export function rangeDays(range: Pick<ReportRange, "start" | "end">) {
  const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))
  return Math.round((day(range.end) - day(range.start)) / 86_400_000) + 1
}

/** Bagian nama file export untuk periode ini. */
export function periodSlug(filter: ReportFilter, range: ReportRange) {
  return filter.period === "custom"
    ? `${range.start}-sd-${range.end}`
    : `${filter.period}-${filter.month}`
}

/** Tanggal kalender yang benar-benar ada; tanggal lain dianggap kosong. */
function isoDate(value: string) {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : NaN
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value ? value : ""
}

/** Kunci URL: period, month, from, to, page, size. Nilai yang tidak dikenal kembali ke bawaannya. */
export function parseReportFilter(
  sp: Record<string, string | string[] | undefined>,
  today: string
): ReportFilter {
  const months = monthOptions(today).map((m) => m.value)
  const month = queryValue(sp.month)
  return {
    period: REPORT_PERIODS.find((p) => p.value === queryValue(sp.period))?.value ?? "yearly",
    month: months.includes(month) ? month : months[0],
    from: isoDate(queryValue(sp.from)),
    to: isoDate(queryValue(sp.to)),
    ...parsePaging(sp),
  }
}

/** Isi URL untuk satu filter; nilai bawaan tidak ditulis. */
export function reportFilterQuery(filter: ReportFilter, today: string) {
  const sp = new URLSearchParams()
  if (filter.period !== "yearly") sp.set("period", filter.period)
  if (filter.period === "custom") {
    if (filter.from) sp.set("from", filter.from)
    if (filter.to) sp.set("to", filter.to)
  } else if (filter.month !== monthOptions(today)[0].value) {
    sp.set("month", filter.month)
  }
  setPaging(sp, filter)
  return sp.toString()
}
