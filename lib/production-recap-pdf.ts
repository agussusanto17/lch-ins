/**
 * Rekap Produksi Versi 2 sebagai PDF (Harry dan Agus, 22 Desember 2026). Tabel Excel 64 kolom tidak
 * muat di kertas, jadi PDF disusun per bulan produksi lalu per polis: identitas polis ditulis sekali,
 * lalu satu baris per asuransi (per sertifikat untuk deklarasi, endorsement, dan pembatalan) dengan
 * cicilan dijumlah. Kolom yang ditandai Harry tidak perlu (akun pnl, EF, margin, PPh 23, additional
 * discount, admin cost, stamp duty, Cek Dobel) tidak ikut, begitu juga baris yang Sum Insured, premi,
 * diskon, dan komisinya nol semua: sponsorship, marketing discount, margin, dan beban lain yang
 * nilainya hanya ada di kolom akuntansi. Angkanya dari baris Excel versi 2 (`recapRows`), jadi
 * totalnya sama dengan Excel. Setiap nilai ditulis dalam mata uang asli polis (OC) dan IDR; OC hanya
 * dijumlah kalau semua barisnya satu mata uang.
 */

import { roundCents } from "@/lib/calc"
import type { RecapRow } from "@/lib/production-recap"

/** Kolom nilai PDF. Nilai mata uang asli ada di kolom Excel yang sama dengan akhiran `_OC`. */
export const RECAP_PDF_MEASURES = [
  { key: "Sum_Insured", label: "Sum Insured" },
  { key: "Premium_Gross", label: "Premi Gross" },
  { key: "Premium_Discount", label: "Diskon" },
  { key: "Premium_Commission", label: "Komisi" },
] as const

type MeasureKey = (typeof RECAP_PDF_MEASURES)[number]["key"]

const ocKey = (key: MeasureKey) => `${key}_OC` as const

/** Jumlah nilai sekelompok baris rekap. */
export interface RecapPdfAmount {
  /** Mata uang asli semua baris; null bila campuran, nilai OC-nya tidak ditulis. */
  currency: string | null
  /** Mata uang asli, urut `RECAP_PDF_MEASURES`. */
  oc: number[]
  /** IDR, urut `RECAP_PDF_MEASURES`. */
  idr: number[]
}

/** Satu asuransi polis, atau satu sertifikat bila polisnya punya sertifikat. */
export interface RecapPdfLine {
  insurer: string
  /** Kolom CERTIFICATENO: nomor deklarasi, endorsement, atau pembatalan. Kosong untuk polis. */
  certificate: string
  amount: RecapPdfAmount
}

export interface RecapPdfPolicy {
  /** Nomor urut di PDF. */
  no: number
  policyNo: string
  /** Nomor slip bila berbeda dengan nomor polis. */
  slipNo: string | null
  insured: string
  cob: string
  cover: string
  /** Kolom tipe: NEW, RENEWAL, ENDORSE, atau CANCEL. */
  type: string
  /** Kode source, misalnya LCH-ID. */
  source: string
  spil: string
  currency: string
  /** Kurs ke IDR; ditulis di PDF bila mata uangnya bukan IDR. */
  rate: number
  /** Periode polis "YYYY-MM-DD". */
  periodStart: string
  periodEnd: string
  /** Jumlah cicilan dan jatuh tempo pertama dan terakhirnya ("YYYY-MM-DD"); 0 = tanpa cicilan. */
  installments: { count: number; firstDue: string | null; lastDue: string | null }
  lines: RecapPdfLine[]
  total: RecapPdfAmount
}

export interface RecapPdfMonth {
  /** Bulan produksi "YYYY-MM". */
  month: string
  /** Jumlah nomor polis berbeda di bulan ini. */
  policyCount: number
  policies: RecapPdfPolicy[]
  total: RecapPdfAmount
}

export interface RecapPdfReport {
  months: RecapPdfMonth[]
  /** Jumlah nomor polis berbeda di seluruh periode: polis yang muncul di dua bulan dihitung sekali. */
  policyCount: number
  total: RecapPdfAmount
}

/** Tanggal rekap "MM/DD/YYYY" (lihat `recapDate`) jadi "YYYY-MM-DD"; kosong bila bukan tanggal. */
export function isoFromRecapDate(value: string | number): string {
  const match = String(value).match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  return match ? `${match[3]}-${match[1]}-${match[2]}` : ""
}

/** Baris yang punya nilai di kolom PDF; baris lain nilainya hanya ada di kolom akuntansi. */
export function hasRecapPdfValue(row: RecapRow): boolean {
  return RECAP_PDF_MEASURES.some(({ key }) => Number(row[key]) || Number(row[ocKey(key)]))
}

/** Isi string CSS `content` dari teks bebas (nama akun), misalnya untuk footer halaman cetak. */
export const cssContent = (value: string) =>
  value.replace(/["\\<\n\r\f]/g, (char) => `\\${char.charCodeAt(0).toString(16)} `)

const text = (value: string | number) => String(value).trim()

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    groups.set(k, [...(groups.get(k) ?? []), item])
  }
  return groups
}

function sumRows(rows: readonly RecapRow[]): RecapPdfAmount {
  const currencies = new Set(rows.map((r) => text(r.currency) || "IDR"))
  const total = (column: keyof RecapRow) =>
    roundCents(rows.reduce((sum, r) => sum + (Number(r[column]) || 0), 0))
  return {
    currency: currencies.size === 1 ? [...currencies][0] : null,
    oc: RECAP_PDF_MEASURES.map(({ key }) => total(ocKey(key))),
    idr: RECAP_PDF_MEASURES.map(({ key }) => total(key)),
  }
}

/**
 * Nama tertanggung polis. Kolom insured memakai kode klien per asuransi bila Marketing mengisinya
 * ("KODE - Nama"), jadi kalau barisnya berbeda, kode di depan dibuang.
 */
function insuredName(rows: readonly RecapRow[]): string {
  const names = [...new Set(rows.map((r) => text(r.insured)))]
  if (names.length === 1) return names[0]
  const withoutCode = [...new Set(names.map((n) => n.replace(/^[^ ]+ - /, "")))]
  return withoutCode.length === 1 ? withoutCode[0] : names[0]
}

function policy(no: number, rows: readonly RecapRow[]): RecapPdfPolicy {
  const first = rows[0]
  const policyNo = text(first.policyno)
  // Tanpa slip, refno berisi no. polis sendiri; endorsement dan deklarasi menulisnya di CERTIFICATENO.
  const slipNo = text(first.refno)
  const hasSlip = slipNo && slipNo !== policyNo && slipNo !== text(first.CERTIFICATENO)
  const installments = new Set(rows.map((r) => Number(r.Instl) || 0).filter((n) => n > 0))
  const dues = rows
    .map((r) => isoFromRecapDate(r["Jatuh Tempo Cicilan"]))
    .filter(Boolean)
    .sort()
  return {
    no,
    policyNo,
    slipNo: hasSlip ? slipNo : null,
    insured: insuredName(rows),
    cob: text(first.cob),
    cover: text(first.toc),
    type: text(first.tipe),
    source: text(first.source).split(" - ")[0],
    spil: text(first["spil/non spil"]),
    currency: text(first.currency) || "IDR",
    rate: Number(first.rate) || 1,
    periodStart: isoFromRecapDate(first.sdate),
    periodEnd: isoFromRecapDate(first.edate),
    installments: {
      count: installments.size,
      firstDue: dues[0] ?? null,
      lastDue: dues.at(-1) ?? null,
    },
    // Baris COMM dan baris komisi EF MAG asuransi yang sama dijumlah, begitu juga semua cicilannya.
    lines: [...groupBy(rows, (r) => `${r.asuransi}|${r.CERTIFICATENO}`).values()].map((lineRows) => ({
      insurer: text(lineRows[0].asuransi),
      certificate: text(lineRows[0].CERTIFICATENO),
      amount: sumRows(lineRows),
    })),
    total: sumRows(rows),
  }
}

/**
 * Isi PDF dari baris Rekap Produksi versi 2. Bulan produksi diurutkan; polis dan asuransinya
 * mengikuti urutan Excel. Endorsement, pembatalan, dan deklarasi ditulis di bawah nomor polis
 * induk seperti Excel; tipe dan slipnya sendiri, jadi blok polisnya terpisah dari polis induk.
 */
export function recapPdfReport(rows: readonly RecapRow[]): RecapPdfReport {
  const valued = rows.filter(hasRecapPdfValue)
  const months = [
    ...groupBy(valued, (r) => `${r.thn}-${String(r.mth).padStart(2, "0")}`),
  ].sort(([a], [b]) => a.localeCompare(b))
  let no = 0
  return {
    months: months.map(([month, monthRows]) => ({
      month,
      policyCount: new Set(monthRows.map((r) => text(r.policyno))).size,
      policies: [...groupBy(monthRows, (r) => [r.policyno, r.tipe, r.refno].join("|")).values()].map(
        (policyRows) => policy(++no, policyRows)
      ),
      total: sumRows(monthRows),
    })),
    policyCount: new Set(valued.map((r) => text(r.policyno))).size,
    total: sumRows(valued),
  }
}
