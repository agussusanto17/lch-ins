/**
 * Tabel manfaat slip (Schedule of Benefits), misalnya Travel Insurance dengan limit International
 * dan Domestic per manfaat seperti ringkasan produk Zurich Travel Insurance (Agus, 30 November
 * 2026). Limit ditulis sebagai teks karena bentuknya beragam: "Actual Cost", "750,000/day, max
 * 22,250,000", atau beberapa limit per usia. Dicetak sebagai lampiran SCHEDULE OF BENEFITS.
 */
import type { Workbook } from "exceljs"

import type { ClassOfBusiness } from "./data/types"
import { isTravelSlip } from "./slip-participants"

export interface BenefitRow {
  id: string
  /** Penanda baris seperti tabel contoh: "A.", "1.", "a)". Boleh kosong untuk sublimit. */
  no: string
  /** Nama manfaat; boleh dua bahasa dalam beberapa baris. */
  benefit: string
  /** Limit per kolom, urut sesuai `columns`. */
  values: string[]
}

export interface BenefitSchedule {
  /** Judul kolom limit, misalnya International dan Domestic. */
  columns: string[]
  rows: BenefitRow[]
}

export const BENEFIT_LIMITS = { columns: 4, rows: 300, column: 60, text: 600 }

/** Kolom bawaan Travel Insurance, seperti tabel manfaat Zurich Travel Insurance. */
export const TRAVEL_BENEFIT_COLUMNS = ["International", "Domestic"]

/** Kolom bawaan Health, seperti tabel faedah proposal MAG (Plan 1 sampai 4). */
export const HEALTH_BENEFIT_COLUMNS = ["Plan 1", "Plan 2", "Plan 3", "Plan 4"]

/** Slip yang punya tabel manfaat: Travel Insurance dan Health (Agus, 30 November 2026). */
export function usesBenefitSchedule(slip: { cob: ClassOfBusiness; typeOfCover?: string | null }) {
  return isTravelSlip(slip) || slip.cob === "Health"
}

/** Tabel manfaat kosong dengan kolom bawaan per jenis slip. */
export function newBenefitSchedule(slip?: { cob: ClassOfBusiness }): BenefitSchedule {
  return {
    columns: [...(slip?.cob === "Health" ? HEALTH_BENEFIT_COLUMNS : TRAVEL_BENEFIT_COLUMNS)],
    rows: [],
  }
}

/** Baris judul kelompok ("A.", "B") dicetak tebal, seperti tabel manfaat contoh. */
export function isBenefitHeading(row: Pick<BenefitRow, "no">) {
  return /^[A-Z][.)]?$/.test(row.no.trim())
}

const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, max) : typeof value === "number" ? String(value) : ""

/** Tabel manfaat dari JSON tersimpan atau kiriman form; null bila kosong. */
export function cleanBenefitSchedule(raw: unknown): BenefitSchedule | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const r = raw as { columns?: unknown; rows?: unknown }
  const columns = (Array.isArray(r.columns) ? r.columns : [])
    .slice(0, BENEFIT_LIMITS.columns)
    .map((c) => text(c, BENEFIT_LIMITS.column))
  if (!columns.length) columns.push(...TRAVEL_BENEFIT_COLUMNS)
  const rows = (Array.isArray(r.rows) ? r.rows : [])
    .slice(0, BENEFIT_LIMITS.rows)
    .map((item, i): BenefitRow => {
      const row = (item && typeof item === "object" ? item : {}) as Record<string, unknown>
      const values = Array.isArray(row.values) ? row.values : []
      return {
        id: text(row.id, 60) || `b${i + 1}`,
        no: text(row.no, 20),
        benefit: text(row.benefit, BENEFIT_LIMITS.text),
        values: columns.map((_, c) => text(values[c], BENEFIT_LIMITS.text)),
      }
    })
    .filter((row) => row.no || row.benefit || row.values.some(Boolean))
  return rows.length ? { columns, rows } : null
}

const norm = (value: unknown) =>
  String(value ?? "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim()

/** Judul kolom nama manfaat di Excel. */
const BENEFIT_HEADER = /^(BENEFITS?|MANFAAT|JAMINAN|COVERAGE|COVER|FAEDAH)\b/
const NO_HEADER = /^(NO\.?|NO\. ?URUT|#)$/

/** Isi sel Excel sebagai teks: angka ditulis dengan pemisah ribuan seperti tabel contoh. */
function cellText(value: unknown): string {
  if (value == null) return ""
  if (typeof value === "number") {
    return Number.isInteger(value) ? value.toLocaleString("en-US") : String(value)
  }
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === "object") {
    const v = value as { richText?: { text: string }[]; text?: unknown; result?: unknown }
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("")
    if ("result" in v) return cellText(v.result)
    if ("text" in v) return String(v.text ?? "")
  }
  return String(value)
}

export interface BenefitImportResult {
  schedule: BenefitSchedule | null
  errors: string[]
}

/**
 * Tabel manfaat dari baris Excel: baris judul punya kolom BENEFIT atau MANFAAT; kolom setelahnya
 * yang berjudul menjadi kolom limit (misalnya INTERNATIONAL dan DOMESTIC). Kolom NO opsional.
 */
export function benefitScheduleFromRows(
  rows: readonly unknown[][],
  idOf: (index: number) => string
): BenefitImportResult {
  const start = rows.findIndex((row) => row.some((c) => BENEFIT_HEADER.test(norm(cellText(c)))))
  if (start < 0) {
    return {
      schedule: null,
      errors: ["Kolom BENEFIT atau MANFAAT tidak ditemukan. Pakai template tabel manfaat."],
    }
  }
  const header = rows[start].map((c) => norm(cellText(c)))
  const benefitIndex = header.findIndex((h) => BENEFIT_HEADER.test(h))
  const noIndex = header.findIndex((h, i) => i < benefitIndex && NO_HEADER.test(h))
  const valueIndexes = header
    .map((h, i) => (i > benefitIndex && h ? i : -1))
    .filter((i) => i >= 0)
    .slice(0, BENEFIT_LIMITS.columns)
  if (!valueIndexes.length) {
    return { schedule: null, errors: ["Kolom limit (misalnya INTERNATIONAL dan DOMESTIC) tidak ditemukan."] }
  }
  const columns = valueIndexes.map((i) =>
    cellText(rows[start][i]).replace(/\s+/g, " ").trim().slice(0, BENEFIT_LIMITS.column)
  )
  const list: BenefitRow[] = []
  for (const row of rows.slice(start + 1)) {
    const cell = (i: number) => (i < 0 ? "" : cellText(row[i]).replace(/\r\n/g, "\n").trim())
    const benefit = cell(benefitIndex).slice(0, BENEFIT_LIMITS.text)
    const no = cell(noIndex).slice(0, 20)
    const values = valueIndexes.map((i) => cell(i).slice(0, BENEFIT_LIMITS.text))
    if (!benefit && !no && !values.some(Boolean)) continue
    list.push({ id: idOf(list.length), no, benefit, values })
  }
  const errors: string[] = []
  if (!list.length) errors.push("Tidak ada baris manfaat di file.")
  if (list.length > BENEFIT_LIMITS.rows) errors.push(`Tabel manfaat maksimal ${BENEFIT_LIMITS.rows} baris.`)
  return { schedule: errors.length ? null : { columns, rows: list }, errors }
}

/** Template Excel tabel manfaat: NO, BENEFIT, lalu satu kolom per judul limit, plus petunjuk. */
export function fillBenefitTemplate(wb: Workbook, schedule: BenefitSchedule | null) {
  const columns = schedule?.columns.length ? schedule.columns : TRAVEL_BENEFIT_COLUMNS
  const ws = wb.addWorksheet("Tabel Manfaat")
  ws.columns = [
    { header: "NO", key: "no", width: 6 },
    { header: "BENEFIT", key: "benefit", width: 60 },
    ...columns.map((c, i) => ({ header: c.toUpperCase(), key: `v${i}`, width: 28 })),
  ]
  ws.getRow(1).font = { bold: true }
  for (const row of schedule?.rows ?? []) {
    ws.addRow({
      no: row.no,
      benefit: row.benefit,
      ...Object.fromEntries(columns.map((_, i) => [`v${i}`, row.values[i] ?? ""])),
    })
  }
  ws.getColumn("benefit").alignment = { wrapText: true, vertical: "top" }
  const help = wb.addWorksheet("Petunjuk")
  help.getColumn(1).width = 110
  for (const line of [
    "Tabel manfaat (Schedule of Benefits). Satu baris satu manfaat, mulai baris 2.",
    "NO: penanda seperti di tabel asuransi, misalnya A. untuk judul kelompok (dicetak tebal), 1. atau a) untuk manfaat.",
    "BENEFIT: nama manfaat. Boleh dua bahasa, misalnya Medical Expenses / Biaya Medis.",
    "Kolom limit ditulis apa adanya, misalnya 150,000,000 atau Actual Cost atau 750,000/day, max 22,250,000.",
    "Judul kolom limit boleh diganti, misalnya INTERNATIONAL dan DOMESTIC; maksimal 4 kolom.",
  ])
    help.addRow([line])
  help.getRow(1).font = { bold: true }
  return ws
}
