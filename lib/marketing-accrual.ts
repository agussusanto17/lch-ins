/**
 * Form Pengajuan Accrual Cashback / Referral Fee (ACC-CBRF) untuk additional discount yang
 * ditanggung LCH, mengikuti format Form_Accrual_Cashback_Referral_Fee_Pialang_Asuransi (Harry,
 * 22 Desember 2026). Beban marketing lain (cashback, referral fee, premi beban LCH, beban komisi)
 * tidak masuk form (Agus, 22 Desember 2026). Satu form per bulan produksi dan klien, satu baris per
 * polis per asuransi seperti sheet Per Polis.
 */

import { roundCents } from "@/lib/calc"
import { monthLabel, num } from "@/lib/format"
import {
  MARKETING_DISCOUNT,
  recapAccount,
  type AdditionalDiscountLine,
  type RecapPolicy,
} from "@/lib/production-recap"

export const ACCRUAL_TITLE = "FORM PENGAJUAN ACCRUAL CASHBACK / REFERRAL FEE"

/** Catatan penting dan disclaimer, persis seperti template. */
export const ACCRUAL_NOTE =
  "Formulir ini hanya digunakan untuk pencatatan estimasi accrual di pembukuan dan BUKAN merupakan pengajuan atau persetujuan realisasi pembayaran dana."
export const ACCRUAL_DISCLAIMER =
  "Pengajuan accrual ini disusun berdasarkan transaksi/perjanjian yang sah dengan estimasi wajar, hanya ditujukan untuk pencatatan accrual di pembukuan (bukan pencairan dana), dan akan disesuaikan atau di-reversal apabila terjadi perubahan nilai, pembatalan polis, atau ketidaksesuaian syarat sesuai kebijakan perusahaan."

/** Isian awal Syarat / Rencana Realisasi Pembayaran; bisa diubah di file Word. */
export const ACCRUAL_REALIZATION =
  "Tidak dibayarkan terpisah ke klien: additional discount langsung mengurangi tagihan premi klien."

/** Kolom `account` di `marketing_accrual_forms`, bagian dari kunci nomor form. */
export const ACCRUAL_ACCOUNT = "discount"

export interface AccrualFormRow {
  /** Nomor polis, endorsement, atau deklarasi. */
  policyNo: string
  insured: string
  /** Jenis asuransi: nama COB. */
  cob: string
  insurer: string
  /** Premi bruto bagian asuransi, IDR. */
  gross: number
  /** Estimasi accrual, IDR: persen additional discount × premi bruto. */
  accrual: number
}

export interface AccrualFormDraft {
  /** Bulan produksi "YYYY-MM". */
  month: string
  /** Kunci klien di `marketing_accrual_forms`. */
  recipientKey: string
  recipientName: string
  /** Klien penerima, untuk NPWP atau NIK dari Database Klien. */
  clientId: string | null
  /** Grouping Insured polis, sama dengan kolom INSURED Reserve Basis. */
  groupings: string[]
  /** Persen additional discount polis di form ini, dari kecil ke besar. */
  percents: number[]
  rows: AccrualFormRow[]
  total: number
  /** Selisih dengan kolom report: admin cost dan stamp duty polis yang dibayar penuh LCH. */
  lchCharges: number
}

export interface AccrualForm extends AccrualFormDraft {
  formNo: string
  /** NPWP, atau NIK / nomor identitas bila NPWP kosong; dari Database Klien. */
  recipientIdentity: string | null
}

/** Isian form dari user yang mencetak dan hari cetaknya. */
export interface AccrualFormMeta {
  company: string
  /** Tanggal pengajuan "YYYY-MM-DD". */
  submittedOn: string
  submitter: { name: string; jobTitle: string | null; email: string }
}

const normalized = (text: string) => text.trim().replace(/\s+/g, " ").toUpperCase()

/** Penerima additional discount: klien polis, atau tertanggung bila polisnya tanpa klien. */
function recipientOf(p: RecapPolicy) {
  const recipientName = p.clientName?.trim() || p.insuredName.trim()
  return p.clientId
    ? { recipientKey: `client:${p.clientId}`, recipientName, clientId: p.clientId }
    : { recipientKey: `insured:${normalized(recipientName)}`, recipientName, clientId: null }
}

/**
 * Draft form per bulan produksi dan klien, diurutkan per bulan lalu nama klien. Baris negatif
 * (misalnya pembatalan) ikut ditulis supaya jumlahnya sama dengan report.
 */
export function accrualFormDrafts(lines: readonly AdditionalDiscountLine[]): AccrualFormDraft[] {
  const drafts = new Map<string, AccrualFormDraft>()
  for (const line of lines) {
    const recipient = recipientOf(line.policy)
    const key = `${line.month}|${recipient.recipientKey}`
    let draft = drafts.get(key)
    if (!draft) {
      draft = {
        month: line.month,
        ...recipient,
        groupings: [],
        percents: [],
        rows: [],
        total: 0,
        lchCharges: 0,
      }
      drafts.set(key, draft)
    }
    const grouping = recapAccount(line.policy)
    if (!draft.groupings.includes(grouping)) draft.groupings.push(grouping)
    const percent = line.policy.additionalDiscountPct ?? 0
    if (!draft.percents.includes(percent)) draft.percents.push(percent)
    draft.rows.push({
      policyNo: line.policy.policyNo,
      insured: line.policy.insuredName,
      cob: line.policy.cobName,
      insurer: line.insurer,
      gross: line.gross,
      accrual: line.additionalDiscount,
    })
    draft.total = roundCents(draft.total + line.additionalDiscount)
    draft.lchCharges = roundCents(draft.lchCharges + line.lchCharges)
  }
  for (const draft of drafts.values()) draft.percents.sort((a, b) => a - b)
  return [...drafts.values()].sort(
    (a, b) =>
      a.month.localeCompare(b.month) || a.recipientName.localeCompare(b.recipientName, "id")
  )
}

/**
 * NPWP penerima, atau nomor identitas bila NPWP kosong: KTP ditulis NIK seperti di form, SIM dan
 * Paspor dengan nama jenisnya.
 */
export function recipientIdentity(client: {
  npwp: string | null
  idNumber: string | null
  idType: { code: string; name: string } | null
}): string | null {
  if (client.npwp?.trim()) return `NPWP ${client.npwp.trim()}`
  if (!client.idNumber?.trim()) return null
  const label = !client.idType || client.idType.code === "ktp" ? "NIK" : client.idType.name
  return `${label} ${client.idNumber.trim()}`
}

/** "2026-11" → "November 2026". */
export function accrualMonthLabel(month: string) {
  const [year, m] = month.split("-").map(Number)
  return monthLabel(m - 1, year)
}

/** "2026-12-22" → "22/12/2026", format Tanggal Pengajuan di form. */
export function accrualDateLabel(iso: string) {
  const [year, month, day] = iso.slice(0, 10).split("-")
  return `${day}/${month}/${year}`
}

const hasCents = (value: number) => Math.abs(Math.round(value * 100) % 100) > 0

/** Desimal nilai form: 2 bila ada sen (polis valas), selain itu tanpa desimal. */
export function accrualDigits(form: Pick<AccrualFormDraft, "rows" | "total">) {
  return form.rows.some((r) => hasCents(r.gross) || hasCents(r.accrual)) || hasCents(form.total)
    ? 2
    : 0
}

/** Nilai di tabel polis; "Rp" ditulis di judul kolom supaya angka besar tidak patah baris. */
export const accrualAmount = (value: number, digits: number) => num(value, digits)
export const accrualMoney = (value: number, digits: number) => `Rp ${accrualAmount(value, digits)}`

/** Judul kolom tabel Bagian C, seperti template dengan satuan Rp di kolom nilai. */
export const ACCRUAL_POLICY_COLUMNS = [
  "No.",
  "No. Polis / CN",
  "Nama Tertanggung",
  "Jenis Asuransi",
  "Perusahaan Asuransi",
  "Premi Bruto (Rp)",
  "Est. Accrual (Rp)",
] as const

/** Lebar kolom tabel Bagian B (template 2592 dan 7488); label penerima muat satu baris. */
export const ACCRUAL_RECIPIENT_WIDTHS = [2850, 7230] as const

/**
 * Lebar kolom tabel Bagian C dalam twip dari lebar 10080 template. Kolom nilai lebih lebar dari
 * template (1152 dan 1440) supaya nilai miliaran muat satu baris, dan kolom jenis asuransi muat
 * nama COB terpanjang (MISCELLANEOUS) tanpa terpotong.
 */
export const ACCRUAL_POLICY_WIDTHS = [480, 1640, 1670, 1670, 1400, 1540, 1680] as const

const percentList = new Intl.ListFormat("id-ID", { type: "conjunction" })

/** Asal angka form: isian polis yang dipakai dan persennya. */
export function accrualSource(form: Pick<AccrualFormDraft, "percents">) {
  const percents = percentList.format(form.percents.map((p) => `${num(p, 0, 6)}%`))
  return `Additional Discount polis di Policy Database, ${percents} dari premi bruto.`
}

/**
 * Kolom report untuk mencocokkan angka form: Laporan MOM dan Reserve Basis, sub akun Rekap Produksi,
 * bulan produksi, dan Grouping Insured. Polis yang dibayar penuh LCH membuat nilai di report lebih
 * besar dari form, jadi selisihnya ikut ditulis.
 */
export function accrualReference(
  form: Pick<AccrualFormDraft, "month" | "groupings" | "lchCharges">
) {
  const reference = [
    "Laporan MOM dan Reserve Basis kolom MARKETING EXP-DISCOUNT",
    `Rekap Produksi sub akun ${MARKETING_DISCOUNT}`,
    `bulan produksi ${accrualMonthLabel(form.month)}`,
    `Grouping Insured ${form.groupings.join(", ")}`,
  ].join(" · ")
  if (!form.lchCharges) return reference
  const charges = accrualMoney(form.lchCharges, hasCents(form.lchCharges) ? 2 : 0)
  return `${reference}. Nilai di report lebih besar ${charges}: admin cost dan stamp duty polis yang dibayar penuh LCH.`
}

/** Nama file Word dan judul halaman cetak (nama file default Save as PDF). */
export const accrualFileName = (start: string, end: string) =>
  `form-accrual-marketing-${start}-sd-${end}`
