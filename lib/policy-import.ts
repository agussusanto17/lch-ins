/**
 * Upload polis dari Excel format sheet Per Polis Rekap Produksi (Agus dan Harry, 2 Desember 2026):
 * produksi teknik dari rekap asuransi masuk Database Polis, jadi ikut Rekap Produksi, report, dan
 * Cek Dobel.
 *
 * Satu baris = satu polis per asuransi. Baris dengan nomor dan tipe yang sama digabung jadi satu
 * polis dengan panel asuransinya (share dari premi). Baris kedua untuk polis dan asuransi yang sama
 * hanya dijumlah bila bernomor cicilan di kolom Instl. Tanpa nomor, polisnya ditahan dan barisnya
 * ditandai: cicilan bernominal sama tidak bisa dibedakan dari data dobel (Harry, 2 Desember 2026).
 * Nilai mengikuti tanda Rekap Produksi: pendapatan negatif, beban positif. Komisi dan EF disimpan
 * sebagai persen brokerage dan fee polis, jadi Rekap Produksi menghitung ulang nilai yang sama.
 */
import type { Fill, Workbook, Worksheet } from "exceljs"

import { FX, roundCents } from "./calc"
import type { Policy, PolicyType, PremiumInstallment } from "./data/types"
import type { CobOption, SourceOption } from "./form-options"
import { dateLong } from "./format"
import { MAX_INSTALLMENTS, installmentsError } from "./premium-installments"
import { cutoffDate, isMonthClosed, parseProductionMonth, productionMonthLabel } from "./production-cutoff"
import { duplicateFlags, type DuplicateCandidate } from "./production-duplicates"
import { RECAP_POLICY_HEADERS, RECAP_POLICY_SYSTEM_VALUES } from "./production-recap"
import { cellText, cellValue, parseParticipantAmount } from "./slip-participants"

/** Batas baris per file. Rekap asuransi sebulan bisa ribuan baris. */
export const POLICY_IMPORT_LIMIT = 10_000

/** Polis per simpan: satu transaksi per kelompok supaya tidak melewati batas waktu server. */
export const POLICY_SAVE_BATCH = 100

/** Kolom tambahan di ujung template, di luar sheet Per Polis. */
export const POLICY_TEMPLATE_EXTRA = [
  "Tanggal Berlaku",
  "TSI",
  "No. Polis Sebelumnya",
  "Instl",
  "Jatuh Tempo Cicilan",
  // Dasar Produksi OJK per polis (tim finance LCH, 23 Desember 2026).
  "COB OJK",
  "Lokasi Penempatan",
] as const

type ColumnKey =
  | "policyNo"
  | "certificateNo"
  | "type"
  | "start"
  | "end"
  | "effective"
  | "insured"
  | "grouping"
  | "cob"
  | "cover"
  | "insurer"
  | "currency"
  | "exchangeRate"
  | "object"
  | "sumInsured"
  | "previousPolicyNo"
  | "installment"
  | "installmentDue"
  | "paymentModel"
  | "productionYear"
  | "productionMonth"
  | "ojkClass"
  | "placementLocation"
  | "source"
  | MoneyKey

type MoneyKey =
  | "gross"
  | "discount"
  | "commission"
  | "fee"
  | "margin"
  | "sponsorship"
  | "cashback"
  | "commissionExpense"
  | "referralFee"
  | "lchPremiumExpense"
  | "marketingDiscount"

const MONEY_KEYS: readonly MoneyKey[] = [
  "gross",
  "discount",
  "commission",
  "fee",
  "margin",
  "sponsorship",
  "cashback",
  "commissionExpense",
  "referralFee",
  "lchPremiumExpense",
  "marketingDiscount",
]

interface ColumnDef {
  key: ColumnKey
  /** Judul di sheet Per Polis atau kolom tambahan template. */
  names: string[]
  /** Isinya wajib; kolom nilai diisi 0 bila tidak ada. */
  required?: boolean
  /** Kolomnya wajib ada, isinya boleh kosong (0): tanpa kolom ini nilainya hilang diam-diam. */
  present?: boolean
}

const COLUMNS: readonly ColumnDef[] = [
  { key: "policyNo", names: ["policyno"], required: true },
  { key: "certificateNo", names: ["CERTIFICATENO"] },
  { key: "type", names: ["tipe"], required: true },
  { key: "start", names: ["sdate"], required: true },
  { key: "end", names: ["edate"], required: true },
  // Bulan produksi seperti rekap LCH; kosong berarti otomatis dari tanggal mulai (cut off tanggal 5).
  { key: "productionYear", names: ["year's"] },
  { key: "productionMonth", names: ["bulan prod LCH"] },
  { key: "effective", names: ["Tanggal Berlaku"] },
  { key: "insured", names: ["insured"], required: true },
  { key: "grouping", names: ["Grouping Insured"] },
  { key: "cob", names: ["cob"], required: true },
  { key: "cover", names: ["toc"] },
  { key: "insurer", names: ["asuransi"], required: true },
  { key: "currency", names: ["currency"], required: true },
  // Kurs per polis untuk semua report (tim finance LCH, 23 Desember 2026), lihat `parseRate`.
  { key: "exchangeRate", names: ["rate"] },
  { key: "object", names: ["Object"] },
  { key: "sumInsured", names: ["TSI"] },
  { key: "previousPolicyNo", names: ["No. Polis Sebelumnya"] },
  { key: "installment", names: ["Instl"] },
  // Jadwal cicilan polis NEW dan RENEWAL (Agus, 4 Desember 2026), lihat `installmentSchedule`.
  { key: "installmentDue", names: ["Jatuh Tempo Cicilan"] },
  { key: "paymentModel", names: ["Model Pembayaran Premi"] },
  // Nama kolomnya sama dengan sheet Rekap Produksi LCH (tim finance LCH, 23 Desember 2026).
  { key: "ojkClass", names: ["COB OJK"] },
  { key: "placementLocation", names: ["Lokasi Penempatan"] },
  // Entitas LCH untuk Rekap Produksi dan Laporan MOM (tim finance LCH, 23 Desember 2026).
  { key: "source", names: ["Group New Source Rev"] },
  { key: "gross", names: ["Premium_Gross_OC"], required: true },
  // Wajib diisi, 0 bila tidak ada (Harry, 4 Desember 2026): kosong tidak lagi dibaca 0 diam-diam.
  { key: "discount", names: ["Premium_Discount_OC"], required: true },
  { key: "commission", names: ["Commission_OC"], required: true },
  { key: "fee", names: ["EF_OC"], required: true },
  { key: "margin", names: ["O/I-MARGIN_OC"], present: true },
  { key: "sponsorship", names: ["O/I-SPONSORSHIP_OC"], present: true },
  { key: "cashback", names: ["MARKETING-CASHBACK_OC"], present: true },
  { key: "commissionExpense", names: ["EXPENSE-COMMISIONS_OC"], present: true },
  { key: "referralFee", names: ["MARKETING-REFERRAL FEE_OC"], present: true },
  { key: "lchPremiumExpense", names: ["MARKETING-PREMI BEBAN LCH_OC"], present: true },
  { key: "marketingDiscount", names: ["MARKETING-DISCOUNT BEBAN LCH_OC"], present: true },
]

/** Kolom Per Polis yang diisi sistem di Rekap Produksi dan diabaikan saat upload. */
const IGNORED_HEADERS = new Set<string>(
  RECAP_POLICY_HEADERS.filter((h) => !COLUMNS.some((c) => c.names[0] === h))
)

/**
 * Sum insured Per Polis (bagian asuransi) dan PPh 23 diabaikan saat upload: TSI polis dari kolom TSI,
 * PPh 23 dihitung dari brokerage.
 */
const SYSTEM_VALUE_HEADERS = new Set(RECAP_POLICY_SYSTEM_VALUES.map((h) => h.toLowerCase()))

const headerKey = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim()

/** Indeks baris judul kolom: baris pertama dari 20 baris teratas yang memuat policyno; -1 bila tidak ada. */
const headerRowIndex = (rows: readonly unknown[][]) =>
  rows.slice(0, 20).findIndex((r) => r.some((c) => headerKey(cellText(c)) === "policyno"))

/** Polis di Database Polis yang dipakai saat membaca file. */
export type ExistingPolicy = Pick<
  Policy,
  | "id"
  | "policyNo"
  | "type"
  | "insuredName"
  | "cob"
  | "insurer"
  | "inceptionDate"
  | "expiryDate"
  | "currency"
  | "premium"
  | "slipPart"
  | "parentPolicyId"
  | "previousPolicyNo"
  | "placingSlipId"
>

/**
 * Deklarasi yang sudah ada, per polis induk. Cukup nomornya: jumlahnya ribuan per bulan, dan aturan
 * dobel membedakan deklarasi dari no. sertifikatnya, bukan dari isi lainnya.
 */
export interface ExistingDeclarations {
  parentPolicyId: string | null
  /** No. polis induk dari upload yang belum ada di sistem. */
  previousPolicyNo: string | null
  policyNos: string[]
}

/** Deklarasi per polis induk menjadi pembanding file seperti polis lain. */
export function existingDeclarations(groups: readonly ExistingDeclarations[]): ExistingPolicy[] {
  return groups.flatMap(({ policyNos, ...parent }) =>
    policyNos.map((policyNo) => ({
      ...parent,
      policyNo,
      type: "Deklarasi" as const,
      id: "",
      insuredName: "",
      cob: "",
      insurer: "",
      inceptionDate: "",
      expiryDate: "",
      currency: "",
      premium: 0,
      slipPart: null,
      placingSlipId: null,
    }))
  )
}

export interface PolicyImportContext {
  cobs: readonly CobOption[]
  /** Nama asuransi di Master Data. */
  insurers: readonly string[]
  /** Kode mata uang aktif. */
  currencies: readonly string[]
  /** Klien di Database Klien; grupnya mengisi Grouping Insured yang kosong di file. */
  clients: readonly { id: string; name: string; groupingInsured?: string | null }[]
  /** Lookup payment_model Master Data untuk kolom Model Pembayaran Premi. */
  paymentModels?: readonly { code: string; name: string }[]
  /** Klasifikasi OJK dan lokasi penempatan aktif di Master Data, untuk kolom dengan nama itu. */
  cobOjkClasses?: readonly { id: string; name: string }[]
  placementLocations?: readonly { id: string; name: string }[]
  /** Source (entitas LCH) aktif di Master Data, untuk kolom Group New Source Rev. */
  sources?: readonly SourceOption[]
  /**
   * Endorsement, pembatalan, dan deklarasi yang polis induknya tidak ada di sistem maupun di file tetap
   * disimpan, dengan no. polis induknya sebagai teks (tim finance LCH, 23 Desember 2026). Dipilih user
   * di dialog upload; tanpa pilihan itu barisnya ditolak, supaya salah ketik nomor ketahuan.
   */
  acceptMissingParents?: boolean
  /**
   * Tanggal WIB hari ini dan apakah pengunggah Admin: bulan produksi (year's, bulan prod LCH) yang
   * sudah ditutup hanya boleh diunggah Admin (cut off tanggal 5). Server memeriksa ulang.
   */
  today?: string
  admin?: boolean
  /** Polis yang sudah ada: nomor yang dilewati, polis induk, dan Cek Dobel. */
  policies: readonly ExistingPolicy[]
  /**
   * No. polis MOP (polis induk dari slip open cover). NEW bersertifikat di bawah nomor ini adalah
   * deklarasi; di bawah polis lain, sertifikat adalah bagian polis (kapal, lokasi, objek).
   */
  mopPolicyNos?: readonly string[]
}

export interface PolicyImportInsurer {
  insurer: string
  share: number
  role: "As Leader" | "As Member"
  additionalFeePct: number
}

/** Satu polis siap disimpan, nilai dalam mata uang polis. */
export interface PolicyImportDraft {
  /** Baris Excel polis ini, urut naik. */
  rows: number[]
  type: PolicyType
  policyNo: string
  /** No. polis induk untuk endorsement, pembatalan, dan deklarasi. */
  parentPolicyNo: string | null
  /** Polis induknya belum ada di sistem: nomornya disimpan sebagai teks, lihat `acceptMissingParents`. */
  parentAsText: boolean
  /** No. polis sebelumnya untuk renewal; boleh kosong. */
  previousPolicyNo: string | null
  insuredName: string
  clientId: string | null
  groupingInsured: string
  /**
   * Kode lookup payment_model (via_lch, direct) dari kolom Model Pembayaran Premi; hanya NEW dan
   * RENEWAL, kosong berarti belum diisi (Harry, 4 Desember 2026).
   */
  paymentModel: string | null
  /** Id Klasifikasi OJK dan lokasi penempatan Master Data; kosong berarti belum diisi. */
  cobOjkClassId: string | null
  placementLocationId: string | null
  /** Id Source Master Data dari Group New Source Rev; kosong berarti ikut polis induk atau klien. */
  sourceId: string | null
  /**
   * Jadwal cicilan dari kolom Instl dan Jatuh Tempo Cicilan, hanya NEW dan RENEWAL; kosong berarti
   * premi dibayar sekaligus. Lihat `installmentSchedule`.
   */
  premiumInstallments: PremiumInstallment[]
  /**
   * Bulan produksi "YYYY-MM" dari kolom year's dan bulan prod LCH; kosong berarti otomatis dari
   * tanggal mulai dengan cut off tanggal 5 (lib/production-cutoff.ts).
   */
  productionMonth: string | null
  /** Label COB seperti pilihan form polis. */
  cob: string
  typeOfCover: string
  inceptionDate: string
  expiryDate: string
  currency: string
  /** Kurs ke Rupiah dari kolom rate; null = kurs tetap report, atau polis IDR. */
  exchangeRate: number | null
  sumInsured: number
  riskLocation: string
  premium: number
  discountAmount: number
  brokeragePct: number
  additionalDiscountPct: number
  clientPremium: number | null
  sponsorshipAmount: number
  cashbackAmount: number
  commissionExpenseAmount: number
  referralFeeAmount: number
  lchPremiumExpenseAmount: number
  insurers: PolicyImportInsurer[]
  /** Tanda Cek Dobel dengan polis lain; polisnya tetap disimpan. */
  duplicate: string
}

/** Isian polis yang dikirim ke server: tanpa nomor baris Excel dan tanda dobel. */
export type PolicyImportSave = Omit<PolicyImportDraft, "rows" | "duplicate">

export const draftForSave = (d: PolicyImportDraft): PolicyImportSave =>
  Object.fromEntries(
    Object.entries(d).filter(([key]) => key !== "rows" && key !== "duplicate")
  ) as PolicyImportSave

/** Satu baris Excel yang gagal dan alasannya. */
export interface PolicyImportRowError {
  row: number
  message: string
}

export interface PolicyImportResult {
  /** Polis Baru dan Renewal lebih dulu, supaya polis induk di file tersimpan sebelum perubahannya. */
  drafts: PolicyImportDraft[]
  /** Nomor yang sudah ada di Database Polis; barisnya dilewati. */
  skipped: { rows: number[]; policyNo: string }[]
  /**
   * Baris yang sama persis dengan baris lain polis, asuransi, sertifikat, dan cicilan yang sama.
   * `held`: tanpa no. sertifikat atau cicilan, dobel tidak bisa dibedakan dari cicilan bernominal
   * sama, jadi polisnya ditahan; selain itu baris kedua tidak dihitung dan polisnya tetap disimpan.
   */
  duplicateRows: { row: number; sameAs: number; policyNo: string; held: boolean }[]
  /** Polis yang sertifikat NEW dan RENEWAL-nya digabung jadi satu polis Renewal. */
  mergedTypes: { policyNo: string; baru: number; renewal: number }[]
  /**
   * No. polis induk yang tidak ada di sistem maupun di file, dengan jumlah perubahannya. Perubahannya
   * ikut `drafts` bila `acceptMissingParents`, selain itu gagal.
   */
  missingParents: { policyNo: string; changes: number }[]
  /** Kesalahan per baris ("Baris N: ..."); polisnya tidak ikut disimpan. */
  errors: string[]
  /**
   * Alasan gagal per baris Excel, urut nomor baris: dasar file error yang diunduh user, baris merah
   * dengan kolom Keterangan Error (`markPolicyImportErrors`).
   */
  rowErrors: PolicyImportRowError[]
  /** Kesalahan tingkat file; seluruh file tidak diproses. */
  fileErrors: string[]
  /** Baris berisi yang dibaca. */
  read: number
  /**
   * Baris berisi yang disembunyikan di Excel (hidden atau tersaring filter). Tetap dibaca dan
   * disimpan seperti baris lain, jadi dialog upload memberi tahu jumlahnya (Agus, 6 Desember 2026).
   */
  hidden: number
  /** Baris yang gagal. */
  failed: number
}

/**
 * Tanggal sel Excel: sel tanggal, angka seri, "YYYY-MM-DD", atau teks "MM/DD/YYYY" seperti kolom
 * tanggal Rekap Produksi. Teks dibaca hari/bulan bila angka pertama lebih dari 12.
 */
export function parseRecapDate(value: unknown): string | null {
  const iso = (y: number, m: number, d: number) => {
    const date = new Date(Date.UTC(y, m - 1, d))
    if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
      return null
    }
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
  }
  const v = cellValue(value)
  if (v == null || v === "") return null
  if (v instanceof Date) {
    return Number.isNaN(v.getTime())
      ? null
      : iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate())
  }
  if (typeof v === "number") {
    // Angka seri Excel: hari sejak 30 Desember 1899. 0 adalah cara Rekap LCH menulis tanggal kosong,
    // bukan 30 Desember 1899 (Agus, 6 Desember 2026).
    if (v < 1) return null
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000)
    return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
  }
  const text = cellText(v)
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]))
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text)
  if (!m) return null
  const [a, b, year] = [Number(m[1]), Number(m[2]), Number(m[3])]
  return a > 12 ? iso(year, b, a) : iso(year, a, b)
}

/** Kode di depan nama, misalnya "D45BL00001 - " atau "03 - ", dibuang. */
export function stripCode(text: string) {
  return text.replace(/^(?=[A-Z0-9]*\d)[A-Z0-9]{2,15}\s+-\s+/i, "").trim()
}

const looseName = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim()

/** Nama inti asuransi tanpa PT, Asuransi, Tbk, dan tanda baca. */
const insurerCore = (name: string) =>
  looseName(name)
    .split(" ")
    .filter((w) => w && !["pt", "asuransi", "tbk", "persero"].includes(w))

/** Bentuk usaha di nama klien; di rekap finance sering tidak ditulis. */
const LEGAL_FORMS = new Set(["pt", "cv", "tbk", "persero"])

/** Nama klien tanpa bentuk usaha, plus PT atau CV-nya bila ditulis. */
function clientKey(name: string) {
  const words = looseName(name.replace(/[()]/g, " ")).split(" ")
  return {
    core: words.filter((w) => !LEGAL_FORMS.has(w)).join(" "),
    form: words.find((w) => w === "pt" || w === "cv") ?? null,
  }
}

/**
 * Pencari klien untuk nama tertanggung di file: nama persis, lalu nama yang sama tanpa PT, CV, dan Tbk
 * karena rekap finance menulis "MAJU JAYA" untuk klien "PT Maju Jaya" (tim finance LCH, 23 Desember
 * 2026). PT dan CV bernama sama adalah badan usaha berbeda. Nama yang cocok dengan lebih dari satu
 * klien tidak ditautkan.
 */
export function clientFinder<T extends { name: string }>(
  clients: readonly T[]
): (insuredName: string) => T | null {
  const byName = new Map<string, T[]>()
  const byCore = new Map<string, { client: T; form: string | null }[]>()
  for (const client of clients) {
    const name = looseName(client.name)
    byName.set(name, [...(byName.get(name) ?? []), client])
    const { core, form } = clientKey(client.name)
    if (core) byCore.set(core, [...(byCore.get(core) ?? []), { client, form }])
  }
  return (insuredName) => {
    const same = byName.get(looseName(insuredName))
    if (same) return same.length === 1 ? same[0] : null
    const { core, form } = clientKey(insuredName)
    const close = (byCore.get(core) ?? []).filter((c) => !form || !c.form || c.form === form)
    return close.length === 1 ? close[0].client : null
  }
}

/**
 * Nama asuransi Master Data untuk isian file: nama persis, nama inti ("Multi Artha Guna"), atau
 * singkatannya ("MAG") bila hanya satu asuransi yang cocok.
 */
export function matchInsurer(text: string, insurers: readonly string[]): string | null {
  const wanted = looseName(text)
  if (!wanted) return null
  const exact = insurers.find((name) => looseName(name) === wanted)
  if (exact) return exact
  const core = insurerCore(text).join(" ")
  const unique = (list: string[]) => (list.length === 1 ? list[0] : null)
  const byCore = unique(insurers.filter((name) => insurerCore(name).join(" ") === core))
  if (byCore) return byCore
  const compact = core.replace(/\s+/g, "")
  return unique(
    insurers.filter((name) => {
      const words = insurerCore(name)
      return words.length > 1 && words.map((w) => w[0]).join("") === compact
    })
  )
}

/**
 * Kode Model Pembayaran Premi untuk isian file: nama atau kode Master Data, atau singkatan yang
 * biasa ditulis ("Via LCH", "Direct", "Langsung"). Premi non direct ("Non Direct", "Tidak
 * langsung") dibayar via rekening LCH. Kosong atau tidak dikenal: null.
 */
export function matchPaymentModel(
  text: string,
  models: readonly { code: string; name: string }[]
): string | null {
  const wanted = looseName(text).replace(/_/g, " ")
  if (!wanted) return null
  const exact = models.find(
    (m) => looseName(m.name) === wanted || looseName(m.code).replace(/_/g, " ") === wanted
  )
  if (exact) return exact.code
  // "Non Direct" memuat kata direct, jadi bentuk ingkarnya diperiksa lebih dulu.
  const indirect = /\b(non|tidak|bukan)[\s-]*(direct|langsung)\b|\bnondirect\b/.test(wanted)
  const alias =
    indirect || /\blch\b/.test(wanted) ? "via_lch" : /\b(direct|langsung)\b/.test(wanted) ? "direct" : null
  return alias && models.some((m) => m.code === alias) ? alias : null
}

const rateText = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 6 })

/** Kurs tetap report selain IDR, misalnya "USD 16.200". */
const REPORT_RATES = Object.entries(FX)
  .filter(([code]) => code !== "IDR")
  .map(([code, rate]) => `${code} ${rateText(rate)}`)
  .join(", ")

/**
 * Kurs ke Rupiah dari kolom rate (tim finance LCH, 23 Desember 2026). Kosong atau 0 = kurs tetap
 * report. Ditolak bila lebih dari dua kali atau kurang dari separuh kurs tetapnya: "16.786" yang
 * terbaca 16,786 membuat nilai Rupiah polis itu seribu kali lebih kecil di semua report. Mata uang
 * tanpa kurs tetap wajib diisi, karena tanpa kurs nilainya terhitung 1:1.
 */
export function parseRate(
  value: unknown,
  currency: string
): { rate: number | null } | { error: string } {
  const report = FX[currency]
  if (isBlank(value)) {
    return report
      ? { rate: null }
      : { error: `rate kosong; ${currency} tidak punya kurs tetap report, isi nilai Rupiah untuk 1 ${currency}` }
  }
  const rate = parseParticipantAmount(cellValue(value))
  if (rate == null) return { error: "rate bukan angka" }
  if (currency === "IDR") {
    return rate === 1 ? { rate: null } : { error: `rate ${rateText(rate)} untuk IDR; isi 1 atau kosongkan` }
  }
  if (rate <= 0 || rate === 1 || (report && (rate > report * 2 || rate < report / 2))) {
    return {
      error: `rate ${rateText(rate)} untuk ${currency} tidak wajar${report ? ` (kurs tetap report ${rateText(report)})` : ""}; isi nilai Rupiah untuk 1 ${currency} tanpa pemisah ribuan`,
    }
  }
  return { rate }
}

/** Pilihan Master Data dengan nama yang sama, tanpa membedakan huruf besar, titik, dan koma. */
const matchName = <T extends { name: string }>(text: string, options: readonly T[] | undefined) =>
  options?.find((o) => looseName(o.name) === looseName(text)) ?? null

/**
 * Source Master Data untuk kolom Group New Source Rev: kode ("LCH-SG"), kode dan nama seperti Rekap
 * Produksi ("LCH-SG - LCH Insurance Brokers Pte Ltd"), atau nama persis. Nama yang mirip tidak
 * dipakai, karena nama kedua entitas LCH hampir sama.
 */
export function matchSource(text: string, sources: readonly SourceOption[] = []): SourceOption | null {
  const code = text.split(" - ")[0].trim().toLowerCase()
  return sources.find((s) => s.code?.toLowerCase() === code) ?? matchName(text, sources)
}

const paymentModelChoices = (models: readonly { name: string }[]) =>
  models.length ? models.map((m) => m.name).join(" atau ") : "isi daftarnya di Master Data"

/** COB Master Data dari kode ("03 - MARINE CARGO") atau namanya. */
export function matchCob(text: string, cobs: readonly CobOption[]): CobOption | null {
  const code = /^(\d{1,2})\b/.exec(text.trim())?.[1]
  if (code) {
    const byCode = cobs.find((c) => c.code === code.padStart(2, "0"))
    if (byCode) return byCode
  }
  const name = looseName(stripCode(text)).replace(/\s+/g, "")
  return cobs.find((c) => looseName(c.label).replace(/\s+/g, "") === name) ?? null
}

/** Type of cover: nama cover Master Data dari kode ("0401 - Marine Hull") atau nama, atau teksnya. */
export function matchCover(text: string, cob: CobOption): string {
  const code = /^(\d{3,4})\b/.exec(text.trim())?.[1]
  if (code) {
    const byCode = cob.covers.find((c) => c.code === code.padStart(4, "0"))
    if (byCode) return byCode.name
  }
  const name = stripCode(text)
  return cob.covers.find((c) => looseName(c.name) === looseName(name))?.name ?? name
}

const TYPE_NAMES: Record<string, PolicyType> = {
  new: "Baru",
  baru: "Baru",
  renewal: "Renewal",
  renew: "Renewal",
  endorse: "Endorsement",
  endorsement: "Endorsement",
  cancel: "Cancellation",
  cancellation: "Cancellation",
  pembatalan: "Cancellation",
  deklarasi: "Deklarasi",
  declaration: "Deklarasi",
}

/** Tipe polis dari kolom tipe Rekap Produksi. NEW bersertifikat bisa deklarasi, lihat `isDeclaration`. */
export function importType(text: string): PolicyType | null {
  return TYPE_NAMES[text.trim().toLowerCase()] ?? null
}

/** Nomor baris ringkas untuk preview: [2, 3, 4, 9] menjadi "2–4, 9". */
export function rowRanges(rows: readonly number[]) {
  const sorted = [...rows].sort((a, b) => a - b)
  const parts: string[] = []
  for (let i = 0; i < sorted.length; i++) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]))
    i = j
  }
  return parts.join(", ")
}

/** Kode COB Marine Cargo: sertifikat polis kargo adalah deklarasi MOP. */
const MARINE_CARGO_CODE = "03"

/**
 * NEW bersertifikat adalah deklarasi bila polisnya MOP di sistem, atau COB-nya Marine Cargo. COB lain
 * (kapal di polis hull, lokasi, objek) memakai no. sertifikat sebagai bagian polis (Harry, 4 Desember
 * 2026).
 */
export function isDeclaration(
  row: { certificateNo: string; policyNo: string; cobCode: string | null },
  mopNos: ReadonlySet<string>
) {
  if (!row.certificateNo) return false
  return mopNos.has(row.policyNo.toLowerCase()) || row.cobCode === MARINE_CARGO_CODE
}

/** Endorsement, pembatalan, dan deklarasi: induk di policyno, nomornya lihat `changePolicyNo`. */
const isChange = (type: PolicyType) =>
  type === "Endorsement" || type === "Cancellation" || type === "Deklarasi"

/** Sel kosong atau 0: Rekap LCH menulis tanggal dan no. sertifikat yang kosong sebagai 0. */
const isBlank = (value: unknown) => {
  const text = cellText(value)
  return text === "" || text === "0"
}

/** Alasan sdate atau edate tidak terbaca; 0 disebut kosong, bukan selisih periode antarbaris. */
function dateProblem(label: string, value: unknown) {
  const text = cellText(value)
  if (text === "") return `${label} kosong`
  return text === "0" ? `${label} kosong (0)` : `${label} bukan tanggal`
}

const CHANGE_CODE = { Endorsement: "END", Cancellation: "CANCEL" } as const

/**
 * No. polis endorsement dan pembatalan hasil upload (Agus, 6 Desember 2026), misalnya
 * 45013025028257/000001/END/2026-01. Rekap LCH tidak punya no. endorsement: CERTIFICATENO berisi
 * no. sertifikat yang diubah (000001 dipakai banyak polis) atau 0, dan urutan endorsementnya di kolom
 * eseqno yang tidak ada di sheet Per Polis. Nomor dari no. polis induk, no. sertifikat, dan bulan
 * produksi unik antarpolis dan sama setiap kali file yang sama diupload, jadi upload ulang dilewati.
 * Sheet Per Polis satu baris per polis per asuransi, jadi satu polis dan sertifikat cukup satu
 * endorsement per bulan produksi.
 */
export function changePolicyNo(
  parentNo: string,
  certificateNo: string,
  type: keyof typeof CHANGE_CODE,
  month: string
) {
  return [parentNo, certificateNo, CHANGE_CODE[type], month].filter(Boolean).join("/")
}

interface ParsedRow {
  row: number
  type: PolicyType
  policyNo: string
  /** No. sertifikat bagian polis Baru/Renewal (kapal, lokasi, objek); null = tanpa sertifikat. */
  part: string | null
  parentPolicyNo: string | null
  /**
   * Endorsement, pembatalan, dan deklarasi: tipe, polis induk, dan sertifikat, huruf kecil. Baris gagal
   * menahan semua baris lain dengan kunci yang sama, juga bila nomornya tidak bisa dibuat.
   */
  changeKey: string | null
  previousPolicyNo: string
  insuredName: string
  groupingInsured: string
  cob: CobOption
  coverText: string
  insurer: string
  currency: string
  /** Kurs ke Rupiah, lihat `parseRate`. */
  exchangeRate: number | null
  /** Kode lookup payment_model, lihat `matchPaymentModel`. */
  paymentModel: string | null
  cobOjkClassId: string | null
  placementLocationId: string | null
  sourceId: string | null
  /** Bulan produksi "YYYY-MM" dari year's dan bulan prod LCH, kosong = otomatis. */
  productionMonth: string | null
  start: string
  end: string
  effective: string | null
  object: string
  sumInsured: number | null
  /** Nomor cicilan dari kolom Instl; null = dibayar sekaligus. */
  installment: number | null
  /** Jatuh tempo cicilan ISO dari kolom Jatuh Tempo Cicilan; null = kosong. */
  installmentDue: string | null
  money: Record<MoneyKey, number>
}

const TYPE_ORDER: Record<PolicyType, number> = {
  Baru: 0,
  Renewal: 0,
  Endorsement: 1,
  Cancellation: 1,
  Deklarasi: 1,
}

/** Persen 6 desimal seperti kolom database; −0 menjadi 0. */
const pct = (value: number) => Math.round(value * 1e6) / 1e6 || 0

/**
 * Persen `amount` terhadap `base`. Nilai di file sudah dibulatkan ke sen, jadi persen hasil bagi
 * bisa melenceng di desimal terakhir (komisi 4,875% terbaca 4,874998%). Dipakai persen terpendek,
 * sampai 4 desimal, yang menghasilkan nilai yang sama sampai sen; selain itu hasil baginya.
 */
function pctOf(amount: number, base: number) {
  const exact = (amount / base) * 100
  for (let digits = 0; digits <= 4; digits++) {
    const f = 10 ** digits
    const short = Math.round(exact * f) / f
    if (roundCents((base * short) / 100) === roundCents(amount)) return pct(short)
  }
  return pct(exact)
}

/**
 * Baca isi sheet (larik baris, sel pertama = kolom A). Judul kolom dicari di 20 baris pertama;
 * baris kosong dilewati.
 */
export function policiesFromRows(
  rows: readonly unknown[][],
  context: PolicyImportContext,
  hiddenRows: ReadonlySet<number> = new Set()
): PolicyImportResult {
  const empty = (fileErrors: string[]): PolicyImportResult => ({
    drafts: [],
    skipped: [],
    duplicateRows: [],
    mergedTypes: [],
    missingParents: [],
    errors: [],
    rowErrors: [],
    fileErrors,
    read: 0,
    hidden: 0,
    failed: 0,
  })
  const headerIndex = headerRowIndex(rows)
  if (headerIndex < 0) {
    return empty(["Judul kolom policyno tidak ditemukan. Pakai template Per Polis dari tombol Template Excel."])
  }
  const header = rows[headerIndex].map((c) => headerKey(cellText(c)))
  // Format panjang menaruh nilai semua akun (COMM, sponsorship, cashback) di kolom komisi yang sama,
  // dipisah per baris; dibaca sebagai Per Polis, semuanya jadi komisi.
  if (header.includes("sub akun pnl")) {
    return empty([
      "File ini format panjang Rekap Produksi (satu baris per sub akun pnl). Pakai sheet Per Polis atau template dari tombol Template Excel: satu baris per polis per asuransi, nilai tiap akun di kolomnya.",
    ])
  }
  // Kolom nilai dengan nama lain (misalnya Premium_Commission_OC) akan terbaca 0.
  const unknownMoney = rows[headerIndex]
    .map((c) => cellText(c))
    .filter(
      (h) =>
        /_OC$/i.test(h) &&
        !SYSTEM_VALUE_HEADERS.has(headerKey(h)) &&
        !COLUMNS.some((c) => c.names.some((n) => headerKey(n) === headerKey(h)))
    )
  if (unknownMoney.length) {
    return empty([
      `Kolom nilai tidak dikenal: ${unknownMoney.join(", ")}. Pakai nama kolom dari template Per Polis.`,
    ])
  }
  const index = {} as Record<ColumnKey, number>
  const missing: string[] = []
  for (const col of COLUMNS) {
    const i = header.findIndex((h) => col.names.some((n) => headerKey(n) === h))
    index[col.key] = i
    if (i < 0 && (col.required || col.present)) missing.push(col.names[0])
  }
  if (missing.length) {
    return empty([`Kolom wajib belum ada: ${missing.join(", ")}. Pakai template Per Polis.`])
  }

  const dataRows = rows
    .map((values, i) => ({ values, row: i + 1 }))
    .slice(headerIndex + 1)
    .filter(({ values }) => values.some((c) => cellText(c) !== ""))
  if (dataRows.length > POLICY_IMPORT_LIMIT) {
    return empty([
      `File berisi ${dataRows.length.toLocaleString("id-ID")} baris, maksimal ${POLICY_IMPORT_LIMIT.toLocaleString("id-ID")} baris per file. Pecah filenya, misalnya per bulan.`,
    ])
  }

  const errors: string[] = []
  const failedRows = new Set<number>()
  // Alasan per baris untuk file error; daftar `errors` menyebut baris pertama polisnya saja.
  const rowMessages = new Map<number, string[]>()
  const note = (row: number, message: string) => {
    failedRows.add(row)
    const list = rowMessages.get(row) ?? []
    if (!list.includes(message)) rowMessages.set(row, [...list, message])
  }
  const fail = (rowNos: number | number[], message: string) => {
    const list = Array.isArray(rowNos) ? rowNos : [rowNos]
    list.forEach((r) => note(r, message))
    errors.push(`Baris ${list[0]}${list.length > 1 ? ` (dan ${list.length - 1} baris lain polis ini)` : ""}: ${message}`)
  }
  const currencies = new Set(context.currencies.map((c) => c.toUpperCase()))
  const existingByNo = new Map(context.policies.map((p) => [p.policyNo.toLowerCase(), p]))
  const policyNoById = new Map(context.policies.map((p) => [p.id, p.policyNo]))
  /** No. polis induk record yang sudah ada: dari tautannya, atau teksnya bila induknya belum ada di sistem. */
  const parentNoOf = (p: ExistingPolicy) =>
    (p.parentPolicyId ? policyNoById.get(p.parentPolicyId) : isChange(p.type) ? p.previousPolicyNo : null) ?? null
  const mopNos = new Set((context.mopPolicyNos ?? []).map((no) => no.toLowerCase()))
  // Nomor yang sudah ada dilewati sebelum isian lain diperiksa, supaya file yang sama bisa diupload ulang.
  const skippedByNo = new Map<string, { rows: number[]; policyNo: string }>()
  // Nomor polis yang punya baris gagal: polisnya tidak boleh tersimpan sebagian.
  const brokenNos = new Map<string, number>()

  // Tipe, polis, dan sertifikat semua baris lebih dulu: nomor deklarasi bergantung pada baris lain.
  const heads = dataRows.map(({ values }) => {
    const text = (key: ColumnKey) => (index[key] < 0 ? "" : cellText(values[index[key]]))
    const certificateNo = text("certificateNo") === "0" ? "" : text("certificateNo")
    const policyNoText = text("policyNo")
    const cob = matchCob(text("cob"), context.cobs)
    const baseType = importType(text("type"))
    const type =
      baseType === "Baru" &&
      isDeclaration({ certificateNo, policyNo: policyNoText, cobCode: cob?.code ?? null }, mopNos)
        ? "Deklarasi"
        : baseType
    return { certificateNo, policyNoText, cob, type }
  })
  // No. sertifikat deklarasi berulang per polis MOP (Rekap LCH Januari–Juni 2026: 926 nomor dipakai
  // lebih dari satu polis MOP), jadi sertifikat yang sama di bawah dua polis MOP di file ini, atau
  // yang nomornya sudah dipakai polis lain, disimpan dengan no. polis MOP di depannya.
  const mopsByCertificate = new Map<string, Set<string>>()
  for (const h of heads) {
    if (h.type !== "Deklarasi" || !h.policyNoText) continue
    const key = h.certificateNo.toLowerCase()
    mopsByCertificate.set(key, (mopsByCertificate.get(key) ?? new Set<string>()).add(h.policyNoText.toLowerCase()))
  }
  /** Nomor ini sudah tercatat sebagai perubahan bertipe sama di bawah polis induk ini. */
  const recorded = (no: string, type: PolicyType, parentNo: string) => {
    const p = existingByNo.get(no.toLowerCase())
    return p?.type === type && parentNoOf(p)?.toLowerCase() === parentNo.toLowerCase()
  }
  /**
   * No. polis yang disimpan. Perubahan polis memakai nomor yang sudah tercatat di bawah polis induk
   * yang sama, atau nomor di CERTIFICATENO yang diawali no. polis induknya (dari Rekap Produksi
   * sistem). Kosong bila nomornya belum bisa dibuat.
   */
  const numberFor = (type: PolicyType, parentNo: string, certificateNo: string, month: string | null) => {
    if (type === "Baru" || type === "Renewal") return parentNo
    if (!parentNo) return ""
    if (type === "Deklarasi") {
      const prefixed = `${parentNo}/${certificateNo}`
      if (recorded(certificateNo, type, parentNo)) return certificateNo
      if (existingByNo.has(prefixed.toLowerCase())) return prefixed
      const taken =
        existingByNo.has(certificateNo.toLowerCase()) ||
        (mopsByCertificate.get(certificateNo.toLowerCase())?.size ?? 0) > 1
      return taken ? prefixed : certificateNo
    }
    const own =
      certificateNo.length > parentNo.length &&
      certificateNo.toLowerCase().startsWith(parentNo.toLowerCase())
    if (certificateNo && (own || recorded(certificateNo, type, parentNo))) return certificateNo
    return month ? changePolicyNo(parentNo, certificateNo, type, month) : ""
  }

  const parsed: ParsedRow[] = []
  for (const [i, { values, row }] of dataRows.entries()) {
    const text = (key: ColumnKey) => (index[key] < 0 ? "" : cellText(values[index[key]]))
    const raw = (key: ColumnKey) => (index[key] < 0 ? null : values[index[key]])
    const problems: string[] = []

    const { certificateNo, policyNoText, cob, type } = heads[i]
    const typeText = text("type")
    if (!type) problems.push(typeText ? `tipe "${typeText}" tidak dikenal (NEW, RENEWAL, ENDORSE, CANCEL)` : "tipe kosong")
    if (!policyNoText) problems.push("policyno kosong")
    const effectiveRaw = raw("effective")
    const effective = isBlank(effectiveRaw) ? null : parseRecapDate(effectiveRaw)
    const production = parseProductionMonth(text("productionYear"), text("productionMonth"))
    const productionMonth = "month" in production ? production.month : null
    // Bulan di no. endorsement: bulan produksi, atau bulan Tanggal Berlaku bila keduanya kosong.
    const numberMonth = "error" in production ? null : (productionMonth ?? effective?.slice(0, 7) ?? null)
    const policyNo = type ? numberFor(type, policyNoText, certificateNo, numberMonth) : policyNoText
    const changeKey =
      type && isChange(type) && policyNoText ? `${type}|${policyNoText}|${certificateNo}`.toLowerCase() : null
    if (type && policyNo && existingByNo.has(policyNo.toLowerCase())) {
      const entry = skippedByNo.get(policyNo.toLowerCase()) ?? { rows: [], policyNo }
      entry.rows.push(row)
      skippedByNo.set(policyNo.toLowerCase(), entry)
      continue
    }
    if (policyNo.length > 100) problems.push("nomor polis maksimal 100 karakter")

    const start = parseRecapDate(raw("start"))
    const end = parseRecapDate(raw("end"))
    if (!start) problems.push(dateProblem("sdate", raw("start")))
    if (!end) problems.push(dateProblem("edate", raw("end")))
    if (!isBlank(effectiveRaw) && !effective) problems.push("Tanggal Berlaku bukan tanggal")
    if (type && isChange(type) && !effective) {
      problems.push("Tanggal Berlaku wajib untuk endorsement, pembatalan, dan deklarasi")
    }

    const insuredName = stripCode(text("insured"))
    if (!insuredName) problems.push("insured kosong")
    if (!cob) problems.push(text("cob") ? `COB "${text("cob")}" tidak ada di Master Data` : "cob kosong")
    const insurerText = text("insurer")
    const insurer = matchInsurer(insurerText, context.insurers)
    if (!insurer) {
      problems.push(
        insurerText
          ? `asuransi "${insurerText}" tidak ada di Master Data > Asuransi; tulis namanya persis`
          : "asuransi kosong"
      )
    }
    const currency = text("currency").toUpperCase()
    if (!currencies.has(currency)) {
      problems.push(currency ? `mata uang ${currency} tidak ada di Master Data` : "currency kosong")
    }
    const exchange = currencies.has(currency) ? parseRate(raw("exchangeRate"), currency) : { rate: null }
    if ("error" in exchange) problems.push(exchange.error)
    const paymentText = text("paymentModel")
    const paymentModel = matchPaymentModel(paymentText, context.paymentModels ?? [])
    if (paymentText && !paymentModel) {
      problems.push(
        `Model Pembayaran Premi "${paymentText}" tidak ada di Master Data (${paymentModelChoices(context.paymentModels ?? [])})`
      )
    }
    // 0 di Rekap LCH berarti kosong, sama dengan tanggal dan no. sertifikat.
    const ojkText = isBlank(raw("ojkClass")) ? "" : text("ojkClass")
    const ojkClass = ojkText ? matchName(ojkText, context.cobOjkClasses) : null
    if (ojkText && !ojkClass) {
      problems.push(`COB OJK "${ojkText}" tidak ada di Master Data > Klasifikasi OJK; tulis namanya persis`)
    }
    const locationText = isBlank(raw("placementLocation")) ? "" : text("placementLocation")
    const location = locationText ? matchName(locationText, context.placementLocations) : null
    if (locationText && !location) {
      problems.push(
        `Lokasi Penempatan "${locationText}" tidak ada di Master Data${context.placementLocations?.length ? ` (${context.placementLocations.map((l) => l.name).join(" atau ")})` : ""}`
      )
    }
    const sourceText = isBlank(raw("source")) ? "" : text("source")
    const source = sourceText ? matchSource(sourceText, context.sources) : null
    if (sourceText && !source) {
      const choices = (context.sources ?? []).map((s) => s.code ?? s.name).join(", ")
      problems.push(
        `Group New Source Rev "${sourceText}" tidak ada di Master Data${choices ? ` (${choices})` : ""}; isi kodenya, atau kosongkan supaya ikut cabang klien`
      )
    }

    if ("error" in production) problems.push(production.error)
    if (productionMonth && !context.admin && context.today && isMonthClosed(productionMonth, context.today)) {
      problems.push(
        `bulan produksi ${productionMonthLabel(productionMonth)} sudah ditutup (cut off ${dateLong(cutoffDate(productionMonth))}); kosongkan year's dan bulan prod LCH supaya masuk bulan produksi berjalan, atau minta Admin yang mengunggah`
      )
    }

    const money = {} as Record<MoneyKey, number>
    const blankMoney: string[] = []
    for (const key of MONEY_KEYS) {
      const value = raw(key)
      const amount = parseParticipantAmount(cellValue(value))
      const column = COLUMNS.find((c) => c.key === key)!
      if (amount == null && cellText(value) !== "") problems.push(`${column.names[0]} bukan angka`)
      if (column.required && cellText(value) === "") blankMoney.push(column.names[0])
      money[key] = amount ?? 0
    }
    if (blankMoney.length) problems.push(`${blankMoney.join(", ")} kosong; isi 0 bila tidak ada`)
    const tsiRaw = raw("sumInsured")
    const sumInsured = parseParticipantAmount(cellValue(tsiRaw))
    if (sumInsured == null && cellText(tsiRaw) !== "") problems.push("TSI bukan angka")
    const installmentText = text("installment")
    const installment = !installmentText || installmentText === "0" ? null : Number(installmentText)
    if (installment != null && (!Number.isInteger(installment) || installment < 1 || installment > 99)) {
      problems.push(`Instl "${installmentText}" harus nomor cicilan (1, 2, …) atau kosong`)
    }
    const dueRaw = raw("installmentDue")
    const installmentDue = isBlank(dueRaw) ? null : parseRecapDate(dueRaw)
    if (!isBlank(dueRaw) && !installmentDue) problems.push("Jatuh Tempo Cicilan bukan tanggal")

    if (problems.length || !type || !cob || !insurer || !start || !end) {
      fail(row, problems.join("; "))
      // Tanpa nomor (bulan tidak terbaca), semua perubahan polis induk dan sertifikat ini ditahan.
      const key = policyNo ? policyNo.toLowerCase() : changeKey
      if (key && !brokenNos.has(key)) brokenNos.set(key, row)
      continue
    }
    parsed.push({
      row,
      type,
      policyNo,
      part: isChange(type) ? null : certificateNo || null,
      parentPolicyNo: isChange(type) ? policyNoText : null,
      changeKey,
      previousPolicyNo: text("previousPolicyNo"),
      insuredName: insuredName.slice(0, 500),
      groupingInsured: text("grouping").slice(0, 200),
      cob,
      coverText: text("cover"),
      insurer,
      currency,
      exchangeRate: "rate" in exchange ? exchange.rate : null,
      paymentModel,
      cobOjkClassId: ojkClass?.id ?? null,
      placementLocationId: location?.id ?? null,
      sourceId: source?.id ?? null,
      productionMonth,
      start,
      end,
      effective,
      object: text("object").slice(0, 2000),
      sumInsured,
      installment,
      installmentDue,
      money,
    })
  }

  // Satu nomor satu polis. Baris lain dengan nomor yang sama adalah asuransi lain, cicilan, atau
  // sertifikat lain; sertifikat NEW dan RENEWAL satu no. polis digabung jadi satu polis.
  const groupKind = (type: PolicyType) => (isChange(type) ? type : "Polis")
  const groups = new Map<string, ParsedRow[]>()
  const kindsByNo = new Map<string, Set<string>>()
  for (const r of parsed) {
    const no = r.policyNo.toLowerCase()
    const key = `${groupKind(r.type)}|${no}`
    groups.set(key, [...(groups.get(key) ?? []), r])
    kindsByNo.set(no, new Set([...(kindsByNo.get(no) ?? []), groupKind(r.type)]))
  }

  const findClient = clientFinder(context.clients)

  const skipped: PolicyImportResult["skipped"] = [...skippedByNo.values()]
  const duplicateRows: PolicyImportResult["duplicateRows"] = []
  const mergedTypes: PolicyImportResult["mergedTypes"] = []
  const drafts: PolicyImportDraft[] = []
  for (const group of groups.values()) {
    const first = group[0]
    const rowNos = group.map((r) => r.row)
    if ((kindsByNo.get(first.policyNo.toLowerCase())?.size ?? 0) > 1) {
      fail(rowNos, `nomor ${first.policyNo} dipakai lebih dari satu tipe di file ini`)
      continue
    }
    const conflict = group.find(
      (r) =>
        r.start !== first.start ||
        r.end !== first.end ||
        r.effective !== first.effective ||
        r.currency !== first.currency ||
        r.cob.id !== first.cob.id ||
        (r.parentPolicyNo ?? "").toLowerCase() !== (first.parentPolicyNo ?? "").toLowerCase()
    )
    if (conflict) {
      fail(
        rowNos,
        `periode, Tanggal Berlaku, mata uang, COB, atau polis induk beda dengan baris ${conflict.row} untuk ${first.policyNo}`
      )
      continue
    }
    const brokenRow =
      brokenNos.get(first.policyNo.toLowerCase()) ?? (first.changeKey ? brokenNos.get(first.changeKey) : undefined)
    if (brokenRow != null) {
      fail(rowNos, `${first.policyNo}: baris ${brokenRow} polis ini gagal, jadi polisnya tidak disimpan`)
      continue
    }
    const { issues, repeats } = repeatIssues(group)
    if (issues.length) {
      for (const issue of issues) {
        const message = `${first.policyNo} ${issue.message}. Polisnya belum disimpan.`
        errors.push(`Baris ${issue.row}: ${message}`)
        note(issue.row, message)
        if (issue.sameAs != null) {
          duplicateRows.push({ row: issue.row, sameAs: issue.sameAs, policyNo: first.policyNo, held: true })
        }
      }
      const issueRows = issues.map((i) => i.row)
      for (const r of rowNos) {
        if (!issueRows.includes(r)) {
          note(r, `${first.policyNo} belum disimpan karena baris ${rowRanges(issueRows)}`)
        }
      }
      continue
    }
    // Sertifikat atau cicilan yang tertulis dua kali persis sama: baris keduanya tidak dihitung.
    for (const r of repeats) duplicateRows.push({ ...r, policyNo: first.policyNo, held: false })
    const repeated = new Set(repeats.map((r) => r.row))
    const counted = group.filter((r) => !repeated.has(r.row))
    const baru = new Set(counted.filter((r) => r.type === "Baru").map((r) => r.part))
    const renewal = new Set(counted.filter((r) => r.type === "Renewal").map((r) => r.part))
    if (baru.size && renewal.size) {
      mergedTypes.push({ policyNo: first.policyNo, baru: baru.size, renewal: renewal.size })
    }
    const draft = draftFromGroup(counted)
    if (typeof draft === "string") {
      fail(rowNos, `${first.policyNo}: ${draft}`)
      continue
    }
    const client = findClient(draft.insuredName)
    drafts.push({
      ...draft,
      clientId: client?.id ?? null,
      // Grouping Insured kosong di file memakai grup klien (4 Desember 2026). Perubahan polis tetap
      // kosong supaya report memakai grup polis induknya.
      groupingInsured:
        draft.groupingInsured || (isChange(draft.type) ? "" : client?.groupingInsured?.trim() || ""),
    })
  }

  // Polis induk perubahan: sudah di Database Polis, atau polis Baru/Renewal di file ini.
  const draftNos = new Map(
    drafts.filter((d) => !isChange(d.type)).map((d) => [d.policyNo.toLowerCase(), d])
  )
  // Baris pertama tiap polis Baru/Renewal di file ini, termasuk yang gagal.
  const masterRows = new Map<string, number>()
  heads.forEach((h, i) => {
    const no = h.policyNoText.toLowerCase()
    if (h.type && !isChange(h.type) && no && !masterRows.has(no)) masterRows.set(no, dataRows[i].row)
  })
  const missingParents = new Map<string, { policyNo: string; changes: number }>()
  const valid = drafts.filter((d) => {
    if (!d.parentPolicyNo) return true
    const parentKey = d.parentPolicyNo.toLowerCase()
    const existing = existingByNo.get(parentKey)
    const masterRow = masterRows.get(parentKey)
    if (!existing && masterRow != null && !draftNos.has(parentKey)) {
      fail(d.rows, `${d.policyNo}: polis induk ${d.parentPolicyNo} di baris ${masterRow} gagal; perbaiki polis induknya dulu`)
      return false
    }
    if (!existing && masterRow == null) {
      const entry = missingParents.get(parentKey) ?? { policyNo: d.parentPolicyNo, changes: 0 }
      missingParents.set(parentKey, { ...entry, changes: entry.changes + 1 })
      if (context.acceptMissingParents) {
        d.parentAsText = true
        return true
      }
    }
    if (d.type === "Deklarasi") {
      if (
        !existing ||
        (existing.type !== "Baru" && existing.type !== "Renewal") ||
        !existing.placingSlipId ||
        (context.mopPolicyNos && !mopNos.has(existing.policyNo.toLowerCase()))
      ) {
        fail(
          d.rows,
          `${d.policyNo}: polis MOP ${d.parentPolicyNo} belum ada di Policy Database; deklarasi hanya bisa di bawah polis MOP dari slip open cover`
        )
        return false
      }
      if (d.inceptionDate < existing.inceptionDate || d.inceptionDate > existing.expiryDate) {
        fail(d.rows, `${d.policyNo}: Tanggal Berlaku di luar periode polis MOP ${existing.policyNo}`)
        return false
      }
      return true
    }
    if (!existing && !draftNos.has(parentKey)) {
      fail(
        d.rows,
        `${d.policyNo}: polis induk ${d.parentPolicyNo} belum ada di Policy Database; masukkan polisnya ke file ini (tipe NEW atau RENEWAL) atau catat dulu`
      )
      return false
    }
    return true
  })

  valid.sort(
    (a, b) =>
      TYPE_ORDER[a.type] - TYPE_ORDER[b.type] ||
      a.inceptionDate.localeCompare(b.inceptionDate) ||
      a.rows[0] - b.rows[0]
  )

  // Cek Dobel dengan aturan Rekap Produksi: isi sama dengan nomor berbeda, di database atau di file.
  const candidates: DuplicateCandidate[] = [
    ...context.policies.map((p) => ({
      policyNo: p.policyNo,
      type: p.type,
      insuredName: p.insuredName,
      cob: p.cob,
      inceptionDate: p.inceptionDate,
      expiryDate: p.expiryDate,
      currency: p.currency,
      premium: p.premium,
      insurer: p.insurer,
      slipPart: p.slipPart ?? null,
      parent: parentNoOf(p),
    })),
    ...valid.map((d) => ({
      policyNo: d.policyNo,
      type: d.type,
      insuredName: d.insuredName,
      cob: d.cob,
      inceptionDate: d.inceptionDate,
      expiryDate: d.expiryDate,
      currency: d.currency,
      premium: d.premium,
      insurer: d.insurers[0]?.insurer ?? null,
      slipPart: null,
      parent: d.parentPolicyNo,
    })),
  ]
  const flags = duplicateFlags(candidates)
  valid.forEach((d, i) => {
    d.duplicate = flags[context.policies.length + i]
  })

  const read = dataRows.length
  return {
    drafts: valid,
    skipped,
    duplicateRows,
    mergedTypes,
    missingParents: [...missingParents.values()],
    errors: mergeRowErrors(errors),
    rowErrors: [...rowMessages.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([row, list]) => ({ row, message: list.join("; ") })),
    fileErrors: [],
    read,
    hidden: dataRows.filter(({ row }) => hiddenRows.has(row)).length,
    failed: failedRows.size,
  }
}

/**
 * Pesan yang sama untuk banyak baris digabung jadi satu, misalnya "Baris 2–245: EF_OC kosong; …",
 * supaya kolom yang lupa diisi di seluruh file tidak jadi ratusan baris pesan.
 */
export function mergeRowErrors(errors: readonly string[]) {
  const rowsByMessage = new Map<string, number[]>()
  const out: (string | { message: string })[] = []
  for (const e of errors) {
    const m = /^Baris (\d+): ([\s\S]*)$/.exec(e)
    if (!m) {
      out.push(e)
      continue
    }
    const rows = rowsByMessage.get(m[2])
    if (rows) {
      rows.push(Number(m[1]))
      continue
    }
    rowsByMessage.set(m[2], [Number(m[1])])
    out.push({ message: m[2] })
  }
  return out.map((e) =>
    typeof e === "string" ? e : `Baris ${rowRanges(rowsByMessage.get(e.message)!)}: ${e.message}`
  )
}

const sameMoney = (a: ParsedRow, b: ParsedRow) =>
  MONEY_KEYS.every((key) => roundCents(a.money[key]) === roundCents(b.money[key]))

/** Sertifikat dan nomor cicilan satu baris; kosong = baris itu mewakili seluruh polis. */
const rowIdentity = (r: ParsedRow) =>
  r.part == null && r.installment == null ? null : `${r.part ?? ""}|${r.installment ?? ""}`

/**
 * Baris kedua untuk polis dan asuransi yang sama. Sertifikat (CERTIFICATENO) atau cicilan (Instl)
 * yang berbeda dijumlah. Sertifikat dan cicilan yang sama dengan nilai sama persis adalah dobel: baris
 * keduanya tidak dihitung (`repeats`). Tanpa sertifikat dan cicilan, baris kembar ditahan (`issues`)
 * supaya user yang memutuskan: di rekap Januari-Juni 2026, 52 dari 54 baris bernilai kembar adalah
 * cicilan sah, jadi menjumlah maupun membuang diam-diam sama-sama salah.
 */
function repeatIssues(group: readonly ParsedRow[]): {
  issues: { row: number; message: string; sameAs: number | null }[]
  repeats: { row: number; sameAs: number }[]
} {
  const issues = new Map<number, { row: number; message: string; sameAs: number | null }>()
  const repeats: { row: number; sameAs: number }[] = []
  const report = (row: number, message: string, sameAs: number | null = null) => {
    if (!issues.has(row)) issues.set(row, { row, message, sameAs })
  }
  const byInsurer = new Map<string, ParsedRow[]>()
  for (const r of group) byInsurer.set(r.insurer, [...(byInsurer.get(r.insurer) ?? []), r])
  for (const list of byInsurer.values()) {
    const blank = list.filter((r) => rowIdentity(r) == null)
    if (blank.length && blank.length < list.length) {
      for (const r of blank) {
        report(r.row, "CERTIFICATENO dan Instl-nya kosong, padahal baris lain polis dan asuransi yang sama terisi; isi nomornya, atau hapus baris ini bila itu totalnya")
      }
      continue
    }
    list.forEach((r, i) => {
      const before = list.slice(0, i).filter((x) => rowIdentity(x) === rowIdentity(r))
      if (!before.length) return
      const same = before.find((x) => sameMoney(x, r))
      if (same && rowIdentity(r) != null) {
        repeats.push({ row: r.row, sameAs: same.row })
        return
      }
      if (same) {
        report(
          r.row,
          `sama persis dengan baris ${same.row} (dobel). Hapus salah satu; bila itu cicilan atau objek lain, isi kolom Instl atau CERTIFICATENO`,
          same.row
        )
        return
      }
      const twin = before[0]
      const zero = [r, twin].find((x) => x.money.gross === 0 && x.money.commission !== 0)
      const other = zero === r ? twin : r
      if (zero && roundCents(other.money.fee) === roundCents(zero.money.commission)) {
        report(
          zero.row,
          `premi 0 dan Commission_OC ${zero.money.commission.toLocaleString("id-ID")} sama dengan EF_OC baris ${other.row}: EF itu sudah tercatat di sana, hapus baris ini`
        )
      } else if (zero) {
        report(
          zero.row,
          `premi 0 tapi Commission_OC terisi. Bila itu EF, pindahkan nilainya ke EF_OC baris ${other.row} lalu hapus baris ini`
        )
      } else {
        report(
          r.row,
          rowIdentity(r) == null
            ? `memakai polis dan asuransi yang sama dengan baris ${twin.row}, tapi nilainya beda. Gabungkan jadi satu baris, atau isi kolom Instl (cicilan) atau CERTIFICATENO (objek)`
            : `memakai sertifikat dan cicilan yang sama dengan baris ${twin.row}, tapi nilainya beda; perbaiki salah satunya`
        )
      }
    })
  }
  return { issues: [...issues.values()].sort((a, b) => a.row - b.row), repeats }
}

/** Isian yang sama di semua baris polis, null bila semua kosong, undefined bila isinya berbeda. */
function oneValue<T extends string | number>(values: readonly (T | null)[]): T | null | undefined {
  const filled = new Set(values.filter((v): v is T => v != null))
  return filled.size > 1 ? undefined : ([...filled][0] ?? null)
}

/**
 * Satu polis dari baris-barisnya: panel asuransi dengan share dari premi, persen brokerage dan fee
 * dari nilai komisi dan EF, serta pendapatan dan beban lain. Mengembalikan pesan bila nilainya tidak
 * bisa dicatat sebagai polis.
 */
function draftFromGroup(group: readonly ParsedRow[]): Omit<PolicyImportDraft, "clientId"> | string {
  const first = group[0]
  const byInsurer = new Map<string, Record<MoneyKey, number>>()
  for (const r of group) {
    const sums = byInsurer.get(r.insurer) ?? (Object.fromEntries(MONEY_KEYS.map((k) => [k, 0])) as Record<MoneyKey, number>)
    for (const key of MONEY_KEYS) sums[key] += r.money[key]
    byInsurer.set(r.insurer, sums)
  }
  const lines = [...byInsurer.entries()].map(([insurer, m]) => ({
    insurer,
    m: Object.fromEntries(MONEY_KEYS.map((k) => [k, roundCents(m[k])])) as Record<MoneyKey, number>,
  }))
  const total = (key: MoneyKey) => roundCents(lines.reduce((s, l) => s + l.m[key], 0))
  const premium = total("gross")
  // Sertifikat NEW dan RENEWAL satu no. polis: satu polis Renewal.
  const type = group.some((r) => r.type === "Renewal") ? "Renewal" : first.type
  const production = type === "Baru" || type === "Renewal" || type === "Deklarasi"

  // Share dari premi tiap asuransi; tanpa premi dibagi rata.
  if (premium !== 0 && lines.some((l) => l.m.gross === 0 || Math.sign(l.m.gross) !== Math.sign(premium))) {
    return "premi tiap asuransi harus searah dan tidak 0 supaya share-nya bisa dihitung"
  }
  const shares = lines.map((l) => (premium !== 0 ? pct((l.m.gross / premium) * 100) : pct(100 / lines.length)))
  shares[shares.length - 1] = pct(100 - shares.slice(0, -1).reduce((s, x) => s + x, 0))
  if (shares.some((s) => s <= 0 || s > 100)) return "share asuransi tidak bisa dihitung dari premi"
  const leaderIndex = shares.indexOf(Math.max(...shares))

  const insurers: PolicyImportInsurer[] = []
  for (const [i, l] of lines.entries()) {
    const fee = l.m.fee
    if (fee !== 0 && l.m.gross === 0) return `EF ${l.insurer} ada tanpa premi`
    const feePct = l.m.gross === 0 ? 0 : pctOf(-fee, l.m.gross)
    if (feePct < 0 || feePct > 100) {
      return `EF ${l.insurer} harus searah dengan premi (pendapatan ditulis negatif) dan maksimal 100%`
    }
    insurers.push({
      insurer: l.insurer,
      share: shares[i],
      role: i === leaderIndex ? "As Leader" : "As Member",
      additionalFeePct: feePct,
    })
  }
  // Leader lebih dulu, seperti panel asuransi form polis.
  insurers.sort((a, b) => (a.role === b.role ? b.share - a.share : a.role === "As Leader" ? -1 : 1))

  const commission = total("commission")
  if (commission !== 0 && premium === 0) return "komisi ada tanpa premi"
  const brokeragePct = premium === 0 ? 0 : pctOf(-commission, premium)
  if (brokeragePct < 0 || brokeragePct > 100) {
    return "komisi harus searah dengan premi (pendapatan ditulis negatif) dan maksimal 100% premi"
  }

  const discountAmount = roundCents(-total("discount"))
  // Server mencatat deklarasi tanpa diskon; premi deklarasi dihitung per pengiriman.
  if (discountAmount !== 0 && type === "Deklarasi") return "deklarasi MOP tidak berdiskon"
  if (
    discountAmount !== 0 &&
    (Math.sign(discountAmount) !== Math.sign(premium) || Math.abs(discountAmount) > Math.abs(premium))
  ) {
    return "diskon ditulis negatif (potongan) dan tidak melebihi premi"
  }

  const margin = total("margin")
  if (margin !== 0 && type !== "Deklarasi") return "O/I-MARGIN hanya untuk deklarasi MOP"
  const clientPremium = margin === 0 ? null : roundCents(premium - margin)
  if (clientPremium != null && clientPremium < 0) return "O/I-MARGIN membuat premi tagihan ke klien negatif"

  const marketingDiscount = total("marketingDiscount")
  // Deklarasi MOP ikut additional discount slip open cover (4 Desember 2026).
  if (marketingDiscount !== 0 && type !== "Baru" && type !== "Renewal" && type !== "Deklarasi") {
    return "MARKETING-DISCOUNT BEBAN LCH hanya untuk polis NEW, RENEWAL, dan deklarasi MOP"
  }
  if (marketingDiscount !== 0 && premium === 0) return "MARKETING-DISCOUNT BEBAN LCH ada tanpa premi"
  const additionalDiscountPct = premium === 0 ? 0 : pctOf(marketingDiscount, premium)
  if (additionalDiscountPct < 0 || additionalDiscountPct > 100) {
    return "MARKETING-DISCOUNT BEBAN LCH ditulis positif (beban) dan maksimal 100% premi"
  }

  const sponsorshipAmount = roundCents(-total("sponsorship"))
  const expenses = {
    cashbackAmount: total("cashback"),
    commissionExpenseAmount: total("commissionExpense"),
    referralFeeAmount: total("referralFee"),
    lchPremiumExpenseAmount: total("lchPremiumExpense"),
  }
  if (production && sponsorshipAmount < 0) return "O/I-SPONSORSHIP ditulis negatif (pendapatan)"
  if (production && Object.values(expenses).some((v) => v < 0)) {
    return "beban (cashback, beban komisi, referral fee, premi beban LCH) ditulis positif"
  }

  const inceptionDate = first.effective ?? first.start
  if (first.end < inceptionDate) return "edate sebelum tanggal mulai"
  if (new Set(group.map((r) => r.productionMonth ?? "")).size > 1) {
    return "year's dan bulan prod LCH berbeda antar baris polis ini; satu polis satu bulan produksi"
  }
  // Endorsement, pembatalan, dan deklarasi tidak punya jadwal cicilan sendiri, sama dengan form polis.
  const premiumInstallments = type === "Baru" || type === "Renewal" ? installmentSchedule(group) : []
  if (typeof premiumInstallments === "string") return premiumInstallments

  const cobOjkClassId = oneValue(group.map((r) => r.cobOjkClassId))
  const placementLocationId = oneValue(group.map((r) => r.placementLocationId))
  if (cobOjkClassId === undefined || placementLocationId === undefined) {
    return "COB OJK atau Lokasi Penempatan berbeda antar baris polis ini; satu polis satu isian"
  }
  const sourceId = oneValue(group.map((r) => r.sourceId))
  if (sourceId === undefined) {
    return "Group New Source Rev berbeda antar baris polis ini; satu polis satu source"
  }
  const exchangeRate = oneValue(group.map((r) => r.exchangeRate))
  if (exchangeRate === undefined) return "rate berbeda antar baris polis ini; satu polis satu kurs"

  const cover = group.find((r) => r.coverText)?.coverText ?? ""
  const sumInsured = group.find((r) => r.sumInsured != null)?.sumInsured ?? 0
  if ((type === "Baru" || type === "Renewal") && sumInsured < 0) return "TSI polis baru dan renewal tidak boleh negatif"

  return {
    rows: group.map((r) => r.row).sort((a, b) => a - b),
    type,
    policyNo: first.policyNo,
    parentPolicyNo: first.parentPolicyNo,
    parentAsText: false,
    previousPolicyNo:
      type === "Renewal" ? (group.find((r) => r.previousPolicyNo)?.previousPolicyNo.slice(0, 100) || null) : null,
    insuredName: first.insuredName,
    groupingInsured: group.find((r) => r.groupingInsured)?.groupingInsured ?? "",
    // Perubahan polis dan deklarasi mengikuti model pembayaran polis induknya.
    paymentModel:
      type === "Baru" || type === "Renewal"
        ? (group.find((r) => r.paymentModel)?.paymentModel ?? null)
        : null,
    // Kosong di perubahan polis: Produksi OJK memakai isian polis induknya.
    cobOjkClassId,
    placementLocationId,
    sourceId,
    premiumInstallments,
    productionMonth: first.productionMonth,
    cob: first.cob.label,
    typeOfCover: cover ? matchCover(cover, first.cob).slice(0, 200) : "",
    inceptionDate,
    expiryDate: first.end,
    currency: first.currency,
    exchangeRate,
    sumInsured: roundCents(sumInsured),
    riskLocation: group.find((r) => r.object)?.object ?? "",
    premium,
    discountAmount,
    brokeragePct,
    additionalDiscountPct,
    clientPremium,
    sponsorshipAmount,
    ...expenses,
    insurers,
    duplicate: "",
  }
}

/**
 * Jadwal cicilan polis NEW dan RENEWAL dari kolom Instl dan Jatuh Tempo Cicilan (Agus, 4 Desember
 * 2026). Persen tiap cicilan = premi setelah diskon cicilan itu ÷ premi setelah diskon polis, seperti
 * jadwal di form polis, jadi nominal cicilan di sistem sama dengan file. Tanpa jatuh tempo, atau
 * hanya satu nomor cicilan, premi dicatat dibayar sekaligus seperti sebelumnya. Mengembalikan pesan
 * bila jadwalnya tidak bisa dicatat.
 */
function installmentSchedule(group: readonly ParsedRow[]): PremiumInstallment[] | string {
  const numbers = [...new Set(group.flatMap((r) => (r.installment == null ? [] : [r.installment])))].sort(
    (a, b) => a - b
  )
  if (numbers.length < 2 || !group.some((r) => r.installmentDue)) return []
  const blank = group.find((r) => r.installment == null)
  if (blank) {
    return `baris ${blank.row} tanpa Instl, padahal polis ini dicicil (Jatuh Tempo Cicilan terisi); isi Instl di semua baris polis ini`
  }
  if (numbers.length > MAX_INSTALLMENTS) {
    return `cicilan maksimal ${MAX_INSTALLMENTS} kali, polis ini ${numbers.length} cicilan`
  }
  // Dasar persen: premi setelah diskon; tanpa itu premi bruto; tanpa premi dibagi rata.
  const net = (r: ParsedRow) => r.money.gross + r.money.discount
  const gross = (r: ParsedRow) => r.money.gross
  const sum = (list: readonly ParsedRow[], value: (r: ParsedRow) => number) =>
    roundCents(list.reduce((s, r) => s + value(r), 0))
  const basis = sum(group, net) !== 0 ? net : sum(group, gross) !== 0 ? gross : null
  const total = basis ? sum(group, basis) : 0
  const rows: PremiumInstallment[] = []
  for (const [i, no] of numbers.entries()) {
    const list = group.filter((r) => r.installment === no)
    const dues = [...new Set(list.flatMap((r) => (r.installmentDue ? [r.installmentDue] : [])))].sort()
    if (!dues.length) {
      return `Jatuh Tempo Cicilan Instl ${no} kosong; isi jatuh tempo semua cicilan, atau kosongkan semuanya bila premi dibayar sekaligus`
    }
    if (dues.length > 1) {
      return `Jatuh Tempo Cicilan Instl ${no} beda antar baris (${dues.map(dateLong).join(", ")}); satu cicilan satu jatuh tempo untuk semua asuransi dan sertifikat`
    }
    const pct = basis ? (sum(list, basis) / total) * 100 : 100 / numbers.length
    rows.push({ no: i + 1, dueDate: dues[0], pct: Math.round(pct * 1e10) / 1e10 })
  }
  // Cicilan terakhir menampung pembulatan supaya jumlahnya tepat 100%.
  const before = rows.slice(0, -1).reduce((s, r) => s + r.pct, 0)
  rows[rows.length - 1].pct = Math.round((100 - before) * 1e10) / 1e10
  const error = installmentsError(rows)
  return error ? `jadwal cicilan dari Instl dan Jatuh Tempo Cicilan: ${error}` : rows
}

/** Sheet yang dibaca upload: Per Polis, atau sheet pertama. */
export function policyImportSheet(wb: Workbook): Worksheet | undefined {
  return wb.getWorksheet("Per Polis") ?? wb.worksheets[0]
}

/** Isi sheet sebagai larik baris, termasuk baris kosong: indeks + 1 = nomor baris Excel. */
export function sheetRows(ws: Worksheet | undefined): unknown[][] {
  const rows: unknown[][] = []
  ws?.eachRow({ includeEmpty: true }, (row, n) => {
    rows[n - 1] = (row.values as unknown[]).slice(1)
  })
  return Array.from(rows, (r) => r ?? [])
}

/** Nomor baris Excel yang disembunyikan, baik hidden manual maupun tersaring filter. */
export function hiddenSheetRows(ws: Worksheet | undefined): Set<number> {
  const hidden = new Set<number>()
  ws?.eachRow({ includeEmpty: true }, (row, n) => {
    if (row.hidden) hidden.add(n)
  })
  return hidden
}

/** Judul kolom alasan gagal di file error; diabaikan saat file itu diupload ulang. */
export const POLICY_IMPORT_ERROR_HEADER = "Keterangan Error"
/** Merah muda dengan teks merah tua, seperti format "Light Red Fill with Dark Red Text" Excel. */
const ERROR_FILL = "FFFFC7CE"
const ERROR_TEXT = "FF9C0006"
const errorFill: Fill = { type: "pattern", pattern: "solid", fgColor: { argb: ERROR_FILL } }

/**
 * File error untuk user (Agus, 4 Desember 2026): workbook yang diupload dengan baris gagal diwarnai
 * merah dan alasannya di kolom Keterangan Error, jadi user cukup memperbaiki baris merah lalu
 * mengupload ulang file yang sama; polis yang sudah tersimpan dilewati. Tanda dari file error
 * sebelumnya dihapus dulu, supaya baris yang sudah benar tidak merah lagi. Baris gagal yang
 * disembunyikan di file user (hidden atau filter) ditampilkan lagi, supaya jumlah baris merah yang
 * terlihat sama dengan angka Gagal di dialog (Agus, 6 Desember 2026). Mengembalikan false bila
 * sheet atau judul kolomnya tidak ditemukan.
 *
 * Style sel hasil load ExcelJS dipakai bersama sel lain yang formatnya sama, jadi tiap sel diberi
 * objek style baru; mengubah `cell.fill` langsung ikut mewarnai sel lain.
 */
export function markPolicyImportErrors(wb: Workbook, rowErrors: readonly PolicyImportRowError[]) {
  const ws = policyImportSheet(wb)
  const rows = sheetRows(ws)
  const headerIndex = headerRowIndex(rows)
  if (!ws || headerIndex < 0) return false
  const errorKey = headerKey(POLICY_IMPORT_ERROR_HEADER)
  const existing = rows[headerIndex].findIndex((c) => headerKey(cellText(c)) === errorKey)
  if (existing >= 0) {
    ws.eachRow((row, n) => {
      if (n <= headerIndex + 1) return
      row.getCell(existing + 1).value = null
      row.eachCell((cell) => {
        if ((cell.fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb === ERROR_FILL) {
          cell.style = { ...cell.style, fill: { type: "pattern", pattern: "none" } }
        }
      })
    })
  }
  // Kolom baru di kanan kolom terakhir yang berisi, supaya tidak menimpa isian user.
  const lastUsed = rows.reduce((max, r) => {
    for (let i = r.length - 1; i >= max; i--) {
      if (i !== existing && cellText(r[i]) !== "") return i + 1
    }
    return max
  }, 0)
  const column = existing >= 0 ? existing + 1 : lastUsed + 1
  const header = ws.getRow(headerIndex + 1).getCell(column)
  header.value = POLICY_IMPORT_ERROR_HEADER
  header.style = { ...header.style, font: { bold: true, color: { argb: ERROR_TEXT } }, fill: errorFill }
  ws.getColumn(column).width = 80
  for (const { row, message } of rowErrors) {
    const line = ws.getRow(row)
    line.hidden = false
    for (let c = 1; c <= column; c++) {
      const cell = line.getCell(c)
      cell.style = { ...cell.style, fill: errorFill }
    }
    const cell = line.getCell(column)
    cell.value = message
    cell.style = {
      ...cell.style,
      font: { color: { argb: ERROR_TEXT } },
      alignment: { wrapText: true, vertical: "top" },
    }
  }
  return true
}

/** Template upload: sheet Per Polis Rekap Produksi plus kolom tambahan, dan sheet Petunjuk. */
export function fillPolicyImportTemplate(wb: Workbook) {
  const ws = wb.addWorksheet("Per Polis")
  // Sum insured bagian asuransi dan PPh 23 tidak dibaca; TSI polis diisi di kolom TSI.
  const headers = [
    ...RECAP_POLICY_HEADERS.filter((h) => !SYSTEM_VALUE_HEADERS.has(h.toLowerCase())),
    ...POLICY_TEMPLATE_EXTRA,
  ]
  const required = new Set(COLUMNS.filter((c) => c.required).map((c) => c.names[0]))
  const row = ws.getRow(1)
  headers.forEach((h, i) => {
    const cell = row.getCell(i + 1)
    cell.value = h
    cell.font = { bold: true, color: IGNORED_HEADERS.has(h) ? { argb: "FF7F7F7F" } : undefined }
    const fill = IGNORED_HEADERS.has(h) ? "FFE7E6E6" : required.has(h) ? "FFFFF2CC" : null
    if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } }
    ws.getColumn(i + 1).width = h === "insured" || h === "Object" ? 36 : Math.max(14, h.length + 2)
  })
  ws.views = [{ state: "frozen", ySplit: 1 }]

  const help = wb.addWorksheet("Petunjuk")
  help.getColumn(1).width = 34
  help.getColumn(2).width = 110
  const lines: [string, string][] = [
    ["Upload polis", "Satu baris = satu polis per asuransi, sama dengan sheet Per Polis di Rekap Produksi. Polis co-insurance: satu baris per asuransi dengan no. polis yang sama; share dihitung dari Premium_Gross_OC."],
    ["Kolom kuning", "Wajib diisi. Kolom nilai yang kuning (Premium_Gross_OC, Premium_Discount_OC, Commission_OC, EF_OC) diisi 0 bila tidak ada; sel kosong ditolak."],
    ["Kolom abu-abu", "Diisi sistem di Rekap Produksi (pdate, spil/non spil, source file, kolom _IDR, (Income)/Beban, Cek Dobel) dan diabaikan saat upload."],
    ["policyno", "No. polis. Endorsement, pembatalan, dan deklarasi MOP: no. polis induknya."],
    ["CERTIFICATENO", "No. sertifikat; kosong atau 0 bila tidak ada. NEW dan RENEWAL: sertifikat bagian polis (kapal, lokasi, objek); sertifikat berbeda dijumlah jadi satu polis. Deklarasi MOP: no. sertifikat pengiriman; bila nomornya juga dipakai polis MOP lain, disimpan dengan no. polis MOP di depannya (45031125000896/005560). ENDORSE dan CANCEL: sertifikat yang diubah, atau kosong bila perubahannya untuk polis. No. endorsement dan pembatalan dibuat sistem dari no. polis induk, sertifikat, dan bulan produksi (bulan Tanggal Berlaku bila year's dan bulan prod LCH kosong), misalnya 45013025028257/000001/END/2026-01 atau 45013025028257/CANCEL/2026-01. Jadi satu polis dan sertifikat satu endorsement per bulan: dua endorsement di bulan yang sama digabung jadi satu baris per asuransi. No. dari Rekap Produksi sistem (diawali no. polis induk) dipakai apa adanya."],
    ["tipe", "NEW, RENEWAL, ENDORSE, atau CANCEL. NEW dengan CERTIFICATENO (selain 0) adalah deklarasi bila no. polisnya polis MOP di sistem atau COB-nya Marine Cargo. Sertifikat NEW dan RENEWAL di no. polis yang sama digabung jadi satu polis Renewal."],
    ["sdate, edate", "Periode polis, wajib. Teks MM/DD/YYYY seperti Rekap Produksi (05/01/2026 = 1 Mei 2026), atau sel tanggal Excel. 0 dibaca kosong."],
    ["year's, bulan prod LCH", "Bulan produksi LCH: tahun (2026) dan bulan (1–12), seperti rekap LCH. Boleh kosong keduanya: bulan produksi otomatis dari tanggal mulai, atau bulan produksi terbuka paling awal kalau bulan itu sudah lewat cut off (tanggal 5 bulan berikutnya). Bulan yang sudah ditutup hanya bisa diunggah Admin, misalnya untuk data produksi lama. Semua baris satu polis harus sama."],
    ["Tanggal Berlaku", "Tanggal mulai endorsement, pembatalan, atau deklarasi; wajib untuk tipe itu. Polis NEW dan RENEWAL boleh kosong (memakai sdate). Bulan produksi otomatis mengikuti tanggal ini bila year's dan bulan prod LCH kosong."],
    ["insured", "Tertanggung. Kode di depan nama (\"D45BL00001 - \") dibuang. Bila namanya sama dengan klien di Database Klien (PT, CV, dan Tbk boleh tidak ditulis), polis ditautkan ke klien itu."],
    ["cob, toc", "COB dan type of cover: kode atau nama Master Data, misalnya \"03 - MARINE CARGO\" dan \"0301 - …\". toc boleh kosong."],
    ["asuransi", "Nama asuransi di Master Data > Asuransi, atau singkatannya bila hanya satu yang cocok (MAG = PT Asuransi Multi Artha Guna Tbk)."],
    ["currency", "Kode mata uang, misalnya IDR atau USD."],
    ["rate", `Kurs ke Rupiah: nilai Rupiah untuk 1 unit mata uang polis, misalnya 16786 untuk USD, ditulis tanpa pemisah ribuan. Dipakai semua report untuk polis ini. Kosong = kurs tetap report (${REPORT_RATES}); mata uang lain wajib diisi. IDR: 1 atau kosong. Semua baris satu polis harus sama.`],
    ["Grouping Insured, Object", "Grouping insured dan objek/lokasi risiko polis. Boleh kosong: Grouping Insured kosong di NEW dan RENEWAL memakai grup klien di Database Klien. Nama grup yang belum ada di Master Data > Nilai Pilihan Dropdown ditambahkan otomatis."],
    ["TSI", "Sum insured polis (100%, bukan bagian asuransi). Boleh kosong."],
    ["Model Pembayaran Premi", "Premi direct atau non direct, untuk NEW dan RENEWAL. Direct = klien membayar premi langsung ke asuransi; Non Direct = via rekening LCH. Tulis Direct atau Non Direct, atau nama Master Data > Model Pembayaran Premi (Via rekening LCH, Langsung ke asuransi). Boleh kosong. Endorsement, pembatalan, dan deklarasi mengikuti polis induknya."],
    ["No. Polis Sebelumnya", "Untuk RENEWAL: no. polis tahun lalu. Boleh kosong."],
    ["COB OJK, Lokasi Penempatan", "Dasar laporan Produksi OJK: nama di Master Data > Klasifikasi OJK (misalnya Pengangkutan) dan lokasi penempatan (Dalam Negeri atau Luar Negeri). Boleh kosong: polis NEW dan RENEWAL diisi nanti di form polis, dan endorsement, pembatalan, serta deklarasi memakai isian polis induknya. Semua baris satu polis harus sama."],
    ["Group New Source Rev", "Entitas LCH untuk Rekap Produksi dan Laporan MOM: kode Source di Master Data, misalnya LCH-ID atau LCH-SG. Boleh kosong: ikut polis induk, lalu cabang klien di Database Klien."],
    ["Instl", "Nomor cicilan (1, 2, …) bila satu polis di satu asuransi ditulis beberapa baris per cicilan; nilainya dijumlah. Kosong = satu baris untuk seluruh premi."],
    ["Jatuh Tempo Cicilan", `Tanggal jatuh tempo cicilan di kolom Instl, format seperti sdate. Polis NEW dan RENEWAL dengan 2 sampai ${MAX_INSTALLMENTS} cicilan tersimpan sebagai premi installment: persen tiap cicilan dari premi setelah diskon cicilan itu, sehingga Rekap Produksi menulis cicilan dan jatuh temponya seperti file. Isi jatuh tempo semua cicilan dengan tanggal yang sama di setiap asuransi dan sertifikat, urut dari cicilan pertama. Kosong semua = premi dibayar sekaligus, seperti sebelumnya. Diabaikan untuk endorsement, pembatalan, deklarasi, dan polis dengan satu cicilan.`],
    ["Premium_Gross_OC", "Premi bagian asuransi ini dalam mata uang polis. Pengembalian premi negatif."],
    ["Premium_Discount_OC", "Diskon, ditulis negatif (potongan dari premi). Wajib; 0 bila tanpa diskon."],
    ["Commission_OC, EF_OC", "Komisi dan EF, ditulis negatif (pendapatan). Wajib; 0 bila tidak ada. Disimpan sebagai persen brokerage polis dan persen fee asuransi, sebelum PPN."],
    ["O/I-MARGIN_OC", "Margin deklarasi MOP, ditulis negatif. Hanya untuk deklarasi."],
    ["O/I-SPONSORSHIP_OC", "Sponsorship, ditulis negatif (pendapatan)."],
    ["Kolom beban", "EXPENSE-COMMISIONS_OC, MARKETING-CASHBACK_OC, MARKETING-REFERRAL FEE_OC, MARKETING-PREMI BEBAN LCH_OC, dan MARKETING-DISCOUNT BEBAN LCH_OC ditulis positif. Discount beban LCH hanya untuk NEW, RENEWAL, dan deklarasi MOP."],
    ["Baris kedua", "Baris dengan sertifikat atau cicilan yang sama persis dengan baris sebelumnya adalah dobel: tidak dihitung dan ditandai. Tanpa CERTIFICATENO dan Instl, baris kembar ditandai dan polisnya tidak disimpan, karena tidak bisa dibedakan dari cicilan; yang nilainya beda perlu digabung. EF ditulis di EF_OC baris yang sama, bukan baris sendiri di Commission_OC."],
    ["Dobel", "No. polis yang sudah ada di Policy Database dilewati. Polis yang isinya sama dengan polis lain (tipe, tertanggung, COB, asuransi, periode, mata uang, premi) tetap disimpan dan ditandai Dobel? di Report Operational."],
    ["Polis induk", "Polis induk endorsement dan pembatalan harus sudah ada di Policy Database atau ada di file yang sama. Deklarasi hanya di bawah polis MOP dari slip open cover yang sudah ada. Untuk polis induk yang terbit sebelum sistem dipakai, centang \"Simpan juga yang polis induknya belum ada\" di dialog upload: no. polis induknya dicatat sebagai teks. Periksa nomornya dulu."],
    ["Batas", `Maksimal ${POLICY_IMPORT_LIMIT.toLocaleString("id-ID")} baris per file.`],
  ]
  help.addRow(["Kolom", "Isi"]).font = { bold: true }
  for (const [label, text] of lines) {
    const r = help.addRow([label, text])
    r.getCell(2).alignment = { wrapText: true, vertical: "top" }
    r.getCell(1).alignment = { vertical: "top" }
    r.height = 15 * Math.ceil(text.length / 100)
  }
}
