/**
 * Perhitungan premi Health per peserta (Agus, 30 November 2026), seperti proposal MAG untuk PT
 * Salam Pacific Indonesia Lines: per produk (Rawat Inap, Rawat Jalan, Rawat Gigi), plan, dan
 * kategori peserta (Pria, Wanita, Anak, atau per peserta), premi tahunan per orang × jumlah
 * peserta, dengan loading untuk peserta tertentu (premi per orang × (1 + loading)).
 *
 * Slip Health yang memakai tabel ini mendapat satu objek Interest (jumlah peserta, tanpa nilai) dan
 * satu baris premi Flat per produk, sehingga diskon, brokerage, installment, polis, dan report
 * memakai total yang sama dengan tabel.
 */
import type { Workbook } from "exceljs"

import type { ClassOfBusiness, LineItem, PlacingSlip, RateLine } from "./data/types"

/** Sama dengan roundCents di calc.ts; calc.ts mengimpor modul ini, jadi tidak diimpor balik. */
function roundCents(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export interface HealthPremiumRow {
  id: string
  /** Produk atau manfaat, misalnya Rawat Inap, Rawat Jalan, Rawat Gigi. */
  product: string
  /** Plan, misalnya PLAN 1 (RI 1000). */
  plan: string
  /** Kategori peserta: Pria, Wanita, Anak, atau Per Peserta. */
  category: string
  /** Premi tahunan per orang sebelum loading. */
  unitPremium: number | null
  /** Loading dalam persen, misalnya 25 untuk premi × 1,25. Kosong berarti tanpa loading. */
  loadingPct: number | null
  /** Jumlah peserta. */
  count: number | null
}

export interface HealthPremium {
  rows: HealthPremiumRow[]
}

export const HEALTH_LIMITS = { rows: 500, text: 120 }

/** Pilihan isian yang sering dipakai proposal health, sebagai saran di form. */
export const HEALTH_PRODUCTS = ["Rawat Inap", "Rawat Jalan", "Rawat Gigi", "Melahirkan", "Kacamata"]
export const HEALTH_CATEGORIES = ["Pria", "Wanita", "Anak", "Per Peserta"]

/** Slip COB Health. */
export function isHealthSlip(slip: { cob: ClassOfBusiness }) {
  return slip.cob === "Health"
}

/** Slip Health yang premi dan interest-nya dihitung dari tabel premi per peserta. */
export function usesHealthPremium(
  slip: Pick<PlacingSlip, "cob" | "healthPremium">
): slip is Pick<PlacingSlip, "cob"> & { healthPremium: HealthPremium } {
  return isHealthSlip(slip) && (slip.healthPremium?.rows.length ?? 0) > 0
}

/** Premi per orang setelah loading, dibulatkan ke sen. */
export function loadedUnitPremium(row: Pick<HealthPremiumRow, "unitPremium" | "loadingPct">) {
  return roundCents((row.unitPremium || 0) * (1 + (row.loadingPct || 0) / 100))
}

/** Premi satu baris: premi per orang setelah loading × jumlah peserta. */
export function healthRowPremium(row: HealthPremiumRow) {
  return roundCents(loadedUnitPremium(row) * (row.count || 0))
}

export interface HealthProductTotal {
  product: string
  /** Jumlah peserta produk ini. */
  count: number
  premium: number
}

/** Total per produk, urut kemunculan pertama di tabel. */
export function healthProductTotals(table: HealthPremium): HealthProductTotal[] {
  const totals: HealthProductTotal[] = []
  for (const row of table.rows) {
    const product = row.product.trim() || "Health"
    let total = totals.find((t) => t.product.toLowerCase() === product.toLowerCase())
    if (!total) {
      total = { product, count: 0, premium: 0 }
      totals.push(total)
    }
    total.count += row.count || 0
    total.premium = roundCents(total.premium + healthRowPremium(row))
  }
  return totals
}

/**
 * Jumlah peserta slip: peserta produk terbanyak. Peserta yang sama ikut beberapa produk, jadi
 * jumlahnya tidak dijumlahkan antar produk (proposal MAG: 762 di rawat inap, jalan, dan gigi).
 */
export function healthParticipantCount(table: HealthPremium) {
  return Math.max(0, ...healthProductTotals(table).map((t) => t.count))
}

export function healthTotalPremium(table: HealthPremium) {
  return roundCents(healthProductTotals(table).reduce((s, t) => s + t.premium, 0))
}

/** Teks Interest Insured slip Health dari tabel premi. */
export function healthInterestText(table: HealthPremium) {
  const n = healthParticipantCount(table)
  return `${n.toLocaleString("en-US")} participants, as per premium calculation attached`
}

/**
 * Interest dan rate slip dari tabel premi: satu objek (peserta) tanpa nilai, satu baris premi flat
 * per produk. Id dan deductible baris dengan nama produk yang sama dipertahankan.
 */
export function healthSlipRows(
  slip: Pick<PlacingSlip, "interestItems" | "rateLines">,
  table: HealthPremium
): Pick<PlacingSlip, "interestItems" | "rateLines" | "tplLines" | "paLines"> {
  const itemId = slip.interestItems.length === 1 ? slip.interestItems[0].id : "health-group"
  const item: LineItem = { id: itemId, description: healthInterestText(table), amount: 0 }
  const used = new Set<string>()
  const rateLines = healthProductTotals(table).map((total, i): RateLine => {
    const prev = slip.rateLines.find((l) => l.label.trim().toLowerCase() === total.product.toLowerCase())
    const id = prev && !used.has(prev.id) ? prev.id : `${itemId}-${i + 1}`
    used.add(id)
    return {
      id,
      label: total.product,
      rate: null,
      premium: total.premium,
      flatPremium: true,
      deductibles: prev?.deductibles,
      vehicleId: itemId,
    }
  })
  return { interestItems: [item], rateLines, tplLines: [], paLines: [] }
}

const MAX_ISSUES = 6

/** Pesan release tabel premi: tiap baris punya produk, premi per orang, dan jumlah peserta. */
export function healthPremiumIssues(table: HealthPremium): string[] {
  const issues: string[] = []
  table.rows.forEach((row, i) => {
    const missing = [
      !row.product.trim() && "produk",
      !(row.unitPremium && row.unitPremium > 0) && "premi per orang",
      !(row.count && row.count > 0) && "jumlah peserta",
    ].filter(Boolean)
    if (missing.length) issues.push(`Perhitungan premi baris ${i + 1}: isi ${missing.join(", ")}.`)
  })
  if (issues.length <= MAX_ISSUES) return issues
  return [...issues.slice(0, MAX_ISSUES), `Perhitungan premi: ${issues.length - MAX_ISSUES} baris lain belum lengkap.`]
}

const cleanText = (value: unknown) =>
  typeof value === "string" ? value.trim().slice(0, HEALTH_LIMITS.text) : typeof value === "number" ? String(value) : ""

const cleanNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null

/** Tabel premi dari JSON tersimpan atau kiriman form; null bila tanpa baris. */
export function cleanHealthPremium(raw: unknown): HealthPremium | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const list = (raw as { rows?: unknown }).rows
  const rows = (Array.isArray(list) ? list : [])
    .slice(0, HEALTH_LIMITS.rows)
    .map((item, i): HealthPremiumRow => {
      const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>
      return {
        id: cleanText(r.id) || `h${i + 1}`,
        product: cleanText(r.product),
        plan: cleanText(r.plan),
        category: cleanText(r.category),
        unitPremium: cleanNumber(r.unitPremium),
        loadingPct: cleanNumber(r.loadingPct),
        count: cleanNumber(r.count) == null ? null : Math.round(cleanNumber(r.count)!),
      }
    })
    .filter((r) => r.product || r.plan || r.category || r.unitPremium || r.count)
  return rows.length ? { rows } : null
}

const norm = (value: unknown) =>
  String(value ?? "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .replace(/[*:]/g, "")
    .trim()

/** Judul kolom Excel ke kunci baris. */
const HEADERS: [RegExp, keyof Omit<HealthPremiumRow, "id">][] = [
  [/^(PRODUK|PRODUCT|MANFAAT|BENEFIT)\b/, "product"],
  [/^PLAN\b/, "plan"],
  [/^(KATEGORI|CATEGORY|JENIS PESERTA)\b/, "category"],
  [/^(PREMI|PREMIUM|UNIT PREMI)/, "unitPremium"],
  [/^LOADING\b/, "loadingPct"],
  [/^(JUMLAH|JML|COUNT|PESERTA|PARTICIPANTS)\b/, "count"],
]

function cellValue(value: unknown): unknown {
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const v = value as { richText?: { text: string }[]; text?: unknown; result?: unknown }
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("")
    if ("result" in v) return cellValue(v.result)
    if ("text" in v) return v.text
  }
  return value
}

/** Angka sel Excel: angka, atau teks "4.248.000" / "4,248,000" / "25%". */
function cellNumber(value: unknown): number | null {
  const v = cellValue(value)
  if (v == null || v === "") return null
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  let text = String(v).replace(/[^\d.,-]/g, "")
  if (!/\d/.test(text)) return null
  const commas = text.split(",").length - 1
  const dots = text.split(".").length - 1
  if (commas && dots) {
    const decimal = text.lastIndexOf(",") > text.lastIndexOf(".") ? "," : "."
    text = text.replaceAll(decimal === "," ? "." : ",", "").replace(decimal, ".")
  } else if (commas || dots) {
    const sep = commas ? "," : "."
    const after = text.length - text.lastIndexOf(sep) - 1
    text = (commas || dots) > 1 || after === 3 ? text.replaceAll(sep, "") : text.replace(sep, ".")
  }
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

const cellString = (value: unknown) => String(cellValue(value) ?? "").replace(/\s+/g, " ").trim()

export interface HealthImportResult {
  table: HealthPremium | null
  errors: string[]
}

/**
 * Tabel premi dari baris Excel: baris judul punya kolom PRODUK dan PREMI; kolom PLAN, KATEGORI,
 * LOADING (%), dan JUMLAH dibaca dari judulnya. Baris total (tanpa produk dan premi) dilewati.
 */
export function healthPremiumFromRows(
  rows: readonly unknown[][],
  idOf: (index: number) => string
): HealthImportResult {
  const start = rows.findIndex((row) => {
    const keys = row.map((c) => HEADERS.find(([re]) => re.test(norm(c)))?.[1])
    return keys.includes("product") && keys.includes("unitPremium")
  })
  if (start < 0) {
    return { table: null, errors: ["Kolom PRODUK dan PREMI PER ORANG tidak ditemukan. Pakai template perhitungan premi."] }
  }
  const columns = rows[start].map((c) => HEADERS.find(([re]) => re.test(norm(c)))?.[1] ?? null)
  const index = (key: keyof Omit<HealthPremiumRow, "id">) => columns.indexOf(key)
  const list: HealthPremiumRow[] = []
  const errors: string[] = []
  rows.slice(start + 1).forEach((row, i) => {
    const excelRow = start + i + 2
    const get = (key: keyof Omit<HealthPremiumRow, "id">) => (index(key) < 0 ? undefined : row[index(key)])
    const product = cellString(get("product")).slice(0, HEALTH_LIMITS.text)
    const unitPremium = cellNumber(get("unitPremium"))
    const count = cellNumber(get("count"))
    if (!product && unitPremium == null) return
    if (!product) return void errors.push(`Baris ${excelRow}: PRODUK kosong.`)
    if (unitPremium == null || unitPremium <= 0)
      return void errors.push(`Baris ${excelRow}: PREMI PER ORANG harus angka lebih dari 0.`)
    if (count == null || count <= 0) return void errors.push(`Baris ${excelRow}: JUMLAH peserta harus angka lebih dari 0.`)
    list.push({
      id: idOf(list.length),
      product,
      plan: cellString(get("plan")).slice(0, HEALTH_LIMITS.text),
      category: cellString(get("category")).slice(0, HEALTH_LIMITS.text),
      unitPremium,
      loadingPct: cellNumber(get("loadingPct")),
      count: Math.round(count),
    })
  })
  if (!list.length && !errors.length) errors.push("Tidak ada baris premi di file.")
  if (list.length > HEALTH_LIMITS.rows) errors.push(`Perhitungan premi maksimal ${HEALTH_LIMITS.rows} baris.`)
  return { table: errors.length ? null : { rows: list }, errors }
}

/** Template Excel perhitungan premi, berisi baris tabel bila sudah ada, plus petunjuk. */
export function fillHealthTemplate(wb: Workbook, table: HealthPremium | null) {
  const ws = wb.addWorksheet("Perhitungan Premi")
  ws.columns = [
    { header: "PRODUK", key: "product", width: 16 },
    { header: "PLAN", key: "plan", width: 18 },
    { header: "KATEGORI", key: "category", width: 14 },
    { header: "PREMI PER ORANG", key: "unitPremium", width: 18 },
    { header: "LOADING (%)", key: "loadingPct", width: 12 },
    { header: "JUMLAH PESERTA", key: "count", width: 16 },
    { header: "PREMI", key: "premium", width: 20 },
  ]
  ws.getRow(1).font = { bold: true }
  const rows = table?.rows ?? []
  const lastRow = Math.max(rows.length + 1, 200)
  rows.forEach((r) =>
    ws.addRow({
      product: r.product,
      plan: r.plan,
      category: r.category,
      unitPremium: r.unitPremium,
      loadingPct: r.loadingPct,
      count: r.count,
    })
  )
  // Kolom PREMI berisi rumus dan tidak dibaca saat upload; sistem menghitung ulang.
  for (let row = 2; row <= lastRow; row++) {
    ws.getRow(row).getCell(7).value = {
      formula: `IF(D${row}="","",D${row}*(1+N(E${row})/100)*N(F${row}))`,
    }
  }
  ws.getColumn("unitPremium").numFmt = "#,##0"
  ws.getColumn("premium").numFmt = "#,##0"
  const help = wb.addWorksheet("Petunjuk")
  help.getColumn(1).width = 110
  for (const line of [
    "Perhitungan premi Health per peserta. Satu baris satu kombinasi produk, plan, dan kategori, mulai baris 2.",
    "PRODUK: misalnya Rawat Inap, Rawat Jalan, Rawat Gigi. PLAN: misalnya PLAN 1 (RI 1000).",
    "KATEGORI: Pria, Wanita, Anak, atau Per Peserta.",
    "PREMI PER ORANG: premi tahunan per peserta sebelum loading, angka tanpa mata uang, misalnya 4248000.",
    "LOADING (%): kosongkan bila tanpa loading; 25 berarti premi per orang × 1,25.",
    "JUMLAH PESERTA: jumlah peserta di baris itu. Kolom PREMI terisi rumus dan tidak dibaca saat upload.",
  ])
    help.addRow([line])
  help.getRow(1).font = { bold: true }
  return ws
}
