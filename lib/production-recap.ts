/**
 * Rekap produksi format `documents/Contoh Format Rekap Produksi.xlsx` (Harry, 19 Oktober 2026):
 * satu baris per polis per asuransi per unsur pendapatan, nilai OC dan Rupiah, pendapatan ditulis
 * negatif. Kolom akun pnl, sub akun pnl, spil/non spil, source file, dan Object mengikuti catatan
 * Team LCH di rekap produksi 19 November (dikirim 20 November 2026).
 */

import type { Workbook } from "exceljs"

import {
  additionalDiscountFor,
  BROKERAGE_VAT_RATE,
  beforeVat,
  feeBeforeVat,
  FX,
  MAG_FEE_SUB_ACCOUNT,
  magCommissionVat,
  policyAdditionalDiscount,
  policyRate,
  PPH23_RATE,
  roundCents,
} from "@/lib/calc"
import { addExportSheet, type ExportColumn } from "@/lib/export"
import { duplicateFlags } from "@/lib/production-duplicates"
import { dateShort } from "@/lib/format"
import type { PolicyType, PremiumInstallment } from "@/lib/data/types"

/** Data polis yang dibutuhkan rekap, disiapkan server. */
export interface RecapPolicy {
  policyNo: string
  /** Polis induk untuk endorsement, pembatalan, dan deklarasi MOP. */
  parentPolicyNo: string | null
  /**
   * Polis induk MOP. Tanpa premi deposit tidak ada produksinya, jadi tidak ditulis;
   * produksinya datang dari baris deklarasi.
   */
  openCoverMaster?: boolean
  slipNo: string | null
  type: PolicyType
  endorsementSeq: number | null
  insuredName: string
  clientName: string | null
  /** Id klien polis: penerima additional discount di form accrual marketing expense. */
  clientId?: string | null
  /** Nama tipe klien dari master: Korporasi atau Perorangan. */
  clientType: string | null
  /** Kode klien per nama asuransi, dari Marketing. */
  clientCodes: Record<string, string>
  sourceCode: string | null
  sourceName: string | null
  cobCode: string | null
  cobName: string
  coverCode: string | null
  coverName: string | null
  /** Periode polis "YYYY-MM-DD"; endorsement memakai periode polis induk. */
  periodStart: string
  periodEnd: string
  /** Tanggal produksi "YYYY-MM-DD": tanggal mulai record, sama seperti Report Operational. */
  productionDate: string
  /**
   * Bulan produksi "YYYY-MM" dengan cut off tanggal 5 (lib/production-cutoff.ts), untuk kolom thn,
   * mth, year's, dan bulan prod LCH. Kosong berarti bulan `productionDate`.
   */
  productionMonth?: string
  /** Tanggal record dicatat "YYYY-MM-DD". */
  recordedDate: string
  paidDate: string | null
  currency: string
  /** Kurs ke Rupiah dari upload; kosong = kurs tetap report, lihat `policyRate`. */
  exchangeRate?: number | null
  premium: number
  /** Diskon polis, bertanda sama dengan premi (MoM review Phase 1, poin 19). */
  discount?: number
  /**
   * Additional discount Quotation (%) dari gross premium, ditanggung LCH (Agus, 25 November
   * 2026). Beban MARKETING-DISCOUNT BEBAN LCH; tidak mengurangi premi ke asuransi.
   */
  additionalDiscountPct?: number
  /** Admin cost dan stamp duty polis; ikut beban LCH bila polis dibayar penuh LCH. */
  adminCost?: number
  stampDuty?: number
  /** Jadwal premi installment polis (persen dan jatuh tempo); kosong = dibayar sekaligus. */
  premiumInstallments?: PremiumInstallment[]
  /**
   * Deklarasi MOP: premi tagihan ke klien menurut rate yang diupload. Premi deklarasi adalah premi
   * ke asuransi menurut rate MOP; selisihnya margin LCH (Agus, 22 November 2026).
   */
  clientPremium?: number | null
  /**
   * Total sum insured polis dalam mata uang polis; endorsement dan pembatalan berisi tambahan atau
   * pengurangan UP, deklarasi berisi nilai deklarasi (Harry, 4 Desember 2026).
   */
  sumInsured?: number
  /**
   * Model pembayaran premi dari Master Data (via rekening LCH atau langsung ke asuransi);
   * endorsement, pembatalan, dan deklarasi mengikuti polis induk (Harry, 4 Desember 2026).
   */
  paymentModel?: string | null
  /**
   * Polis nota EF MAG (Rekap Produksi versi 2): EF MAG polis ini dibayar sebagai komisi lewat nota
   * manual atas nama polis lain; endorsement, pembatalan, dan deklarasi ikut polis induknya (Harry
   * dan Agus, 4 Desember 2026). Kosong berarti belum dipilih.
   */
  efNote?: RecapPolicy | null
  brokeragePct: number
  remarks: string | null
  groupingInsured: string | null
  cobOjkClass: string | null
  placementLocation: string | null
  /** Objek pertanggungan untuk kolom Object, lihat `recapObject`. */
  object?: string | null
  /** Klien ditandai SPIL Program di Database Klien. */
  spilProgram?: boolean
  /** Sharing brokerage ke LCH Singapore, persen dari brokerage (Agus, 22 November 2026). */
  commissionShareSgPct?: number
  /**
   * Referral fee persen dari brokerage sebelum PPN, dari slip (Agus, 4 Desember 2026). Referral fee
   * nominal ada di `other.referralFee`.
   */
  referralFeePct?: number
  /** Nama penerima referral fee, isian bebas (Agus, 4 Desember 2026). */
  referralFeeRecipient?: string | null
  /** Bagian slip PAR + EQVET, supaya kedua polisnya tidak dianggap dobel. */
  slipPart?: string | null
  /** Brokerage sudah termasuk PPN 2,2%; sharing dihitung dari brokerage sebelum PPN. */
  includeVat?: boolean
  /**
   * Pendapatan dan beban lain polis dari upload Per Polis (2 Desember 2026), mata uang polis,
   * ditulis positif: sponsorship pendapatan, sisanya beban. Dibagi ke asuransi sesuai share.
   */
  other?: RecapOtherAmounts
  /** feeSubAccount: sub akun EF asuransi dari Master Data; kosong = EF. */
  insurers: {
    insurer: string
    share: number
    additionalFeePct: number
    /** Additional fee asuransi ini sudah termasuk PPN 2,2%. */
    additionalFeeIncludeVat?: boolean
    feeSubAccount?: string | null
    /** Kode lookup sub akun EF, misalnya `ef_mag` untuk EF (MAG). */
    feeSubAccountCode?: string | null
    /** Asuransi leader (As Leader); admin cost dan stamp duty polis ditulis di barisnya. */
    leader?: boolean
  }[]
}

/** Pendapatan dan beban lain satu polis (lihat `RecapPolicy.other`). */
export interface RecapOtherAmounts {
  sponsorship: number
  cashback: number
  commissionExpense: number
  referralFee: number
  lchPremiumExpense: number
}

/** Satu baris rekap, satu kolom per header contoh LCH. */
export type RecapRow = Record<(typeof RECAP_HEADERS)[number], string | number>

/**
 * Versi Rekap Produksi (Harry, 4 Desember 2026). 1: seperti sebelumnya. 2: EF MAG ditulis sebagai
 * komisi (COMM) atas nama polis nota EF MAG, EF asuransi lain sebagai O/I-SPONSORSHIP.
 */
export type RecapVersion = 1 | 2

/** Cakupan Rekap Produksi: periode, dan satu akun bila dipilih (kosong = semua akun). */
export interface RecapScope {
  start: string
  end: string
  /** Isi kolom Grouping Insured, lihat `recapAccount`. */
  account?: string | null
}

/**
 * Kolom identitas polis yang diganti dengan polis nota EF MAG di versi 2. Bulan produksi, asuransi,
 * mata uang, kurs, cicilan, dan nilainya tetap dari polis asal EF.
 */
const NOTE_IDENTITY = [
  "refno",
  "insured",
  "aname",
  "source",
  "cob",
  "toc",
  "tipe",
  "policyno",
  "CERTIFICATENO",
  "eseqno",
  "RENEWAL",
  "sdate",
  "edate",
  "Object",
  "spil/non spil",
  "source file",
  "Insured Name",
  "Grouping Insured",
  "Group New Source Rev",
  "COB OJK",
  "Lokasi Penempatan",
  "Perusahaan/Perorangan",
  "Model Pembayaran Premi",
] as const satisfies readonly (typeof RECAP_HEADERS)[number][]

/** Header persis seperti baris 4 contoh rekap LCH. */
export const RECAP_HEADERS = [
  "refno",
  "voucher",
  "thn",
  "mth",
  "insured",
  "aname",
  "source",
  "cob",
  "toc",
  "tipe",
  "INS_TYPE",
  "tgl_paid",
  "policyno",
  "CERTIFICATENO",
  "eseqno",
  "RENEWAL",
  "pdate",
  "sdate",
  "edate",
  "adate",
  "Object",
  "Instl",
  "currency",
  "rate",
  "Premium_Gross_OC",
  "Premium_Gross",
  "Premium_Discount_OC",
  "Premium_Discount",
  "Premium_Commission_OC",
  "Premium_Commission",
  "RM_Fee_OC",
  "RM_Fee",
  "(Income)/Beban",
  "bulan prod LCH",
  "year's",
  "Percentage",
  "akun pnl",
  "sub akun pnl",
  "spil/non spil",
  "source file",
  "asuransi",
  "sub akun comm exp",
  "Note",
  "Insured Name",
  "Grouping Insured",
  "Group New Source Rev",
  "COB OJK",
  "Lokasi Penempatan",
  "Perusahaan/Perorangan",
  // Tambahan sistem di luar contoh LCH: margin rate deklarasi MOP (Agus, 20 November 2026).
  "Margin_Rate_OC",
  "Margin_Rate",
  // Jatuh tempo cicilan baris ini untuk polis dengan premi installment (Agus, 26 November 2026).
  "Jatuh Tempo Cicilan",
  // Sum insured bagian asuransi di baris COMM, dan model pembayaran premi (Harry, 4 Desember 2026).
  "Sum_Insured_OC",
  "Sum_Insured",
  "Model Pembayaran Premi",
  // PPh 23 2% dari brokerage sebelum PPN yang dipotong asuransi, sebagai info (Agus, 4 Desember 2026).
  "PPh23_OC",
  "PPh23",
  // Additional discount di baris MARKETING-DISCOUNT BEBAN LCH, seperti kolom margin; admin cost dan
  // stamp duty polis di baris COMM leader (Agus, 4 Desember 2026).
  "Additional_Discount_OC",
  "Additional_Discount",
  "Admin_Cost_OC",
  "Admin_Cost",
  "Stamp_Duty_OC",
  "Stamp_Duty",
  // Tanda data produksi yang kemungkinan dobel; datanya tetap ditulis (Agus, 22 November 2026).
  "Cek Dobel",
] as const

const TYPE_CODES: Record<PolicyType, string> = {
  Baru: "NEW",
  Renewal: "RENEWAL",
  Endorsement: "ENDORSE",
  Cancellation: "CANCEL",
  // Deklarasi MOP adalah produksi baru di bawah nomor polis MOP, dengan nomor sertifikatnya.
  Deklarasi: "NEW",
}

/** Tanggal contoh LCH ditulis MM/DD/YYYY. */
export function recapDate(iso: string | null | undefined) {
  if (!iso) return ""
  const [y, m, d] = iso.slice(0, 10).split("-")
  return y && m && d ? `${m}/${d}/${y}` : ""
}

const codeName = (code: string | null | undefined, name: string | null | undefined) =>
  code && name ? `${code} - ${name}` : (name ?? code ?? "")

/**
 * Akun dan sub akun laba rugi dari daftar Team LCH. Sponsorship dan beban marketing lain tercatat
 * lewat upload Per Polis (2 Desember 2026).
 */
export const PNL_INCOME = "INCOME"
export const PNL_EXPENSE = "EXPENSE"
/** Sub akun beban komisi dan penerimanya untuk sharing brokerage ke LCH Singapore. */
export const COMM_EXPENSE = "COMM EXPENSE"
/** Sub akun beban additional discount Quotation yang ditanggung LCH (nama kolom Team LCH). */
export const MARKETING_DISCOUNT = "MARKETING-DISCOUNT BEBAN LCH"
/** Sub akun pendapatan dan beban lain dari upload Per Polis, sama dengan nama kolom sheet Per Polis. */
export const OTHER_SUB_ACCOUNT = {
  sponsorship: "O/I-SPONSORSHIP",
  cashback: "MARKETING-CASHBACK",
  referralFee: "MARKETING-REFERRAL FEE",
  lchPremiumExpense: "MARKETING-PREMI BEBAN LCH",
} as const
export const SG_OFFICE = "LCH Insurance Brokers Pte Ltd"
export const SUB_ACCOUNT = {
  commission: "COMM",
  fee: "EF",
  margin: "O/I-MARGIN",
} as const

/**
 * Sub akun baris EF: pilihan Sub akun EF asuransi di Master Data (misalnya "EF (MAG)" untuk Multi
 * Artha Guna), atau EF bila asuransinya belum diatur.
 */
export const feeSubAccount = (label?: string | null) => label?.trim() || SUB_ACCOUNT.fee

/**
 * Akun (kolom Grouping Insured): grouping insured polis, polis induk, atau grup klien (diisi
 * server), lalu nama klien/tertanggung bila semuanya kosong.
 */
export const recapAccount = (
  p: Pick<RecapPolicy, "groupingInsured" | "clientName" | "insuredName">
) => p.groupingInsured?.trim() || p.clientName?.trim() || p.insuredName

/**
 * Baris rekap satu akun, atau semua baris bila akun kosong (Agus, 23 Desember 2026). Disaring dari
 * kolom Grouping Insured sesudah semua baris disusun, jadi jumlah semua akun sama dengan rekap
 * lengkap, Cek Dobel tetap melihat polis akun lain, dan EF MAG versi 2 ikut akun polis notanya.
 */
export function recapAccountRows<T extends Pick<RecapRow, "Grouping Insured">>(
  rows: readonly T[],
  account?: string | null
): T[] {
  return account ? rows.filter((row) => row["Grouping Insured"] === account) : [...rows]
}

/** SPIL bila klien polis ditandai SPIL Program di Database Klien; tidak ada daftar resmi SPIL. */
export const spilClass = (p: Pick<RecapPolicy, "spilProgram">) =>
  p.spilProgram ? "SPIL" : "Non SPIL"

/** Modul tempat polis dicatat: Placement (dari placing slip), Policy Database, atau Deklarasi MOP. */
export function recapSourceFile(p: Pick<RecapPolicy, "type" | "slipNo">) {
  if (p.type === "Deklarasi") return "Deklarasi MOP"
  return p.slipNo ? "Placement" : "Policy Database"
}

const OBJECT_MAX = 250

/**
 * Kolom Object: objek pertanggungan dari baris Interest slip (kendaraan, barang, alat), atau
 * lokasi risiko polis bila slip tidak punya baris Interest (Property, polis tanpa slip).
 */
export function recapObject(interests: readonly string[], riskLocation: string | null | undefined) {
  const clean = (text: string) =>
    text
      .split(/\s*\n\s*/)
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("; ")
  const items = [...new Set(interests.map(clean).filter(Boolean))]
  const text = items.length ? items.join("; ") : clean(riskLocation ?? "")
  return text.length > OBJECT_MAX ? `${text.slice(0, OBJECT_MAX - 1)}…` : text
}

/** Nilai mentah satu polis untuk satu asuransi sesuai share, dalam mata uang polis. */
interface InsurerLine {
  policy: RecapPolicy
  insurer: RecapPolicy["insurers"][number]
  rate: number
  gross: number
  /** Sum insured bagian asuransi ini sesuai share. */
  sumInsured: number
  discount: number
  commission: number
  /**
   * PPh 23 2% dari brokerage sebelum PPN, dipotong asuransi (Harry, 4 Desember 2026). Kredit pajak
   * LCH, ditulis positif sebagai info (negatif bila komisinya berbalik, misalnya pembatalan); komisi
   * tetap sebelum pajak.
   */
  pph23: number
  fee: number
  margin: number
  /** Sharing brokerage ke LCH Singapore: beban, ditulis positif. */
  sgShare: number
  /** Additional discount Quotation yang ditanggung LCH: beban, ditulis positif. */
  marketingDiscount: number
  /**
   * Bagian additional discount dari `marketingDiscount` (persen × gross premium), tanpa admin cost
   * dan stamp duty polis yang dibayar penuh LCH.
   */
  additionalDiscount: number
  /** Admin cost dan stamp duty polis: penuh di baris asuransi leader, 0 di asuransi lain. */
  adminCost: number
  stampDuty: number
  /** O/I-SPONSORSHIP: pendapatan, ditulis negatif seperti komisi. */
  sponsorship: number
  /** Beban dari upload Per Polis, ditulis positif. Beban komisi di luar sharing LCH Singapore. */
  commissionExpense: number
  cashback: number
  referralFee: number
  lchPremiumExpense: number
}

/**
 * Satu baris per asuransi sesuai share. Komisi = premi × brokerage (%), fee = premi × additional
 * fee (%), keduanya negatif karena pendapatan (konvensi contoh LCH). Komisi dan fee dari premi
 * sebelum diskon (MoM review Phase 1, poin 19). Margin deklarasi MOP = premi tagihan ke klien −
 * premi deklarasi (premi ke asuransi).
 */
function insurerLines(policies: readonly RecapPolicy[], fx: Record<string, number>): InsurerLine[] {
  return policies.flatMap((policy) => {
    if (policy.openCoverMaster && policy.premium === 0) return []
    const rate = policyRate(policy, fx)
    const insurers = policy.insurers.length
      ? policy.insurers
      : [{ insurer: "", share: 100, additionalFeePct: 0 }]
    // Admin cost dan stamp duty dibebankan asuransi leader (penerbit polis), tidak dibagi per share.
    const leader = insurers.find((i) => i.leader) ?? insurers[0]
    return insurers.map((insurer) => {
      const gross = (policy.premium * insurer.share) / 100
      const commission = beforeVat((gross * policy.brokeragePct) / 100, policy.includeVat)
      return {
        policy,
        insurer,
        rate,
        gross,
        sumInsured: ((policy.sumInsured ?? 0) * insurer.share) / 100,
        // Diskon ditulis negatif seperti komisi dan fee: potongan dari premi bruto.
        discount: -((policy.discount ?? 0) * insurer.share) / 100,
        // Brokerage dan fee sebelum PPN, sama dengan placing (Agus dan Harry, 22 November 2026).
        // EF MAG = fee − PPN komisi, sesuai produksi MAG (23 November 2026).
        commission: -commission,
        // Hanya dari brokerage; additional fee (EF) tidak dipotong PPh 23.
        pph23: commission * PPH23_RATE,
        fee: -feeBeforeVat(
          (gross * insurer.additionalFeePct) / 100,
          insurer.additionalFeeIncludeVat,
          magCommissionVat(insurer, commission, policy.includeVat)
        ),
        margin:
          policy.clientPremium == null
            ? 0
            : -(((policy.clientPremium - policy.premium) * insurer.share) / 100),
        // Beban komisi ke LCH Singapore: bagian sharing dari brokerage sebelum PPN, sama dengan
        // Ringkasan Penutupan (Agus, 22 November 2026).
        sgShare:
          ((gross * policy.brokeragePct) / 100 / (policy.includeVat ? 1 + BROKERAGE_VAT_RATE : 1)) *
          ((policy.commissionShareSgPct || 0) / 100),
        // Additional discount Quotation dari gross premium bagian asuransi ini (Agus, 25 November
        // 2026), ditambah admin cost dan stamp duty bila polis dibayar penuh LCH (Harry, 26 November
        // 2026).
        marketingDiscount:
          (policyAdditionalDiscount({
            premium: policy.premium,
            discountAmount: policy.discount,
            additionalDiscountPct: policy.additionalDiscountPct,
            adminCost: policy.adminCost,
            stampDuty: policy.stampDuty,
          }) *
            insurer.share) /
          100,
        additionalDiscount:
          (additionalDiscountFor(policy.premium, policy.additionalDiscountPct) * insurer.share) / 100,
        adminCost: insurer === leader ? (policy.adminCost ?? 0) : 0,
        stampDuty: insurer === leader ? (policy.stampDuty ?? 0) : 0,
        // Pendapatan dan beban lain dari upload Per Polis, dibagi sesuai share (2 Desember 2026).
        sponsorship: -((policy.other?.sponsorship ?? 0) * insurer.share) / 100,
        commissionExpense: ((policy.other?.commissionExpense ?? 0) * insurer.share) / 100,
        cashback: ((policy.other?.cashback ?? 0) * insurer.share) / 100,
        // Referral fee dari brokerage (Agus, 4 Desember 2026): nominal polis dibagi sesuai share,
        // atau brokerage sebelum PPN bagian asuransi ini × persen, sama dengan Ringkasan Penutupan.
        referralFee:
          ((policy.other?.referralFee ?? 0) * insurer.share) / 100 +
          (commission * (policy.referralFeePct || 0)) / 100,
        lchPremiumExpense: ((policy.other?.lchPremiumExpense ?? 0) * insurer.share) / 100,
      }
    })
  })
}

/** Bulan produksi "YYYY-MM" polis rekap, lihat `RecapPolicy.productionMonth`. */
export const recapMonth = (p: Pick<RecapPolicy, "productionMonth" | "productionDate">) =>
  p.productionMonth ?? p.productionDate.slice(0, 7)

/** Kolom identitas satu baris, nilai uang 0. */
function baseRow(line: Pick<InsurerLine, "policy" | "insurer" | "rate">): RecapRow {
  const { policy: p, insurer: ins, rate } = line
  const [year, month] = recapMonth(p).split("-").map(Number)
  // Endorsement, pembatalan, dan deklarasi ditulis di bawah nomor polis induknya.
  const changeRecord =
    p.type === "Endorsement" || p.type === "Cancellation" || p.type === "Deklarasi"
  const source = codeName(p.sourceCode, p.sourceName)
  const insured = codeName(p.clientCodes[ins.insurer], p.clientName ?? p.insuredName)
  return {
    refno: p.slipNo ?? p.policyNo,
    voucher: "",
    thn: year,
    mth: month,
    insured,
    aname: p.insuredName,
    source,
    cob: codeName(p.cobCode, p.cobName.toUpperCase()),
    toc: codeName(p.coverCode, p.coverName),
    tipe: TYPE_CODES[p.type],
    INS_TYPE: "DIRECT INSURANCE",
    tgl_paid: p.paidDate ? recapDate(p.paidDate) : 0,
    policyno: changeRecord && p.parentPolicyNo ? p.parentPolicyNo : p.policyNo,
    CERTIFICATENO: changeRecord ? p.policyNo : "",
    eseqno: p.endorsementSeq ?? 0,
    RENEWAL: p.type === "Renewal" ? 1 : 0,
    pdate: recapDate(p.recordedDate),
    sdate: recapDate(p.periodStart),
    edate: recapDate(p.periodEnd),
    adate: "",
    Object: p.object ?? "",
    Instl: 0,
    currency: p.currency,
    rate,
    Premium_Gross_OC: 0,
    Premium_Gross: 0,
    Premium_Discount_OC: 0,
    Premium_Discount: 0,
    Premium_Commission_OC: 0,
    Premium_Commission: 0,
    RM_Fee_OC: 0,
    RM_Fee: 0,
    "(Income)/Beban": 0,
    "bulan prod LCH": month,
    "year's": year,
    Percentage: 0,
    "akun pnl": PNL_INCOME,
    "sub akun pnl": "",
    "spil/non spil": spilClass(p),
    "source file": recapSourceFile(p),
    asuransi: ins.insurer,
    // Penerima beban: LCH Singapore di baris sharing komisi dan nama penerima di baris referral fee.
    // Penerima beban komisi dari upload (agen, broker lain) belum dicatat di sistem.
    "sub akun comm exp": "",
    Note: p.remarks ?? "",
    "Insured Name": insured,
    "Grouping Insured": recapAccount(p),
    "Group New Source Rev": source,
    "COB OJK": p.cobOjkClass ?? "",
    "Lokasi Penempatan": p.placementLocation ?? "",
    "Perusahaan/Perorangan": p.clientType === "Korporasi" ? "Perusahaan" : (p.clientType ?? ""),
    Margin_Rate_OC: 0,
    Margin_Rate: 0,
    "Jatuh Tempo Cicilan": "",
    Sum_Insured_OC: 0,
    Sum_Insured: 0,
    "Model Pembayaran Premi": p.paymentModel ?? "",
    PPh23_OC: 0,
    PPh23: 0,
    Additional_Discount_OC: 0,
    Additional_Discount: 0,
    Admin_Cost_OC: 0,
    Admin_Cost: 0,
    Stamp_Duty_OC: 0,
    Stamp_Duty: 0,
    "Cek Dobel": "",
  }
}

/**
 * Kolom identitas rekap satu polis untuk satu asuransinya, nilai uang 0. Dipakai sheet Data Produksi
 * Loss Ratio per Asuransi supaya kolomnya sama dengan Rekap Produksi.
 */
export const recapIdentity = (
  policy: RecapPolicy,
  insurer: RecapPolicy["insurers"][number],
  rate: number
): RecapRow => baseRow({ policy, insurer, rate })

/** Tanda dobel per polis rekap, lihat `duplicateFlags`. */
function recapDuplicateFlags(policies: readonly RecapPolicy[]): Map<RecapPolicy, string> {
  const flags = duplicateFlags(
    policies.map((p) => ({
      policyNo: p.policyNo,
      type: p.type,
      insuredName: p.insuredName,
      cob: p.cobName,
      inceptionDate: p.productionDate,
      expiryDate: p.periodEnd,
      currency: p.currency,
      premium: p.premium,
      insurer: p.insurers[0]?.insurer,
      slipPart: p.slipPart,
      parent: p.parentPolicyNo,
    }))
  )
  return new Map(policies.map((p, i) => [p, flags[i]]))
}

/**
 * Baris rekap per unsur pendapatan, seperti nota terpisah di rekap LCH: baris COMM membawa premi,
 * diskon, dan komisi; baris EF dan O/I-MARGIN hanya nilainya, supaya jumlah premi tidak dobel.
 * Nilai mentah dibulatkan sekali per kolom, supaya kolom Rupiah sama dengan contoh LCH (komisi OC ×
 * kurs, bukan komisi OC yang sudah dibulatkan).
 */
export function recapRows(
  policies: RecapPolicy[],
  fx: Record<string, number> = FX,
  version: RecapVersion = 1
): RecapRow[] {
  const flags = recapDuplicateFlags(policies)
  return insurerLines(policies, fx).flatMap((line) => {
    const { policy: p, insurer: ins } = line
    const idr = (raw: number) => roundCents(raw * line.rate)
    const base: RecapRow = { ...baseRow(line), "Cek Dobel": flags.get(p) ?? "" }
    const gross = roundCents(line.gross)
    const rows: RecapRow[] = [
      {
        ...base,
        Premium_Gross_OC: gross,
        Premium_Gross: idr(line.gross),
        // Sum insured hanya di baris COMM, seperti premi, supaya jumlahnya tidak dobel.
        Sum_Insured_OC: roundCents(line.sumInsured),
        Sum_Insured: idr(line.sumInsured),
        Premium_Discount_OC: roundCents(line.discount),
        Premium_Discount: idr(line.discount),
        Premium_Commission_OC: roundCents(line.commission),
        Premium_Commission: idr(line.commission),
        PPh23_OC: roundCents(line.pph23),
        PPh23: idr(line.pph23),
        // Admin cost dan stamp duty hanya di baris COMM leader, seperti premi (bukan pendapatan LCH).
        Admin_Cost_OC: roundCents(line.adminCost),
        Admin_Cost: idr(line.adminCost),
        Stamp_Duty_OC: roundCents(line.stampDuty),
        Stamp_Duty: idr(line.stampDuty),
        "(Income)/Beban": idr(line.commission),
        Percentage: gross ? -beforeVat(p.brokeragePct, p.includeVat) / 100 : 0,
        "sub akun pnl": SUB_ACCOUNT.commission,
      },
    ]
    if (line.fee) {
      const feePercentage =
        -feeBeforeVat(
          ins.additionalFeePct,
          ins.additionalFeeIncludeVat,
          magCommissionVat(ins, beforeVat(p.brokeragePct, p.includeVat), p.includeVat)
        ) / 100
      if (version === 1) {
        rows.push({
          ...base,
          RM_Fee_OC: roundCents(line.fee),
          RM_Fee: idr(line.fee),
          "(Income)/Beban": idr(line.fee),
          Percentage: feePercentage,
          "sub akun pnl": feeSubAccount(ins.feeSubAccount),
        })
      } else if (ins.feeSubAccountCode === MAG_FEE_SUB_ACCOUNT) {
        // Versi 2: EF MAG dibayar MAG sebagai komisi lewat nota manual atas nama tertanggung polis
        // lain (Harry dan Agus, 4 Desember 2026). Polis nota belum dipilih: tetap polis asal.
        const note = p.efNote
        const identity = note ? baseRow({ ...line, policy: note }) : null
        rows.push({
          ...base,
          ...(identity ? Object.fromEntries(NOTE_IDENTITY.map((k) => [k, identity[k]])) : {}),
          Premium_Commission_OC: roundCents(line.fee),
          Premium_Commission: idr(line.fee),
          "(Income)/Beban": idr(line.fee),
          Percentage: feePercentage,
          "sub akun pnl": SUB_ACCOUNT.commission,
          Note: note
            ? `EF MAG dari polis ${p.policyNo} (${p.insuredName})`
            : "EF MAG: polis nota EF MAG belum dipilih di Policy Database",
        })
      } else {
        // Versi 2: EF asuransi lain jadi other income sponsorship (Harry, 4 Desember 2026).
        rows.push({
          ...base,
          "(Income)/Beban": idr(line.fee),
          Percentage: feePercentage,
          "akun pnl": PNL_INCOME,
          "sub akun pnl": OTHER_SUB_ACCOUNT.sponsorship,
        })
      }
    }
    if (line.margin) {
      rows.push({
        ...base,
        Margin_Rate_OC: roundCents(line.margin),
        Margin_Rate: idr(line.margin),
        "(Income)/Beban": idr(line.margin),
        Percentage: p.premium ? -((p.clientPremium ?? p.premium) - p.premium) / p.premium : 0,
        "sub akun pnl": SUB_ACCOUNT.margin,
      })
    }
    if (line.sgShare) {
      // Sharing brokerage ke LCH Singapore: beban komisi, sub akun comm exp = penerimanya
      // (catatan Team LCH, 20 November 2026; Agus, 22 November 2026).
      rows.push({
        ...base,
        "(Income)/Beban": idr(line.sgShare),
        Percentage: gross ? line.sgShare / line.gross : 0,
        "akun pnl": PNL_EXPENSE,
        "sub akun pnl": COMM_EXPENSE,
        "sub akun comm exp": SG_OFFICE,
      })
    }
    if (line.marketingDiscount) {
      // Additional discount Quotation yang ditanggung LCH (Agus, 25 November 2026).
      rows.push({
        ...base,
        // Kolom sendiri seperti margin (Agus, 4 Desember 2026); admin cost dan stamp duty polis yang
        // dibayar penuh LCH ikut (Income)/Beban baris ini, tapi tidak di kolom additional discount.
        Additional_Discount_OC: roundCents(line.additionalDiscount),
        Additional_Discount: idr(line.additionalDiscount),
        "(Income)/Beban": idr(line.marketingDiscount),
        Percentage: (p.additionalDiscountPct || 0) / 100,
        "akun pnl": PNL_EXPENSE,
        "sub akun pnl": MARKETING_DISCOUNT,
      })
    }
    // Pendapatan dan beban lain dari upload Per Polis (2 Desember 2026), satu baris per sub akun.
    // Kolom keempat: penerimanya di sub akun comm exp. Nama penerima referral fee dari slip atau
    // form polis (Agus, 4 Desember 2026), seperti LCH Singapore di baris sharing komisi.
    const others: [number, string, string, string][] = [
      [line.sponsorship, PNL_INCOME, OTHER_SUB_ACCOUNT.sponsorship, ""],
      [line.commissionExpense, PNL_EXPENSE, COMM_EXPENSE, ""],
      [line.cashback, PNL_EXPENSE, OTHER_SUB_ACCOUNT.cashback, ""],
      [line.referralFee, PNL_EXPENSE, OTHER_SUB_ACCOUNT.referralFee, p.referralFeeRecipient?.trim() ?? ""],
      [line.lchPremiumExpense, PNL_EXPENSE, OTHER_SUB_ACCOUNT.lchPremiumExpense, ""],
    ]
    for (const [value, account, subAccount, recipient] of others) {
      if (!value) continue
      rows.push({
        ...base,
        "(Income)/Beban": idr(value),
        Percentage: gross ? value / line.gross : 0,
        "akun pnl": account,
        "sub akun pnl": subAccount,
        "sub akun comm exp": recipient,
      })
    }
    return splitInstallments(rows, p.premiumInstallments ?? [])
  })
}

/**
 * Polis dengan premi installment ditulis satu baris per cicilan (Agus, 26 November 2026), seperti
 * nota per cicilan di sistem LCH: Instl = cicilan ke-, Jatuh Tempo Cicilan dari jadwal polis, dan
 * nilai uang dibagi sesuai persen cicilan. Cicilan terakhir menampung pembulatan, jadi jumlah semua
 * cicilan sama dengan nilai polis. Baris diurutkan per cicilan. Polis tanpa installment: Instl 0.
 */
function splitInstallments(
  rows: readonly RecapRow[],
  installments: readonly PremiumInstallment[]
): RecapRow[] {
  if (installments.length < 2) return [...rows]
  const allocated = rows.map(() => new Map<string, number>())
  return installments.flatMap((inst, i) => {
    const last = i === installments.length - 1
    return rows.map((row, r) => {
      const part: RecapRow = {
        ...row,
        Instl: inst.no,
        "Jatuh Tempo Cicilan": recapDate(inst.dueDate),
      }
      for (const key of MONEY) {
        const column = key as keyof RecapRow
        const value = Number(row[column]) || 0
        const before = allocated[r].get(key) ?? 0
        const share = last
          ? roundCents(value - before)
          : roundCents((value * (inst.pct || 0)) / 100)
        allocated[r].set(key, roundCents(before + share))
        part[column] = share
      }
      // Sum insured tidak dicicil: ditulis penuh di cicilan pertama saja.
      if (i > 0) {
        for (const key of FIRST_INSTALLMENT_ONLY) part[key] = 0
      }
      return part
    })
  })
}

/** Kolom yang tidak dibagi per cicilan: hanya ditulis di baris cicilan pertama. */
const FIRST_INSTALLMENT_ONLY = [
  "Sum_Insured_OC",
  "Sum_Insured",
  // Admin cost dan stamp duty dibayar bersama cicilan pertama.
  "Admin_Cost_OC",
  "Admin_Cost",
  "Stamp_Duty_OC",
  "Stamp_Duty",
] as const

const MONEY = new Set<string>([
  "Premium_Gross_OC",
  "Premium_Gross",
  "Premium_Discount_OC",
  "Premium_Discount",
  "Premium_Commission_OC",
  "Premium_Commission",
  "RM_Fee_OC",
  "RM_Fee",
  "(Income)/Beban",
  "Margin_Rate_OC",
  "Margin_Rate",
  "PPh23_OC",
  "PPh23",
  "Additional_Discount_OC",
  "Additional_Discount",
])

/** Kolom export, urutan dan nama persis contoh LCH. Percentage berformat persen seperti contoh. */
export const RECAP_COLUMNS: ExportColumn<RecapRow>[] = RECAP_HEADERS.map((header) => ({
  header,
  value: (row: RecapRow) => row[header],
  type:
    MONEY.has(header) || (FIRST_INSTALLMENT_ONLY as readonly string[]).includes(header)
      ? "money"
      : header === "rate" || header === "Percentage"
        ? "number"
        : "text",
  numFmt: header === "Percentage" ? "0.00%" : undefined,
  width:
    header === "aname" || header === "Object" || header === "Cek Dobel"
      ? 50
      : header === "insured" || header === "Insured Name"
        ? 36
        : undefined,
}))

/**
 * Sub akun sponsorship dan beban di format alternatif Team LCH. Nilainya dari upload Per Polis
 * (2 Desember 2026), ditambah sharing LCH Singapore dan additional discount Quotation.
 */
export const OTHER_ACCOUNTS = [
  "O/I-SPONSORSHIP",
  "MARKETING-CASHBACK",
  "EXPENSE-COMMISIONS",
  "MARKETING-REFERRAL FEE",
  "MARKETING-PREMI BEBAN LCH",
  "MARKETING-DISCOUNT BEBAN LCH",
] as const

type OtherColumn = `${(typeof OTHER_ACCOUNTS)[number]}_${"OC" | "IDR"}`

/**
 * Sheet Per Polis: "modifikasi output produksi" Team LCH, satu baris per polis per asuransi dengan
 * kolom nilai per sub akun. Nama kolom persis catatan Team LCH, termasuk "EXPENSE-COMMISIONS".
 */
export const RECAP_POLICY_HEADERS = [
  "policyno",
  "CERTIFICATENO",
  "tipe",
  "pdate",
  "sdate",
  "edate",
  // Bulan produksi dengan cut off tanggal 5 (Harry dan Agus, 4 Desember 2026); juga dibaca upload.
  "year's",
  "bulan prod LCH",
  "insured",
  "Grouping Insured",
  "cob",
  "toc",
  "asuransi",
  "currency",
  "rate",
  "Object",
  "spil/non spil",
  "source file",
  "Group New Source Rev",
  // Via rekening LCH atau langsung ke asuransi (Harry, 4 Desember 2026).
  "Model Pembayaran Premi",
  // Sum insured bagian asuransi sesuai share (Harry, 4 Desember 2026); upload memakai kolom TSI.
  "Sum_Insured_OC",
  "Sum_Insured_IDR",
  "Premium_Gross_OC",
  "Premium_Gross_IDR",
  "Premium_Discount_OC",
  "Premium_Discount_IDR",
  // Admin cost dan stamp duty polis di baris leader (Agus, 4 Desember 2026); tidak dibaca upload.
  "Admin_Cost_OC",
  "Admin_Cost_IDR",
  "Stamp_Duty_OC",
  "Stamp_Duty_IDR",
  "Commission_OC",
  "Commission_IDR",
  // PPh 23 dari brokerage, info; tidak mengurangi (Income)/Beban (Agus, 4 Desember 2026).
  "PPh23_OC",
  "PPh23_IDR",
  "EF_OC",
  "EF_IDR",
  "O/I-MARGIN_OC",
  "O/I-MARGIN_IDR",
  ...OTHER_ACCOUNTS.flatMap((a) => [`${a}_OC` as OtherColumn, `${a}_IDR` as OtherColumn]),
  "(Income)/Beban",
  "Cek Dobel",
] as const

export type RecapPolicyRow = Record<(typeof RECAP_POLICY_HEADERS)[number], string | number>

/** Baris sheet Per Polis: satu baris per polis per asuransi, nilai per sub akun di kolomnya. */
export function recapPolicyRows(
  policies: RecapPolicy[],
  fx: Record<string, number> = FX
): RecapPolicyRow[] {
  const flags = recapDuplicateFlags(policies)
  return insurerLines(policies, fx).map((line) => {
    const base = baseRow(line)
    const idr = (raw: number) => roundCents(raw * line.rate)
    const values: Record<(typeof OTHER_ACCOUNTS)[number], number> = {
      "O/I-SPONSORSHIP": line.sponsorship,
      "MARKETING-CASHBACK": line.cashback,
      // Beban komisi: sharing brokerage ke LCH Singapore ditambah beban komisi dari upload.
      "EXPENSE-COMMISIONS": line.sgShare + line.commissionExpense,
      "MARKETING-REFERRAL FEE": line.referralFee,
      "MARKETING-PREMI BEBAN LCH": line.lchPremiumExpense,
      // Additional discount Quotation yang ditanggung LCH (Agus, 25 November 2026).
      "MARKETING-DISCOUNT BEBAN LCH": line.marketingDiscount,
    }
    const others = Object.fromEntries(
      OTHER_ACCOUNTS.flatMap((a) => [
        [`${a}_OC`, roundCents(values[a])],
        [`${a}_IDR`, idr(values[a])],
      ])
    ) as Record<OtherColumn, number>
    const otherTotal = OTHER_ACCOUNTS.reduce((sum, a) => sum + values[a], 0)
    return {
      policyno: base.policyno,
      CERTIFICATENO: base.CERTIFICATENO,
      tipe: base.tipe,
      pdate: base.pdate,
      sdate: base.sdate,
      edate: base.edate,
      "year's": base["year's"],
      "bulan prod LCH": base["bulan prod LCH"],
      insured: base.insured,
      "Grouping Insured": base["Grouping Insured"],
      cob: base.cob,
      toc: base.toc,
      asuransi: base.asuransi,
      currency: base.currency,
      rate: base.rate,
      Object: base.Object,
      "spil/non spil": base["spil/non spil"],
      "source file": base["source file"],
      "Group New Source Rev": base["Group New Source Rev"],
      "Model Pembayaran Premi": base["Model Pembayaran Premi"],
      Sum_Insured_OC: roundCents(line.sumInsured),
      Sum_Insured_IDR: idr(line.sumInsured),
      Premium_Gross_OC: roundCents(line.gross),
      Premium_Gross_IDR: idr(line.gross),
      Premium_Discount_OC: roundCents(line.discount),
      Premium_Discount_IDR: idr(line.discount),
      Admin_Cost_OC: roundCents(line.adminCost),
      Admin_Cost_IDR: idr(line.adminCost),
      Stamp_Duty_OC: roundCents(line.stampDuty),
      Stamp_Duty_IDR: idr(line.stampDuty),
      Commission_OC: roundCents(line.commission),
      Commission_IDR: idr(line.commission),
      PPh23_OC: roundCents(line.pph23),
      PPh23_IDR: idr(line.pph23),
      EF_OC: roundCents(line.fee),
      EF_IDR: idr(line.fee),
      "O/I-MARGIN_OC": roundCents(line.margin),
      "O/I-MARGIN_IDR": idr(line.margin),
      ...others,
      "(Income)/Beban": idr(line.commission + line.fee + line.margin + otherTotal),
      "Cek Dobel": flags.get(line.policy) ?? "",
    }
  })
}

const POLICY_TEXT = new Set<string>(
  RECAP_POLICY_HEADERS.slice(0, RECAP_POLICY_HEADERS.indexOf("Sum_Insured_OC"))
)

/**
 * Kolom nilai Per Polis yang dihitung sistem, tidak dibaca upload dan tidak ada di template: sum
 * insured bagian asuransi (upload memakai kolom TSI polis), PPh 23 (dihitung dari brokerage), serta
 * admin cost dan stamp duty (isian polis).
 */
export const RECAP_POLICY_SYSTEM_VALUES: readonly string[] = [
  "Sum_Insured_OC",
  "Sum_Insured_IDR",
  "PPh23_OC",
  "PPh23_IDR",
  "Admin_Cost_OC",
  "Admin_Cost_IDR",
  "Stamp_Duty_OC",
  "Stamp_Duty_IDR",
]

export const RECAP_POLICY_COLUMNS: ExportColumn<RecapPolicyRow>[] = RECAP_POLICY_HEADERS.map(
  (header) => ({
    header,
    value: (row: RecapPolicyRow) => row[header],
    type:
      header === "rate"
        ? "number"
        : POLICY_TEXT.has(header) || header === "Cek Dobel"
          ? "text"
          : "money",
    width: header === "Object" || header === "Cek Dobel" ? 50 : header === "insured" ? 36 : undefined,
  })
)

/** Pendapatan satu polis untuk satu asuransi dalam IDR, untuk laporan per akun per bulan. */
export interface RecapIncome {
  /** Kolom Grouping Insured, lihat `recapAccount`. */
  account: string
  /** Bulan produksi "YYYY-MM", sama dengan kolom thn dan mth. */
  month: string
  sourceCode: string | null
  /** Kode sub akun EF asuransinya dari Master Data, misalnya `ef_mag`. */
  feeSubAccountCode: string | null
  commission: number
  fee: number
  margin: number
  /** Sharing brokerage ke LCH Singapore (baris EXPENSE / COMM EXPENSE), positif. */
  sgShare: number
  /** Additional discount Quotation yang ditanggung LCH (baris MARKETING-DISCOUNT), positif. */
  marketingDiscount: number
  /** O/I-SPONSORSHIP dari upload Per Polis, negatif seperti pendapatan lain. */
  sponsorship: number
  /** Beban dari upload Per Polis, positif. Beban komisi di luar sharing LCH Singapore. */
  commissionExpense: number
  cashback: number
  referralFee: number
  lchPremiumExpense: number
}

/** Komisi, fee, dan margin per polis per asuransi dengan aturan dan pembulatan Rekap Produksi. */
export function recapIncome(
  policies: RecapPolicy[],
  fx: Record<string, number> = FX
): RecapIncome[] {
  return insurerLines(policies, fx).map((line) => {
    const idr = (raw: number) => roundCents(raw * line.rate)
    return {
      account: recapAccount(line.policy),
      month: recapMonth(line.policy),
      sourceCode: line.policy.sourceCode,
      feeSubAccountCode: line.insurer.feeSubAccountCode ?? null,
      commission: idr(line.commission),
      fee: idr(line.fee),
      margin: idr(line.margin),
      sgShare: idr(line.sgShare),
      marketingDiscount: idr(line.marketingDiscount),
      sponsorship: idr(line.sponsorship),
      commissionExpense: idr(line.commissionExpense),
      cashback: idr(line.cashback),
      referralFee: idr(line.referralFee),
      lchPremiumExpense: idr(line.lchPremiumExpense),
    }
  })
}

/** Additional discount beban LCH satu polis untuk satu asuransinya, dalam IDR. */
export interface AdditionalDiscountLine {
  policy: RecapPolicy
  insurer: string
  /** Bulan produksi "YYYY-MM". */
  month: string
  /** Premi bruto bagian asuransi ini. */
  gross: number
  /** Persen additional discount × premi bruto, sama dengan kolom Additional_Discount Rekap Produksi. */
  additionalDiscount: number
  /**
   * Admin cost dan stamp duty polis yang dibayar penuh LCH. Kolom MARKETING EXP-DISCOUNT di report
   * memuatnya, form accrual tidak.
   */
  lchCharges: number
}

/**
 * Additional discount per polis per asuransi untuk form accrual, tanpa beban marketing lain (Agus,
 * 22 Desember 2026). Pembulatannya sama dengan `recapIncome`: additional discount + `lchCharges` =
 * MARKETING EXP-DISCOUNT Laporan MOM dan Reserve Basis. Polis tanpa additional discount dilewati.
 */
export function additionalDiscountLines(
  policies: RecapPolicy[],
  fx: Record<string, number> = FX
): AdditionalDiscountLine[] {
  return insurerLines(policies, fx).flatMap((line) => {
    const idr = (raw: number) => roundCents(raw * line.rate)
    const additionalDiscount = idr(line.additionalDiscount)
    if (!additionalDiscount) return []
    return [
      {
        policy: line.policy,
        insurer: line.insurer.insurer,
        month: recapMonth(line.policy),
        gross: idr(line.gross),
        additionalDiscount,
        lchCharges: roundCents(idr(line.marketingDiscount) - additionalDiscount),
      },
    ]
  })
}

/** Penjelasan kolom yang ditambahkan untuk catatan Team LCH. */
export const RECAP_NOTES = [
  "Rekap Produksi: satu baris per polis per asuransi per unsur pendapatan. Premi dan diskon hanya ditulis di baris COMM, jadi jumlah premi tidak dobel.",
  "Bulan produksi (thn, mth, year's, bulan prod LCH) dan periode report: cut off produksi tanggal 5 bulan berikutnya. Polis masuk bulan tanggal mulainya, kecuali dicatat sesudah bulan itu ditutup: polis itu masuk bulan produksi terbuka paling awal. Setelah cut off, nilai polis di bulan itu tidak bisa diubah lagi kecuali oleh Admin; koreksinya lewat endorsement. Upload Per Polis bisa menentukan bulannya lewat kolom year's dan bulan prod LCH.",
  "akun pnl: INCOME untuk pendapatan dan EXPENSE untuk beban. Pendapatan ditulis negatif dan beban positif, seperti kolom (Income)/Beban contoh LCH.",
  "Instl: cicilan ke- untuk polis dengan premi installment; 0 = premi dibayar sekaligus. Polis installment ditulis satu baris per cicilan: premi, diskon, komisi, EF, margin, dan beban dibagi sesuai persen cicilan (cicilan terakhir menampung pembulatan), dan Jatuh Tempo Cicilan dari jadwal polis. Admin cost dan stamp duty ditulis penuh di cicilan pertama. Sheet Per Polis tetap satu baris per polis.",
  "Cek Dobel: tanda polis yang kemungkinan tercatat dua kali, barisnya berwarna oranye. Datanya tetap ditulis dan ikut dijumlah; cek di Policy Database lalu hapus atau perbaiki yang dobel. Aturannya: no. polis sama dipakai lebih dari satu data, atau tipe, tertanggung, COB, tanggal mulai dan berakhir, mata uang, dan premi sama dengan nomor polis berbeda (misalnya polis sementara dari CI yang juga diinput manual).",
  "sub akun pnl: COMM = brokerage; baris EF = additional fee, sub akunnya mengikuti Sub akun EF asuransi di Master Data > Asuransi & Adjuster (Multi Artha Guna: EF (MAG); belum diatur: EF); nilai EF sebelum PPN (incl. VAT × 97,8%; EF MAG incl. VAT = fee − PPN komisi, sesuai produksi MAG); O/I-MARGIN = margin deklarasi MOP (premi tagihan ke klien − premi ke asuransi menurut rate MOP).",
  "spil/non spil: SPIL bila klien polis ditandai SPIL Program di Database Klien; selain itu Non SPIL.",
  "source file: Placement untuk polis dari placing slip, Policy Database untuk polis yang diinput langsung, Deklarasi MOP untuk deklarasi.",
  "Object: objek pertanggungan dari baris Interest slip (kendaraan, barang, alat), atau lokasi risiko polis bila tidak ada.",
  "Sum_Insured_OC dan Sum_Insured (IDR): sum insured bagian asuransi sesuai share, hanya di baris COMM dan di cicilan pertama, jadi jumlahnya tidak dobel. Endorsement dan pembatalan berisi tambahan atau pengurangan UP; deklarasi MOP berisi nilai deklarasi.",
  "Model Pembayaran Premi: premi dibayar klien via rekening LCH atau langsung ke asuransi, isian polis Baru dan Renewal (pilihan di Master Data > Model Pembayaran Premi). Endorsement, pembatalan, dan deklarasi mengikuti polis induknya; kosong berarti belum diisi.",
  "PPh23_OC dan PPh23 (IDR): PPh 23 2% dari brokerage sebelum PPN yang dipotong asuransi, hanya di baris COMM brokerage (additional fee/EF tidak dipotong PPh 23) dan dibagi per cicilan seperti komisi. Ditulis positif, dan negatif di pembatalan atau pengurangan premi seperti komisinya yang berbalik tanda. Kolom ini hanya info: PPh 23 adalah kredit pajak LCH, jadi Premium_Commission dan (Income)/Beban tetap sebelum pajak.",
  "Admin_Cost_OC/Admin_Cost dan Stamp_Duty_OC/Stamp_Duty: admin cost (biaya polis) dan stamp duty (materai) polis, ditulis penuh di baris COMM asuransi leader dan di cicilan pertama, tidak dibagi per share. Keduanya ditagihkan untuk asuransi, bukan pendapatan LCH, jadi tidak masuk (Income)/Beban; polis yang dibayar penuh LCH membebankannya di baris MARKETING-DISCOUNT BEBAN LCH.",
  "Per Polis: format alternatif Team LCH, satu baris per polis per asuransi dengan kolom nilai per sub akun. Sum insured, PPh 23, admin cost, dan stamp duty diisi sistem dan tidak dibaca saat upload.",
  "Beban komisi: sharing brokerage ke LCH Singapore (isian Sharing Komisi LCH Singapore di placing slip/polis) ditulis sebagai baris EXPENSE / COMM EXPENSE dengan sub akun comm exp LCH Insurance Brokers Pte Ltd, dan kolom EXPENSE-COMMISIONS di sheet Per Polis.",
  "MARKETING-DISCOUNT BEBAN LCH: additional discount Quotation di polis (persen dari gross premium), ditanggung LCH dan tidak mengurangi premi ke asuransi. Polis yang dibayar penuh LCH (discount + additional discount 100%) juga memasukkan admin cost dan stamp duty. Ditulis sebagai baris EXPENSE dan kolom MARKETING-DISCOUNT BEBAN LCH di sheet Per Polis. Di sheet Rekap Produksi, additional discount-nya juga ditulis di kolom Additional_Discount_OC dan Additional_Discount baris itu, seperti kolom margin di baris O/I-MARGIN; admin cost dan stamp duty polis yang dibayar penuh LCH tidak termasuk di kolom ini.",
  "O/I-SPONSORSHIP (pendapatan) dan beban MARKETING-CASHBACK, MARKETING-REFERRAL FEE, MARKETING-PREMI BEBAN LCH, serta beban komisi di luar sharing LCH Singapore berasal dari upload polis Per Polis di Policy Database. Nilainya dibagi ke asuransi sesuai share dan ditulis sebagai baris sub akunnya sendiri; beban komisi dari upload memakai sub akun COMM EXPENSE tanpa penerima di sub akun comm exp. Polis yang diinput lewat form berisi 0, kecuali MARKETING-REFERRAL FEE: referral fee placing slip dan form polis ikut ditulis, berupa nominal yang dibagi sesuai share atau persen × brokerage sebelum PPN bagian asuransi itu. Nama penerima referral fee (isian placing slip atau form polis) ditulis di sub akun comm exp baris MARKETING-REFERRAL FEE.",
] as const

/** Warna baris yang bertanda dobel. */
const DUPLICATE_FILL = "FFFCE4D6"

/** Keterangan tambahan Rekap Produksi versi 2, ditulis sebelum keterangan umum. */
export const RECAP_NOTES_V2 = [
  "Versi 2 (Harry, 4 Desember 2026): sama dengan versi 1, kecuali baris EF dan tanpa sheet Per Polis. Sheet Per Polis dan upload polis tetap memakai versi 1.",
  "EF MAG (asuransi dengan Sub akun EF \"EF (MAG)\" di Master Data > Asuransi & Adjuster) ditulis sebagai baris COMM, karena dibayar MAG sebagai komisi lewat nota manual atas nama tertanggung polis lain. Tertanggung, no. polis, tipe, COB, type of cover, grouping, dan kolom identitas lain diambil dari Polis Nota EF MAG yang dipilih di Policy Database; bulan produksi, asuransi, mata uang, kurs, cicilan, dan nilainya tetap dari polis asal, yang ditulis di kolom Note. Nilainya di Premium_Commission_OC, Premium_Commission, dan (Income)/Beban.",
  "Polis yang belum memilih Polis Nota EF MAG tetap ditulis atas nama polis asal dengan Note \"EF MAG: polis nota EF MAG belum dipilih di Policy Database\". Endorsement, pembatalan, dan deklarasi yang kosong ikut Polis Nota EF MAG polis induknya.",
  "EF asuransi lain ditulis sebagai pendapatan O/I-SPONSORSHIP (akun pnl INCOME), nilainya di kolom (Income)/Beban seperti sponsorship dari upload Per Polis.",
] as const

/** Keterangan rekap satu akun, ditulis paling atas. */
function accountNotes(account: string, version: RecapVersion): string[] {
  const scope = `Akun ${account}: hanya baris dengan Grouping Insured ini. Jumlah semua akun sama dengan rekap tanpa pilihan akun. Cek Dobel tetap membandingkan dengan polis akun lain.`
  return version === 1
    ? [scope]
    : [
        scope,
        "EF MAG ikut akun polis notanya: EF MAG polis akun ini ditulis di rekap akun lain bila polis notanya milik akun lain, dan sebaliknya.",
      ]
}

/**
 * Workbook Rekap Produksi: sheet Rekap Produksi (format LCH), Per Polis, dan Keterangan. Versi 2
 * tanpa sheet Per Polis. `policies` berisi semua polis periode walaupun hanya satu akun yang
 * ditulis (lihat `recapAccountRows`). Mengembalikan jumlah polis yang tertulis.
 */
export function fillProductionRecap(
  wb: Workbook,
  policies: RecapPolicy[],
  { start, end, account }: RecapScope,
  printedOn: string,
  fx: Record<string, number> = FX,
  version: RecapVersion = 1
): number {
  const rows = recapAccountRows(recapRows(policies, fx, version), account)
  const recap = addExportSheet(wb, { sheet: "Rekap Produksi", columns: RECAP_COLUMNS, rows })
  const perPolicy =
    version === 1
      ? addExportSheet(wb, {
          sheet: "Per Polis",
          columns: RECAP_POLICY_COLUMNS,
          rows: recapAccountRows(recapPolicyRows(policies, fx), account),
        })
      : null
  // Baris bertanda dobel diberi warna supaya mudah dicek; nilainya tetap ikut dijumlah.
  for (const ws of perPolicy ? [recap, perPolicy] : [recap]) {
    const flagColumn = ws.getRow(1).values as unknown[]
    const index = flagColumn.indexOf("Cek Dobel")
    ws.eachRow((row, n) => {
      if (n === 1 || !row.getCell(index).value) return
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: DUPLICATE_FILL } }
      })
    })
  }
  const notes = wb.addWorksheet("Keterangan")
  notes.getColumn(1).width = 130
  notes.getCell("A1").value = version === 1 ? "Keterangan Rekap Produksi" : "Keterangan Rekap Produksi Versi 2"
  notes.getCell("A1").font = { bold: true, size: 13 }
  notes.getCell("A2").value =
    `Periode bulan produksi ${dateShort(start)} s/d ${dateShort(end)}. Dibuat ${dateShort(printedOn)}.`
  const lines: readonly string[] = [
    ...(account ? accountNotes(account, version) : []),
    ...(version === 1
      ? RECAP_NOTES
      : [...RECAP_NOTES_V2, ...RECAP_NOTES.filter((text) => !text.startsWith("Per Polis:"))]),
  ]
  lines.forEach((text, i) => {
    const cell = notes.getCell(`A${i + 4}`)
    cell.value = text
    cell.alignment = { wrapText: true, vertical: "top" }
  })
  return new Set(rows.map((row) => `${row.policyno}|${row.CERTIFICATENO}`)).size
}
