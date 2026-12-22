/**
 * Form Pengajuan Accrual Cashback / Referral Fee (ACC-CBRF) untuk setiap beban marketing di report
 * (Harry, 22 Desember 2026), mengikuti format Form_Accrual_Cashback_Referral_Fee_Pialang_Asuransi.
 * Satu form per bulan produksi, akun beban, dan penerima. Tabel polisnya satu baris per polis per
 * asuransi seperti sheet Per Polis. Nilainya dari `marketingExpenseLines`, jadi jumlah form satu
 * bulan dan satu akun sama dengan kolom MARKETING EXP-* Laporan MOM dan Reserve Basis.
 */

import { roundCents } from "@/lib/calc"
import { monthLabel, num } from "@/lib/format"
import { recapAccount, type MarketingExpenseLine } from "@/lib/production-recap"

export const ACCRUAL_TITLE = "FORM PENGAJUAN ACCRUAL CASHBACK / REFERRAL FEE"

/** Catatan penting dan disclaimer, persis seperti template. */
export const ACCRUAL_NOTE =
  "Formulir ini hanya digunakan untuk pencatatan estimasi accrual di pembukuan dan BUKAN merupakan pengajuan atau persetujuan realisasi pembayaran dana."
export const ACCRUAL_DISCLAIMER =
  "Pengajuan accrual ini disusun berdasarkan transaksi/perjanjian yang sah dengan estimasi wajar, hanya ditujukan untuk pencatatan accrual di pembukuan (bukan pencairan dana), dan akan disesuaikan atau di-reversal apabila terjadi perubahan nilai, pembatalan polis, atau ketidaksesuaian syarat sesuai kebijakan perusahaan."

export type AccrualAccountCode =
  | "discount"
  | "cashback"
  | "premi_beban_lch"
  | "referral_fee"
  | "comm"

/** Jenis penerima di Bagian B: klien polis (cashback) atau pihak ketiga (referral fee). */
export type AccrualRecipientType = "nasabah" | "pihak_ketiga"

export interface AccrualAccount {
  code: AccrualAccountCode
  /** Kolom beban di Reserve Basis, dan di Laporan MOM kecuali MARKETING EXP-COMM. */
  report: string
  /** Sub akun pnl baris bebannya di Rekap Produksi. */
  recap: string
  recipientType: AccrualRecipientType
  /** Isian awal Syarat / Rencana Realisasi Pembayaran; bisa diubah di file Word. */
  realization: string
  amount: (line: MarketingExpenseLine) => number
}

/** Contoh isian di template form untuk beban yang dibayarkan ke penerimanya. */
const PAID_SEPARATELY =
  "Diajukan terpisah untuk realisasi setelah premi lunas 100%, komisi diterima perusahaan, dan dokumen lengkap."

/** Urutan form dalam satu bulan mengikuti urutan akun ini. */
export const ACCRUAL_ACCOUNTS: readonly AccrualAccount[] = [
  {
    code: "discount",
    report: "MARKETING EXP-DISCOUNT",
    recap: "MARKETING-DISCOUNT BEBAN LCH",
    recipientType: "nasabah",
    // Additional discount tidak dibayarkan ke klien: tagihan premi klien sudah dikurangi.
    realization:
      "Tidak dibayarkan terpisah ke klien: additional discount langsung mengurangi tagihan premi klien.",
    amount: (line) => line.marketingDiscount,
  },
  {
    code: "cashback",
    report: "MARKETING EXP-CASHBACK",
    recap: "MARKETING-CASHBACK",
    recipientType: "nasabah",
    realization: PAID_SEPARATELY,
    amount: (line) => line.cashback,
  },
  {
    code: "premi_beban_lch",
    report: "MARKETING EXP-PREMI BEBAN LCH",
    recap: "MARKETING-PREMI BEBAN LCH",
    recipientType: "nasabah",
    realization:
      "Tidak dibayarkan ke klien: premi yang ditanggung LCH dibayarkan ke asuransi bersama premi polis.",
    amount: (line) => line.lchPremiumExpense,
  },
  {
    code: "referral_fee",
    report: "MARKETING EXP-REFERRAL FEE",
    recap: "MARKETING-REFERRAL FEE",
    recipientType: "pihak_ketiga",
    realization: PAID_SEPARATELY,
    amount: (line) => line.referralFee,
  },
  {
    // Beban komisi dari upload Per Polis; sharing brokerage ke LCH Singapore bukan beban marketing.
    code: "comm",
    report: "MARKETING EXP-COMM",
    // Baris COMM EXPENSE sharing LCH Singapore berisi penerima di sub akun comm exp.
    recap: "COMM EXPENSE (sub akun comm exp kosong)",
    recipientType: "pihak_ketiga",
    realization: PAID_SEPARATELY,
    amount: (line) => line.commissionExpense,
  },
]

export function accrualAccount(code: AccrualAccountCode): AccrualAccount {
  const account = ACCRUAL_ACCOUNTS.find((a) => a.code === code)
  if (!account) throw new Error(`Akun accrual ${code} tidak dikenal.`)
  return account
}

export interface AccrualFormRow {
  /** Nomor polis, endorsement, atau deklarasi. */
  policyNo: string
  insured: string
  /** Jenis asuransi: nama COB. */
  cob: string
  insurer: string
  /** Premi bruto bagian asuransi, IDR. */
  gross: number
  /** Estimasi accrual, IDR. */
  accrual: number
}

export interface AccrualFormDraft {
  /** Bulan produksi "YYYY-MM". */
  month: string
  account: AccrualAccountCode
  /** Kunci penerima di `marketing_accrual_forms`. */
  recipientKey: string
  /** Kosong bila penerima referral fee atau beban komisi belum dicatat. */
  recipientName: string | null
  /** Klien penerima cashback, untuk NPWP atau NIK dari Database Klien. */
  clientId: string | null
  /** Grouping Insured polis, sama dengan kolom INSURED Reserve Basis. */
  groupings: string[]
  rows: AccrualFormRow[]
  total: number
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

/** Penerima satu baris beban: klien polis untuk nasabah, nama penerima untuk pihak ketiga. */
function recipientOf(line: MarketingExpenseLine, account: AccrualAccount) {
  const p = line.policy
  if (account.recipientType === "nasabah") {
    const name = p.clientName?.trim() || p.insuredName.trim()
    return p.clientId
      ? { key: `client:${p.clientId}`, name, clientId: p.clientId }
      : { key: `insured:${normalized(name)}`, name, clientId: null }
  }
  // Penerima beban komisi dari upload belum dicatat di sistem (Rekap: sub akun comm exp kosong).
  const name = account.code === "referral_fee" ? p.referralFeeRecipient?.trim() || null : null
  return { key: `name:${name ? normalized(name) : ""}`, name, clientId: null }
}

const MONEY_EPSILON = 0.005

/**
 * Draft form per bulan produksi, akun, dan penerima, diurutkan per bulan, urutan akun, lalu nama
 * penerima (penerima yang belum dicatat paling akhir). Baris bernilai 0 tidak ditulis; baris negatif
 * (misalnya pembatalan) tetap ditulis supaya jumlahnya sama dengan report.
 */
export function accrualFormDrafts(lines: readonly MarketingExpenseLine[]): AccrualFormDraft[] {
  const drafts = new Map<string, AccrualFormDraft>()
  for (const line of lines) {
    for (const account of ACCRUAL_ACCOUNTS) {
      const accrual = account.amount(line)
      if (Math.abs(accrual) < MONEY_EPSILON) continue
      const recipient = recipientOf(line, account)
      const key = `${line.month}|${account.code}|${recipient.key}`
      let draft = drafts.get(key)
      if (!draft) {
        draft = {
          month: line.month,
          account: account.code,
          recipientKey: recipient.key,
          recipientName: recipient.name,
          clientId: recipient.clientId,
          groupings: [],
          rows: [],
          total: 0,
        }
        drafts.set(key, draft)
      }
      const grouping = recapAccount(line.policy)
      if (!draft.groupings.includes(grouping)) draft.groupings.push(grouping)
      draft.rows.push({
        policyNo: line.policy.policyNo,
        insured: line.policy.insuredName,
        cob: line.policy.cobName,
        insurer: line.insurer,
        gross: line.gross,
        accrual,
      })
      draft.total = roundCents(draft.total + accrual)
    }
  }
  const order = (code: AccrualAccountCode) => ACCRUAL_ACCOUNTS.findIndex((a) => a.code === code)
  return [...drafts.values()].sort(
    (a, b) =>
      a.month.localeCompare(b.month) ||
      order(a.account) - order(b.account) ||
      Number(a.recipientName === null) - Number(b.recipientName === null) ||
      (a.recipientName ?? "").localeCompare(b.recipientName ?? "", "id")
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

/** Desimal nilai form: 2 bila ada sen (polis valas), selain itu tanpa desimal. */
export function accrualDigits(form: Pick<AccrualFormDraft, "rows" | "total">) {
  const cents = (v: number) => Math.abs(Math.round(v * 100) % 100) > 0
  return form.rows.some((r) => cents(r.gross) || cents(r.accrual)) || cents(form.total) ? 2 : 0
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

/**
 * Dasar angka form untuk dicocokkan dengan report: kolom Laporan MOM dan Reserve Basis, sub akun
 * Rekap Produksi, bulan produksi, dan Grouping Insured.
 */
export function accrualReference(form: Pick<AccrualFormDraft, "account" | "month" | "groupings">) {
  const account = accrualAccount(form.account)
  const reports =
    account.code === "comm" ? "Reserve Basis" : "Laporan MOM dan Reserve Basis"
  return [
    `${reports} kolom ${account.report}`,
    `Rekap Produksi sub akun ${account.recap}`,
    `bulan produksi ${accrualMonthLabel(form.month)}`,
    `Grouping Insured ${form.groupings.join(", ")}`,
  ].join(" · ")
}

/** Nama file Word dan judul halaman cetak (nama file default Save as PDF). */
export const accrualFileName = (start: string, end: string) =>
  `form-accrual-marketing-${start}-sd-${end}`
