/**
 * Report loss ratio dari template Team LCH (20 November 2026):
 * - Loss Ratio per Asuransi, seperti laporan MAG "Produksi Lestari Cipta Hokindo all COB"
 *   (documents/report template/COB.pdf): per asuransi, per COB, per tahun polis: gross premium,
 *   net premium, klaim, dan rasio terhadap gross dan net.
 * - Loss Ratio Akun per Asuransi, seperti "Calculation LOSS RATIO DBEST": satu akun (grouping
 *   insured) per tahun polis per asuransi: share, premi gross, BF, diskon, EF, total outgo, net
 *   premium, klaim, dan loss ratio, lalu gabungan semua tahun dan sheet per asuransi.
 *
 * Nilainya bagian tiap asuransi sesuai share. Klaim memakai nilai disetujui/dibayar + adjuster
 * fee − salvage, tanpa klaim Rejected, sama dengan loss ratio polis di form klaim (MoM poin 13).
 * Semua nilai dalam IDR: polis memakai `policyRate`, klaim kurs tetap report.
 *
 * Workbook Loss Ratio per Asuransi mengikuti Excel "Produksi Lestari Cipta Hokindo all COB" dari
 * MAG (Agus, 18 Desember 2026): Data Produksi, Sum Produksi, Klaim, dan Sum Klaim untuk tahun
 * terakhir periode, lalu COMPAR PREMI VS CLAIM.
 */
import type { Borders, Fill, Workbook, Worksheet } from "exceljs"

import { BROKERAGE_VAT_RATE, beforeVat, feeBeforeVat, FX, magCommissionVat, policyRate, roundCents } from "./calc"
import type { ClaimStatRow } from "./claim-statistics"
import type { ClaimStatus, PolicyType } from "./data/types"
import { dateShort, MONTH_NAMES_ID, MONTH_NAMES_SHORT } from "./format"
import { lossRatioClaimValue } from "./loss-ratio"
import { recapDate, recapIdentity, type RecapPolicy } from "./production-recap"

export interface LrInsurerShare {
  insurer: string
  /** Persen, misalnya 25. */
  share: number
  /** Additional fee (EF) asuransi ini dalam persen premi. */
  additionalFeePct: number
  /** EF asuransi ini sudah termasuk PPN 2,2%. */
  additionalFeeIncludeVat?: boolean
  /** Kode Sub akun EF asuransi dari Master Data; `ef_mag` = EF seperti produksi MAG. */
  feeSubAccountCode?: string | null
}

export interface LrPolicy {
  id: string
  /** Polis Baru/Renewal pembuka tahun polis; sama dengan id untuk polis Baru/Renewal. */
  rootId: string
  /** Tanggal mulai tahun polis "YYYY-MM-DD". */
  yearStart: string
  policyNo: string
  type: PolicyType
  cobCode: string
  /** Nama COB master, misalnya "PROPERTY". */
  cob: string
  /** Grouping insured, atau nama klien/tertanggung bila kosong. */
  account: string
  currency: string
  /** Kurs ke Rupiah dari upload; kosong = kurs tetap report, lihat `policyRate`. */
  exchangeRate?: number | null
  premium: number
  discount: number
  brokeragePct: number
  /** Brokerage sudah termasuk PPN 2,2%. */
  includeVat?: boolean
  insurers: LrInsurerShare[]
}

export interface LrClaim {
  id: string
  claimNo: string
  /** Polis Baru/Renewal tahun polis klaim. */
  rootId: string
  status: ClaimStatus
  paidAmount: number
  adjusterFeeAmount: number
  salvageAmount: number
  currency: string
}

export interface LossRatioReportData {
  policies: LrPolicy[]
  claims: LrClaim[]
  /** Data lampiran Loss Ratio per Asuransi; hanya dimuat untuk report itu. */
  attachment?: LrAttachment
}

/**
 * Data lampiran tahun terakhir periode, yaitu baris "as at" di COMPAR: polis yang tahun polisnya
 * mulai `start` s/d akhir periode, dan klaim tahun polis itu.
 */
export interface LrAttachment {
  /** Lihat `attachmentStart`. */
  start: string
  /** Data rekap per id polis (`LrPolicy.id`), untuk kolom identitas Data Produksi. */
  policies: Record<string, RecapPolicy>
  /** Register klaim, dicocokkan lewat nomor klaim. */
  claims: ClaimStatRow[]
  /** Nama status klaim dari Master Data. */
  statusLabels: Record<ClaimStatus, string>
}

/**
 * Awal lampiran: 1 Januari tahun akhir periode, atau awal periode bila lebih akhir. Excel MAG
 * melampirkan produksi dan klaim Januari s/d November 2026 untuk baris "as at 30 November".
 */
export function attachmentStart(start: string, end: string) {
  const jan1 = `${end.slice(0, 4)}-01-01`
  return start > jan1 ? start : jan1
}

/** Nilai satu asuransi pada satu kelompok, dalam IDR. */
export interface LrAmounts {
  gross: number
  /** Brokerage sebelum PPN. */
  brokerage: number
  discount: number
  /** Additional fee sebelum PPN. */
  fee: number
  /** PPN 2,2% atas brokerage dan fee, di dalam persen (incl. VAT) atau ditambahkan (excl. VAT). */
  vat: number
  claim: number
}

const emptyAmounts = (): LrAmounts => ({ gross: 0, brokerage: 0, discount: 0, fee: 0, vat: 0, claim: 0 })

/**
 * Total outgo = BF + diskon + EF + PPN; net premium = gross − total outgo, sama dengan Net ke
 * asuransi di Ringkasan Penutupan placing (22 November 2026).
 */
export function outgo(a: LrAmounts) {
  return roundCents(a.brokerage + a.discount + a.fee + a.vat)
}
export function netPremium(a: LrAmounts) {
  return roundCents(a.gross - outgo(a))
}
/** Rasio klaim terhadap dasar; null bila dasarnya 0 atau kurang. */
export function ratio(claim: number, base: number) {
  return base > 0 ? claim / base : null
}

const AMOUNT_KEYS = ["gross", "brokerage", "discount", "fee", "vat", "claim"] as const

function add(target: LrAmounts, source: Partial<LrAmounts>) {
  for (const key of AMOUNT_KEYS) target[key] += source[key] ?? 0
}

function rounded(a: LrAmounts): LrAmounts {
  return {
    gross: roundCents(a.gross),
    brokerage: roundCents(a.brokerage),
    discount: roundCents(a.discount),
    fee: roundCents(a.fee),
    vat: roundCents(a.vat),
    claim: roundCents(a.claim),
  }
}

/** Klaim incurred 100% dalam IDR: disetujui/dibayar + adjuster fee − salvage; Rejected 0. */
export function claimIncurred(c: LrClaim, fx: Record<string, number> = FX) {
  if (c.status === "Rejected") return 0
  const rate = fx[c.currency] ?? 1
  return (lossRatioClaimValue(c) + (c.adjusterFeeAmount || 0) - (c.salvageAmount || 0)) * rate
}

/** Bagian premi, BF, diskon, dan EF satu asuransi dari satu polis, dalam IDR. */
export function policyShare(p: LrPolicy, ins: LrInsurerShare, fx: Record<string, number> = FX) {
  const rate = policyRate(p, fx)
  const part = (p.premium * ins.share) / 100
  // Brokerage dan EF sebelum PPN, PPN-nya terpisah (Agus dan Harry, 22 November 2026).
  const brokerage = beforeVat((part * p.brokeragePct) / 100, p.includeVat) * rate
  // EF incl. VAT = nominal × 97,8%; PPN EF = 2,2% × nominal, di dalam maupun ditambahkan
  // (sheet TARIF EF Team LCH, 23 November 2026). EF MAG tidak kena PPN sendiri: EF = nominal − PPN
  // komisi, dan PPN-nya hanya PPN komisi (outgo 42,5% = 15% + 27,17% + 0,33%).
  const feeGross = ((part * (ins.additionalFeePct || 0)) / 100) * rate
  const commissionVat = magCommissionVat(ins, brokerage, p.includeVat)
  return {
    gross: part * rate,
    brokerage,
    discount: ((p.discount * ins.share) / 100) * rate,
    fee: feeBeforeVat(feeGross, ins.additionalFeeIncludeVat, commissionVat),
    vat: (brokerage + (commissionVat === undefined ? feeGross : 0)) * BROKERAGE_VAT_RATE,
  }
}

/**
 * `policyShare` dibulatkan ke sen, seperti satu baris Data Produksi, supaya jumlah sheet Sum
 * Produksi sama persis dengan baris tahun di COMPAR.
 */
export function roundedShare(p: LrPolicy, ins: LrInsurerShare, fx: Record<string, number> = FX) {
  const s = policyShare(p, ins, fx)
  return {
    gross: roundCents(s.gross),
    brokerage: roundCents(s.brokerage),
    discount: roundCents(s.discount),
    fee: roundCents(s.fee),
    vat: roundCents(s.vat),
  }
}

/** Bagian klaim satu asuransi (IDR), dibulatkan ke sen seperti satu baris sheet Klaim. */
const claimPart = (incurred: number, share: number) => roundCents((incurred * share) / 100)

/** Polis per id, untuk membagi klaim sesuai share asuransi polis tahun polisnya. */
function rootsById(data: LossRatioReportData) {
  return new Map(data.policies.filter((p) => p.id === p.rootId).map((p) => [p.id, p]))
}

// Loss Ratio per Asuransi per COB per tahun (COB.pdf)

export interface LrYearRow extends LrAmounts {
  year: string
  /** Akun dengan klaim terbesar di baris ini, seperti catatan di laporan MAG. */
  topClaimAccount: string | null
}

export interface LrCobTable {
  cobCode: string
  cob: string
  years: LrYearRow[]
  total: LrAmounts
}

export interface InsurerCobLossRatio {
  insurer: string
  cobs: LrCobTable[]
  /** ALL BISNIS: semua COB per tahun. */
  all: LrCobTable
}

/**
 * Urutan tabel COB seperti COB.pdf MAG: Property, Motor Vehicle, Marine Cargo, Engineering,
 * Liability, General Accident, Miscellaneous, Hull, Health. COB lain menyusul urut kode.
 */
const MAG_COB_ORDER = ["01", "02", "03", "08", "09", "10", "12", "04", "13"]

function compareCob(a: string, b: string) {
  const rank = (code: string) => {
    const i = MAG_COB_ORDER.indexOf(code)
    return i < 0 ? MAG_COB_ORDER.length : i
  }
  return rank(a) - rank(b) || a.localeCompare(b)
}

/**
 * Loss ratio per asuransi, per COB, per tahun mulai polis. `insurer` kosong berarti semua
 * asuransi yang punya premi atau klaim di data; urut nama.
 */
export function insurerCobLossRatio(
  data: LossRatioReportData,
  insurer?: string | null,
  fx: Record<string, number> = FX
): InsurerCobLossRatio[] {
  type Cell = LrAmounts & { accounts: Map<string, number> }
  // insurer → cobCode → year → nilai
  const tree = new Map<string, Map<string, Map<string, Cell>>>()
  const cobNames = new Map<string, string>()
  const cell = (ins: string, cobCode: string, year: string) => {
    const cobs = tree.get(ins) ?? new Map<string, Map<string, Cell>>()
    tree.set(ins, cobs)
    const years = cobs.get(cobCode) ?? new Map<string, Cell>()
    cobs.set(cobCode, years)
    const c = years.get(year) ?? { ...emptyAmounts(), accounts: new Map<string, number>() }
    years.set(year, c)
    return c
  }
  const wanted = (name: string) => !insurer || name === insurer

  for (const p of data.policies) {
    cobNames.set(p.cobCode, p.cob)
    for (const ins of p.insurers) {
      if (!wanted(ins.insurer)) continue
      add(cell(ins.insurer, p.cobCode, p.yearStart.slice(0, 4)), roundedShare(p, ins, fx))
    }
  }
  const roots = rootsById(data)
  for (const c of data.claims) {
    const root = roots.get(c.rootId)
    if (!root) continue
    const incurred = claimIncurred(c, fx)
    for (const ins of root.insurers) {
      if (!wanted(ins.insurer)) continue
      const part = claimPart(incurred, ins.share)
      const target = cell(ins.insurer, root.cobCode, root.yearStart.slice(0, 4))
      target.claim += part
      target.accounts.set(root.account, (target.accounts.get(root.account) ?? 0) + part)
    }
  }

  const topAccount = (accounts: Map<string, number>) => {
    let best: [string, number] | null = null
    for (const entry of accounts) if (entry[1] > 0 && (!best || entry[1] > best[1])) best = entry
    return best ? best[0] : null
  }
  const tableOf = (cobCode: string, cob: string, years: Map<string, Cell>): LrCobTable => {
    const rows = [...years.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([year, c]) => ({ year, ...rounded(c), topClaimAccount: topAccount(c.accounts) }))
    const total = emptyAmounts()
    rows.forEach((r) => add(total, r))
    return { cobCode, cob, years: rows, total: rounded(total) }
  }

  return [...tree.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "id"))
    .map(([name, cobs]) => {
      const tables = [...cobs.entries()]
        .sort(([a], [b]) => compareCob(a, b))
        .map(([code, years]) => tableOf(code, cobNames.get(code) ?? code, years))
      const allYears = new Map<string, Cell>()
      for (const years of cobs.values()) {
        for (const [year, c] of years) {
          const target = allYears.get(year) ?? { ...emptyAmounts(), accounts: new Map<string, number>() }
          add(target, c)
          for (const [acc, v] of c.accounts) target.accounts.set(acc, (target.accounts.get(acc) ?? 0) + v)
          allYears.set(year, target)
        }
      }
      return { insurer: name, cobs: tables, all: tableOf("ALL", "ALL BISNIS", allYears) }
    })
}

// Lampiran Loss Ratio per Asuransi (Excel produksi MAG, 18 Desember 2026)

/** Kolom identitas Data Produksi, sama dengan kolom Rekap Produksi bernama sama. */
const IDENTITY_HEADERS = [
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
  "pdate",
  "sdate",
  "edate",
  "adate",
  "currency",
  "rate",
] as const

/** Kolom nilai Data Produksi, OC lalu IDR. */
const PRODUCTION_AMOUNT_HEADERS = [
  "Premium_Gross_OC",
  "Premium_Gross",
  "Premium_Discount_OC",
  "Premium_Discount",
  "Premium_Commission_OC",
  "Premium_Commission",
  "RM_Fee_OC",
  "RM_Fee",
  "PPN_OC",
  "PPN",
] as const

/**
 * Kolom sheet Data Produksi: persis data produksi MAG, ditambah PPN. Data MAG menulis komisi dan
 * RM_Fee sebelum PPN dan Net Premi tanpa PPN, sedangkan net premium report ini dikurangi PPN 2,2%
 * atas brokerage dan EF (Net ke asuransi di placing), jadi PPN-nya ditulis di kolom sendiri.
 */
export const MAG_PRODUCTION_HEADERS = [...IDENTITY_HEADERS, ...PRODUCTION_AMOUNT_HEADERS] as const

export type MagProductionHeader = (typeof MAG_PRODUCTION_HEADERS)[number]

/** Satu baris Data Produksi: satu polis (record) untuk satu asuransi sesuai share. */
export interface MagProductionRow {
  insurer: string
  cobCode: string
  values: Record<MagProductionHeader, string | number>
}

/** Satu baris sheet Klaim: satu klaim untuk satu asuransi polis tahun polisnya. */
export interface MagClaimRow {
  insurer: string
  cobCode: string
  /** "01 - PROPERTY", sama dengan kolom cob Data Produksi. */
  cob: string
  claimNo: string
  insuredName: string
  policyNo: string
  /** Share asuransi sebagai pecahan: 0,6 = 60%. */
  share: number
  /** Nilai bagian asuransi dalam IDR. */
  sumInsured: number
  estimatedLoss: number
  /** Nilai klaim loss ratio bagian asuransi (IDR), sama dengan kolom SUM OF CLAIM di COMPAR. */
  claim: number
  rejected: boolean
  lossDate: string | null
  reportedDate: string | null
  documentCompleteDate: string | null
  spkDate: string | null
  status: string
  remark: string | null
  note: string | null
}

export interface MagAttachment {
  start: string
  production: MagProductionRow[]
  claims: MagClaimRow[]
}

const codeName = (code: string | null | undefined, name: string) => (code ? `${code} - ${name}` : name)
/** Nilai keluar ditulis negatif seperti data MAG; 0 tetap 0, bukan -0. */
const negative = (value: number) => (value ? -value : 0)

/**
 * Asuransi tunggal ditulis DIRECT INSURANCE; polis co-insurance COINSURANCE LEADER untuk asuransi
 * leader dan COINSURANCE MEMBER untuk anggota, seperti kolom INS_TYPE data MAG.
 */
function insuranceType(detail: RecapPolicy, insurer: string) {
  if (detail.insurers.length < 2) return "DIRECT INSURANCE"
  const leader = detail.insurers.find((i) => i.leader) ?? detail.insurers[0]
  return leader.insurer === insurer ? "COINSURANCE LEADER" : "COINSURANCE MEMBER"
}

function productionIdentity(
  p: LrPolicy,
  ins: LrInsurerShare,
  detail: RecapPolicy | undefined,
  rate: number
): Record<(typeof IDENTITY_HEADERS)[number], string | number> {
  if (!detail) {
    // Data rekap polis tidak termuat: barisnya tetap ditulis supaya jumlahnya sama dengan COMPAR.
    return {
      thn: Number(p.yearStart.slice(0, 4)),
      mth: Number(p.yearStart.slice(5, 7)),
      insured: p.account,
      aname: p.account,
      source: "",
      cob: codeName(p.cobCode, p.cob.toUpperCase()),
      toc: "",
      tipe: "",
      INS_TYPE: "",
      tgl_paid: 0,
      policyno: p.policyNo,
      CERTIFICATENO: "",
      pdate: "",
      sdate: recapDate(p.yearStart),
      edate: "",
      adate: "",
      currency: p.currency,
      rate,
    }
  }
  const insurer = detail.insurers.find((i) => i.insurer === ins.insurer) ?? {
    insurer: ins.insurer,
    share: ins.share,
    additionalFeePct: ins.additionalFeePct,
  }
  const row = recapIdentity(detail, insurer, rate)
  const identity = Object.fromEntries(IDENTITY_HEADERS.map((h) => [h, row[h]])) as Record<
    (typeof IDENTITY_HEADERS)[number],
    string | number
  >
  return { ...identity, INS_TYPE: insuranceType(detail, ins.insurer) }
}

const claimDate = (c: Pick<MagClaimRow, "reportedDate" | "lossDate">) => c.reportedDate ?? c.lossDate ?? ""

/**
 * Baris Data Produksi dan Klaim tahun lampiran, sesuai urutan data MAG: produksi per bulan
 * produksi lalu nomor polis, klaim per tanggal lapor. `insurer` kosong berarti semua asuransi.
 * Null bila data lampiran tidak dimuat.
 */
export function magAttachment(
  data: LossRatioReportData,
  insurer?: string | null,
  fx: Record<string, number> = FX
): MagAttachment | null {
  const att = data.attachment
  if (!att) return null
  const wanted = (name: string) => !insurer || name === insurer

  const production: MagProductionRow[] = []
  for (const p of data.policies) {
    if (p.yearStart < att.start) continue
    const detail = att.policies[p.id]
    // Polis induk MOP tanpa premi deposit tidak punya produksi, sama dengan Rekap Produksi.
    if (detail?.openCoverMaster && p.premium === 0) continue
    const rate = policyRate(p, fx)
    // Kurs 1: nilai dalam mata uang polis untuk kolom _OC.
    const original = { ...p, exchangeRate: 1 }
    for (const ins of p.insurers) {
      if (!wanted(ins.insurer)) continue
      const oc = roundedShare(original, ins, fx)
      const idr = roundedShare(p, ins, fx)
      production.push({
        insurer: ins.insurer,
        cobCode: p.cobCode,
        values: {
          ...productionIdentity(p, ins, detail, rate),
          Premium_Gross_OC: oc.gross,
          Premium_Gross: idr.gross,
          Premium_Discount_OC: negative(oc.discount),
          Premium_Discount: negative(idr.discount),
          Premium_Commission_OC: negative(oc.brokerage),
          Premium_Commission: negative(idr.brokerage),
          RM_Fee_OC: negative(oc.fee),
          RM_Fee: negative(idr.fee),
          PPN_OC: negative(oc.vat),
          PPN: negative(idr.vat),
        },
      })
    }
  }
  const sortKey = (r: MagProductionRow) =>
    [r.values.thn, r.values.mth].map((n) => String(n).padStart(4, "0")).join("-")
  production.sort(
    (a, b) =>
      sortKey(a).localeCompare(sortKey(b)) ||
      String(a.values.policyno).localeCompare(String(b.values.policyno)) ||
      String(a.values.CERTIFICATENO).localeCompare(String(b.values.CERTIFICATENO)) ||
      a.insurer.localeCompare(b.insurer, "id")
  )

  const register = new Map(att.claims.map((c) => [c.claimNo, c]))
  const roots = rootsById(data)
  const claims: MagClaimRow[] = []
  for (const c of data.claims) {
    const root = roots.get(c.rootId)
    if (!root || root.yearStart < att.start) continue
    const reg = register.get(c.claimNo)
    const rate = fx[c.currency] ?? 1
    const incurred = claimIncurred(c, fx)
    for (const ins of root.insurers) {
      if (!wanted(ins.insurer)) continue
      const share = ins.share / 100
      claims.push({
        insurer: ins.insurer,
        cobCode: root.cobCode,
        cob: codeName(root.cobCode, root.cob.toUpperCase()),
        claimNo: c.claimNo,
        insuredName: reg?.insuredName ?? root.account,
        policyNo: reg?.policyNo ?? root.policyNo,
        share,
        sumInsured: roundCents((reg?.sumInsured ?? 0) * share * rate),
        estimatedLoss: roundCents((reg?.estimatedLoss ?? 0) * share * rate),
        claim: claimPart(incurred, ins.share),
        rejected: c.status === "Rejected",
        lossDate: reg?.lossDate ?? null,
        reportedDate: reg?.reportedDate ?? null,
        documentCompleteDate: reg?.documentCompleteDate ?? null,
        spkDate: reg?.spkDate ?? null,
        status: reg ? (att.statusLabels[reg.status] ?? reg.status) : (att.statusLabels[c.status] ?? c.status),
        remark: reg?.lastFollowup ? `${dateShort(reg.lastFollowup.date)}: ${reg.lastFollowup.note}` : null,
        note: reg?.notes || null,
      })
    }
  }
  claims.sort(
    (a, b) =>
      claimDate(a).localeCompare(claimDate(b)) ||
      a.claimNo.localeCompare(b.claimNo) ||
      a.insurer.localeCompare(b.insurer, "id")
  )
  return { start: att.start, production, claims }
}

/** Satu baris ringkasan seperti pivot Excel MAG: kelompok dengan anak, atau baris akhir. */
export interface PivotNode {
  label: string
  values: number[]
  children: PivotNode[]
}

interface PivotLevel<T> {
  label: (item: T) => string
  /** Kunci urut; kosong berarti urut label. */
  rank?: (item: T) => string
}

/** Kelompokkan baris per level (asuransi, COB, tertanggung) dengan jumlah nilainya. */
function pivotTree<T>(
  items: readonly T[],
  levels: readonly PivotLevel<T>[],
  values: (item: T) => readonly number[]
): PivotNode[] {
  const [level, ...rest] = levels
  if (!level) return []
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = level.label(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  const rank = (group: T[]) => level.rank?.(group[0]) ?? ""
  return [...groups.entries()]
    .sort(([a, ga], [b, gb]) => rank(ga).localeCompare(rank(gb)) || a.localeCompare(b, "id"))
    .map(([label, group]) => {
      const sums: number[] = []
      for (const item of group) values(item).forEach((v, i) => (sums[i] = (sums[i] ?? 0) + v))
      return { label, values: sums.map(roundCents), children: pivotTree(group, rest, values) }
    })
}

const cobRank = (code: string) => {
  const i = MAG_COB_ORDER.indexOf(code)
  return `${String(i < 0 ? MAG_COB_ORDER.length : i).padStart(2, "0")}-${code}`
}

/** Kolom nilai Sum Produksi: gross, diskon, komisi, RM fee, dan PPN (Net Premi dihitung rumus). */
const PRODUCTION_SUMS = [
  "Premium_Gross",
  "Premium_Discount",
  "Premium_Commission",
  "RM_Fee",
  "PPN",
] as const satisfies readonly MagProductionHeader[]

/** Sum Produksi: per COB lalu tertanggung, didahului asuransi bila lebih dari satu. */
export function magProductionPivot(rows: readonly MagProductionRow[], multi: boolean): PivotNode[] {
  const levels: PivotLevel<MagProductionRow>[] = [
    { label: (r) => String(r.values.cob), rank: (r) => cobRank(r.cobCode) },
    { label: (r) => String(r.values.insured) },
  ]
  if (multi) levels.unshift({ label: (r) => r.insurer })
  return pivotTree(rows, levels, (r) => PRODUCTION_SUMS.map((k) => Number(r.values[k]) || 0))
}

/** Sum Klaim: estimated claim dan klaim loss ratio per COB lalu tertanggung, tanpa Rejected. */
export function magClaimPivot(rows: readonly MagClaimRow[], multi: boolean): PivotNode[] {
  const levels: PivotLevel<MagClaimRow>[] = [
    { label: (r) => r.cob, rank: (r) => cobRank(r.cobCode) },
    { label: (r) => r.insuredName },
  ]
  if (multi) levels.unshift({ label: (r) => r.insurer })
  return pivotTree(
    rows.filter((r) => !r.rejected),
    levels,
    (r) => [r.estimatedLoss, r.claim]
  )
}

// Loss Ratio Akun per Asuransi (Calculation LOSS RATIO DBEST)

export interface AccountInsurerRow extends LrAmounts {
  insurer: string
  /** Share efektif: premi gross asuransi ini dibagi premi gross tahun itu. */
  share: number | null
}

export interface AccountYear {
  /** Tahun mulai polis, misalnya "2025". */
  year: string
  /** Label tahun polis, misalnya "2025-2026". */
  label: string
  insurers: AccountInsurerRow[]
  total: LrAmounts
}

export interface AccountLossRatio {
  account: string
  /** Terbaru lebih dulu, seperti sheet COMBINE Team LCH. */
  years: AccountYear[]
  total: LrAmounts
  /** Per asuransi untuk semua tahun. */
  insurers: AccountInsurerRow[]
}

/** Label tahun polis dari tahun mulai: 2025 → "2025-2026". */
export const policyYearLabel = (year: string) => `${year}-${Number(year) + 1}`

/** Loss ratio satu akun per tahun polis per asuransi, beserta gabungan semua tahun. */
export function accountLossRatio(
  data: LossRatioReportData,
  account: string,
  fx: Record<string, number> = FX
): AccountLossRatio {
  const policies = data.policies.filter((p) => p.account === account)
  const ids = new Set(policies.map((p) => p.id))
  const roots = rootsById({ policies, claims: [] })
  // tahun → asuransi → nilai
  const years = new Map<string, Map<string, LrAmounts>>()
  const cell = (year: string, insurer: string) => {
    const byInsurer = years.get(year) ?? new Map<string, LrAmounts>()
    years.set(year, byInsurer)
    const c = byInsurer.get(insurer) ?? emptyAmounts()
    byInsurer.set(insurer, c)
    return c
  }
  for (const p of policies) {
    for (const ins of p.insurers) add(cell(p.yearStart.slice(0, 4), ins.insurer), policyShare(p, ins, fx))
  }
  for (const c of data.claims) {
    if (!ids.has(c.rootId)) continue
    const root = roots.get(c.rootId)
    if (!root) continue
    const incurred = claimIncurred(c, fx)
    for (const ins of root.insurers) {
      cell(root.yearStart.slice(0, 4), ins.insurer).claim += (incurred * ins.share) / 100
    }
  }

  const rowsOf = (byInsurer: Map<string, LrAmounts>) => {
    const total = emptyAmounts()
    byInsurer.forEach((a) => add(total, a))
    const rows = [...byInsurer.entries()]
      .map(([insurer, a]) => ({ insurer, ...rounded(a), share: total.gross ? a.gross / total.gross : null }))
      .sort((a, b) => b.gross - a.gross || a.insurer.localeCompare(b.insurer, "id"))
    return { rows, total: rounded(total) }
  }

  const yearList: AccountYear[] = [...years.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([year, byInsurer]) => {
      const { rows, total } = rowsOf(byInsurer)
      return { year, label: policyYearLabel(year), insurers: rows, total }
    })
  const combined = new Map<string, LrAmounts>()
  for (const byInsurer of years.values()) {
    for (const [insurer, a] of byInsurer) {
      const target = combined.get(insurer) ?? emptyAmounts()
      add(target, a)
      combined.set(insurer, target)
    }
  }
  const { rows, total } = rowsOf(combined)
  return { account, years: yearList, total, insurers: rows }
}

/** Daftar akun (grouping insured) yang punya polis di data, urut nama. */
export function lossRatioAccounts(data: LossRatioReportData) {
  return [...new Set(data.policies.map((p) => p.account).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "id")
  )
}

// Workbook

const BORDER_COLOR = { argb: "FFBFBFBF" }
const BORDER = {
  top: { style: "thin" as const, color: BORDER_COLOR },
  left: { style: "thin" as const, color: BORDER_COLOR },
  bottom: { style: "thin" as const, color: BORDER_COLOR },
  right: { style: "thin" as const, color: BORDER_COLOR },
}
const HEADER_FILL = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFDDEBF7" } }
/** Kuning seperti judul blok tahun di workbook Team LCH. */
const TITLE_FILL = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFFFF00" } }
const TOTAL_FILL = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF2F2F2" } }
const IDR_FMT = "#,##0"
const PCT_FMT = "0.00%"

type Value = string | number | null

function writeTable(
  ws: Worksheet,
  startRow: number,
  headers: readonly string[],
  rows: readonly Value[][],
  formats: readonly (string | null)[],
  total?: Value[]
) {
  const header = ws.getRow(startRow)
  headers.forEach((text, i) => {
    const c = header.getCell(i + 1)
    c.value = text
    c.font = { bold: true }
    c.fill = HEADER_FILL
    c.border = BORDER
    c.alignment = { vertical: "middle", horizontal: i ? "center" : "left", wrapText: true }
  })
  const body = total ? [...rows, total] : rows
  body.forEach((values, r) => {
    const row = ws.getRow(startRow + 1 + r)
    const isTotal = Boolean(total) && r === body.length - 1
    values.forEach((value, i) => {
      const c = row.getCell(i + 1)
      c.value = value
      c.border = BORDER
      if (formats[i]) c.numFmt = formats[i]!
      if (isTotal) {
        c.font = { bold: true }
        c.fill = TOTAL_FILL
      }
    })
  })
  return startRow + 1 + body.length
}

function title(ws: Worksheet, row: number, text: string, size = 12) {
  const c = ws.getRow(row).getCell(1)
  c.value = text
  c.font = { bold: true, size }
}

/** Nama sheet Excel: maksimal 31 karakter, tanpa karakter terlarang, unik di workbook. */
function sheetName(wb: Workbook, wanted: string) {
  const base = wanted.replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Sheet"
  let name = base
  for (let i = 2; wb.getWorksheet(name); i++) {
    const suffix = ` (${i})`
    name = base.slice(0, 31 - suffix.length) + suffix
  }
  return name
}

// Sheet COMPAR dibuat persis COB.pdf MAG (Agus, 2 Desember 2026), lalu disamakan dengan Excel
// produksi MAG (Agus, 18 Desember 2026): tabel mulai kolom B, judul nama asuransi dan "AS OF
// NOVEMBER 2026" di tengah B–G, tabel per COB berbingkai hitam tanpa warna isi, angka format
// Accounting, baris total tanpa label dengan huruf tebal hijau atau merah, catatan akun di kolom H.

const BLACK_THIN = { style: "thin" as const, color: { argb: "FF000000" } }
const MAG_BORDER = { top: BLACK_THIN, left: BLACK_THIN, bottom: BLACK_THIN, right: BLACK_THIN }
/** Accounting tanpa simbol seperti Excel MAG: nol tampil "-", minus di kiri sel. */
const MAG_AMOUNT_FMT = '_-* #,##0.00_-;\\-* #,##0.00_-;_-* "-"??_-;_-@_-'
/** Accounting tanpa desimal, seperti sheet Data Produksi dan Sum Produksi MAG. */
const MAG_ROUND_FMT = '_-* #,##0_-;\\-* #,##0_-;_-* "-"??_-;_-@_-'
/** Calibri ditulis lengkap supaya teks tebal tidak jatuh ke font bawaan aplikasi lain. */
const MAG_FONT = { name: "Calibri", family: 2, size: 11, bold: true }
const MAG_PLAIN = { name: "Calibri", family: 2, size: 11 }
/** Hijau dan merah standar Excel, warna baris total di COB.pdf. */
const MAG_GREEN = { argb: "FF00B050" }
const MAG_RED = { argb: "FFFF0000" }
const MAG_HEADERS = [
  "TAHUN",
  "SUM OF GROSS PREMIUM",
  "SUM OF NET PREMIUM",
  "SUM OF CLAIM",
  "RATIO BASE ON GROSS PREMIUM",
  "RATIO BASE ON NET PREMIUM",
]
/** Lebar kolom A–H sheet COMPAR Excel MAG: A kosong, B–G tabel, H catatan akun. */
const MAG_WIDTHS = [9.18, 17.91, 20.54, 19.73, 18.27, 19, 16.82, 18.63]
/** Kolom TAHUN tabel COMPAR (B). */
const MAG_FIRST_COL = 2

const monthOf = (date: string) => MONTH_NAMES_ID[Number(date.slice(5, 7)) - 1]
/** Huruf kolom 1–26. */
const colLetter = (n: number) => String.fromCharCode(64 + n)

/** Baris kedua judul: "AS OF OKTOBER 2026". */
export function magAsOf(end: string) {
  return `AS OF ${monthOf(end).toUpperCase()} ${end.slice(0, 4)}`
}

/** Akhiran nama sheet lampiran seperti Excel MAG: "Nov 26". */
export function magSheetMonth(end: string) {
  return `${MONTH_NAMES_SHORT[Number(end.slice(5, 7)) - 1]} ${end.slice(2, 4)}`
}

/** Kolom TAHUN: tahun terakhir periode yang belum penuh ditulis "as at 31 Oktober". */
export function magYearLabel(year: string, end: string): string | number {
  if (year !== end.slice(0, 4) || end.endsWith("-12-31")) return Number(year)
  return `as at ${Number(end.slice(8, 10))} ${monthOf(end)}`
}

/** Baris total merah bila klaim melebihi net premium (ratio base on net premium di atas 100%). */
export const magTotalLoss = (claim: number, net: number) => claim > net

type Formula = { formula: string; result: number | string }

/** Rasio sebagai rumus seperti Excel MAG; dasar 0 ditulis "-" (COB.pdf menampilkan #DIV/0!). */
const ratioFormula = (claimRef: string, baseRef: string, claim: number, base: number): Formula => ({
  formula: `IF(${baseRef}=0,"-",${claimRef}/${baseRef})`,
  result: base ? claim / base : "-",
})

/** Satu tabel COB mulai `startRow` (label COB) di kolom B; kembali baris kosong sesudah total. */
function writeMagTable(ws: Worksheet, startRow: number, table: LrCobTable, end: string, notes: boolean) {
  const c0 = MAG_FIRST_COL
  const [grossCol, netCol, claimCol] = [c0 + 1, c0 + 2, c0 + 3].map(colLetter)
  const label = ws.getCell(startRow, c0)
  label.value = table.cob.toUpperCase()
  label.font = MAG_FONT

  const header = ws.getRow(startRow + 1)
  header.height = 30.75
  MAG_HEADERS.forEach((text, i) => {
    const c = header.getCell(c0 + i)
    c.value = text
    c.font = MAG_FONT
    c.border = MAG_BORDER
    c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }
  })

  const first = startRow + 2
  const sum = { gross: 0, net: 0, claim: 0 }
  const write = (r: number, values: (string | number | Formula | null)[], total = false) => {
    const row = ws.getRow(r)
    values.forEach((value, i) => {
      const c = row.getCell(c0 + i)
      c.value = value
      c.border = MAG_BORDER
      if (i === 0) c.alignment = { horizontal: "right" }
      else if (i <= 3) c.numFmt = MAG_AMOUNT_FMT
      else {
        c.numFmt = "0.00%"
        c.alignment = { horizontal: "right" }
      }
      if (total) c.font = { ...MAG_FONT, color: magTotalLoss(sum.claim, sum.net) ? MAG_RED : MAG_GREEN }
    })
  }
  table.years.forEach((y, i) => {
    const r = first + i
    const net = netPremium(y)
    sum.gross += y.gross
    sum.net += net
    sum.claim += y.claim
    write(r, [
      magYearLabel(y.year, end),
      y.gross,
      net,
      y.claim,
      ratioFormula(`${claimCol}${r}`, `${grossCol}${r}`, y.claim, y.gross),
      ratioFormula(`${claimCol}${r}`, `${netCol}${r}`, y.claim, net),
    ])
    if (notes && y.topClaimAccount) ws.getCell(r, c0 + 6).value = y.topClaimAccount
  })

  const t = first + table.years.length
  const last = t - 1
  sum.gross = roundCents(sum.gross)
  sum.net = roundCents(sum.net)
  sum.claim = roundCents(sum.claim)
  const total = (col: string, result: number): Formula => ({ formula: `SUM(${col}${first}:${col}${last})`, result })
  write(
    t,
    [
      null,
      total(grossCol, sum.gross),
      total(netCol, sum.net),
      total(claimCol, sum.claim),
      ratioFormula(`${claimCol}${t}`, `${grossCol}${t}`, sum.claim, sum.gross),
      ratioFormula(`${claimCol}${t}`, `${netCol}${t}`, sum.claim, sum.net),
    ],
    true
  )
  return t + 1
}

/** Sheet COMPAR PREMI VS CLAIM satu asuransi: tabel per COB lalu ALL BISNIS. */
function fillComparSheet(wb: Workbook, name: string, r: InsurerCobLossRatio, end: string) {
  const ws = wb.addWorksheet(sheetName(wb, name), {
    // Cetak selebar satu halaman A4.
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  ws.columns = MAG_WIDTHS.map((width) => ({ width }))
  const heading = (row: number, text: string, size: number, height: number) => {
    ws.mergeCells(row, MAG_FIRST_COL, row, MAG_FIRST_COL + 5)
    const c = ws.getCell(row, MAG_FIRST_COL)
    c.value = text
    c.font = { ...MAG_FONT, size }
    c.alignment = { horizontal: "center" }
    ws.getRow(row).height = height
  }
  heading(1, r.insurer.toUpperCase(), 16, 21)
  heading(2, magAsOf(end), 14, 18.5)
  let row = 3
  for (const table of r.cobs) row = writeMagTable(ws, row, table, end, true) + 1
  // ALL BISNIS tanpa catatan akun, seperti COB.pdf.
  writeMagTable(ws, row, r.all, end, false)
}

// Sheet lampiran seperti Excel produksi MAG (Agus, 18 Desember 2026).

const solid = (argb: string): Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } })
/** Kuning baris COB di Sum Produksi dan Sum Klaim MAG. */
const MAG_YELLOW = solid("FFFFFF00")
/** Biru muda (Accent 1, lighter 80%) header dan Grand Total pivot MAG. */
const MAG_BLUE = solid("FFDDEBF7")
/** Judul kolom sheet Klaim: baris English oranye, baris Indonesia abu-abu, seperti register LCH. */
const MAG_ORANGE = solid("FFF4B083")
const MAG_GREY = solid("FFD0CECE")
const MAG_DATE_FMT = "m/d/yyyy"

/** Judul tengah satu baris di atas tabel, Calibri 16 tebal seperti sheet MAG. */
function magTitle(ws: Worksheet, text: string, lastCol: number) {
  ws.mergeCells(1, 1, 1, lastCol)
  const c = ws.getCell(1, 1)
  c.value = text
  c.font = { ...MAG_FONT, size: 16 }
  c.alignment = { horizontal: "center", vertical: "middle" }
  ws.getRow(1).height = 21
}

/** Lebar kolom Data Produksi dari Excel MAG; kolom PPN dan asuransi tambahan. */
const PRODUCTION_WIDTHS: Record<string, number> = {
  thn: 6.36,
  mth: 4.18,
  insured: 42.54,
  aname: 37.73,
  source: 42.82,
  cob: 37.18,
  toc: 21.18,
  tipe: 30.54,
  INS_TYPE: 9,
  tgl_paid: 21.27,
  policyno: 16,
  CERTIFICATENO: 16,
  pdate: 14,
  sdate: 11,
  edate: 12.27,
  adate: 10.45,
  currency: 10.45,
  rate: 12.91,
  Premium_Gross_OC: 21.82,
  Premium_Gross: 19,
  Premium_Discount_OC: 16.09,
  Premium_Discount: 21.63,
  Premium_Commission_OC: 24.54,
  Premium_Commission: 24.54,
  RM_Fee_OC: 21.09,
  RM_Fee: 15.27,
  PPN_OC: 15.27,
  PPN: 15.27,
  asuransi: 30,
}

const PRODUCTION_MONEY = new Set<string>(PRODUCTION_AMOUNT_HEADERS)

/** Data Produksi: header satu baris, filter, baris pertama dibekukan, zoom 85% seperti MAG. */
function fillProductionSheet(wb: Workbook, name: string, rows: readonly MagProductionRow[], multi: boolean) {
  const headers: string[] = [...MAG_PRODUCTION_HEADERS, ...(multi ? ["asuransi"] : [])]
  const ws = wb.addWorksheet(sheetName(wb, name), {
    views: [{ state: "frozen", ySplit: 1, zoomScale: 85 }],
  })
  ws.columns = headers.map((h) => ({ width: PRODUCTION_WIDTHS[h] ?? 14 }))
  const header = ws.getRow(1)
  headers.forEach((h, i) => {
    const c = header.getCell(i + 1)
    c.value = h
    c.font = MAG_PLAIN
    c.alignment = { vertical: "middle" }
  })
  rows.forEach((r, index) => {
    const row = ws.getRow(index + 2)
    headers.forEach((h, i) => {
      const c = row.getCell(i + 1)
      c.value = h === "asuransi" ? r.insurer : r.values[h as MagProductionHeader]
      if (PRODUCTION_MONEY.has(h)) c.numFmt = MAG_ROUND_FMT
    })
  })
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rows.length + 1), column: headers.length } }
}

/**
 * Tabel ringkasan seperti pivot MAG mulai `headerRow`: baris COB kuning tebal, baris tertanggung
 * menjorok, Grand Total biru muda. Bila lebih dari satu asuransi, baris asuransi di atas COB.
 * `netFormula` menambah kolom terakhir = jumlah kolom nilai di baris itu (Net Premi MAG).
 */
function writePivot(
  ws: Worksheet,
  headerRow: number,
  headers: readonly string[],
  nodes: readonly PivotNode[],
  options: { fmt: string; multi: boolean; netFormula: boolean }
) {
  const width = headers.length
  const lastValue = colLetter(options.netFormula ? width - 1 : width)
  const header = ws.getRow(headerRow)
  headers.forEach((text, i) => {
    const c = header.getCell(i + 1)
    c.value = text
    c.font = MAG_FONT
    c.fill = MAG_BLUE
    c.border = { bottom: BLACK_THIN }
  })
  let r = headerRow + 1
  const writeRow = (
    label: string,
    values: readonly number[],
    style: { depth: number; fill?: Fill; bold: boolean; border?: Partial<Borders> }
  ) => {
    const row = ws.getRow(r)
    const cells: (string | number | Formula)[] = [label, ...values]
    if (options.netFormula) {
      const net = roundCents(values.reduce((a, b) => a + b, 0))
      cells.push({ formula: `SUM(B${r}:${lastValue}${r})`, result: net })
    }
    cells.forEach((value, i) => {
      const c = row.getCell(i + 1)
      c.value = value
      c.font = style.bold ? MAG_FONT : MAG_PLAIN
      if (i === 0) c.alignment = { horizontal: "left", indent: style.depth }
      else c.numFmt = options.fmt
      if (style.fill) c.fill = style.fill
      if (style.border) c.border = style.border
    })
    r++
  }
  const cobDepth = options.multi ? 1 : 0
  const walk = (list: readonly PivotNode[], depth: number) => {
    for (const node of list) {
      const group = node.children.length > 0
      writeRow(node.label, node.values, {
        depth,
        bold: group,
        fill: depth === cobDepth && group ? MAG_YELLOW : group ? MAG_BLUE : undefined,
      })
      walk(node.children, depth + 1)
    }
  }
  walk(nodes, 0)
  const grand = new Array(width - 1 - (options.netFormula ? 1 : 0)).fill(0)
  for (const node of nodes) node.values.forEach((v, i) => (grand[i] += v))
  writeRow("Grand Total", grand.map(roundCents), { depth: 0, bold: true, fill: MAG_BLUE, border: { top: BLACK_THIN } })
}

/** Filter di atas tabel ringkasan, seperti filter pivot MAG ("source", "Insurer"). */
function writeFilters(ws: Worksheet, startRow: number, filters: readonly [string, string][]) {
  filters.forEach(([name, value], i) => {
    ws.getCell(startRow + i, 1).value = name
    ws.getCell(startRow + i, 1).font = MAG_PLAIN
    ws.getCell(startRow + i, 2).value = value
    ws.getCell(startRow + i, 2).font = MAG_PLAIN
  })
}

/** Sum Produksi: judul, filter asuransi, lalu ringkasan Data Produksi per COB dan tertanggung. */
function fillProductionSummary(
  wb: Workbook,
  name: string,
  rows: readonly MagProductionRow[],
  label: string,
  asOf: string,
  multi: boolean,
  insurer: string
) {
  const ws = wb.addWorksheet(sheetName(wb, name), {
    views: [{ showGridLines: false, zoomScale: 85 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  ws.columns = [56.73, 22, 23.63, 26.36, 18, 16, 18.73].map((width) => ({ width }))
  magTitle(ws, `PRODUKSI ${label} ${asOf}`, 7)
  writeFilters(ws, 3, [["asuransi", insurer]])
  writePivot(
    ws,
    5,
    [
      "Row Labels",
      "Sum of Premium_Gross",
      "Sum of Premium_Discount",
      "Sum of Premium_Commission",
      "Sum of RM_Fee",
      "Sum of PPN",
      "Net Premi",
    ],
    magProductionPivot(rows, multi),
    { fmt: MAG_ROUND_FMT, multi, netFormula: true }
  )
}

/** Kolom sheet Klaim: judul English dan Indonesia seperti register LCH di Excel MAG. */
const CLAIM_COLUMNS: Array<{
  en: string
  id: string
  width: number
  fmt?: string
  align?: "center" | "left"
  value: (c: MagClaimRow, no: number) => string | number | Date | null
}> = [
  { en: "No.", id: "No.", width: 4.45, align: "center", value: (_c, no) => no },
  { en: "Register No", id: "No. Registrasi", width: 25.09, align: "center", value: (c) => c.claimNo },
  { en: "Insured Name", id: "Nama Tertanggung", width: 29.27, value: (c) => c.insuredName },
  {
    en: "Insurer",
    id: "Nama Penanggung/ Perusahaan Asuransi",
    width: 18.82,
    align: "center",
    value: (c) => c.insurer,
  },
  { en: "Policy No", id: "Nomor Polis", width: 32.73, align: "left", value: (c) => c.policyNo },
  { en: "COB", id: "Lini Usaha", width: 20, align: "center", value: (c) => c.cob },
  // Tambahan sistem: share asuransi dan nilai klaim loss ratio yang dijumlah COMPAR.
  { en: "Share", id: "Share Asuransi", width: 10, fmt: "0.00%", align: "center", value: (c) => c.share },
  { en: "Sum Insured", id: "Total Pertanggungan", width: 17.45, fmt: "#,##0.00", value: (c) => c.sumInsured },
  {
    en: "Estimated Claim",
    id: "Perkiraan Nilai Kerugian",
    width: 17.54,
    fmt: MAG_AMOUNT_FMT,
    value: (c) => c.estimatedLoss,
  },
  {
    en: "Claim Loss Ratio",
    id: "Nilai Klaim Loss Ratio",
    width: 17.54,
    fmt: MAG_AMOUNT_FMT,
    value: (c) => c.claim,
  },
  { en: "DOL", id: "Tanggal Kejadian", width: 10.82, fmt: MAG_DATE_FMT, align: "center", value: (c) => excelDate(c.lossDate) },
  {
    en: "Date Reported",
    id: "Tanggal Lapor Klaim",
    width: 15.82,
    fmt: MAG_DATE_FMT,
    align: "center",
    value: (c) => excelDate(c.reportedDate),
  },
  {
    en: "Date Complete",
    id: "Tanggal Dokumen Lengkap",
    width: 16.09,
    fmt: MAG_DATE_FMT,
    align: "center",
    value: (c) => excelDate(c.documentCompleteDate),
  },
  {
    en: "Date SPK / SPGR",
    id: "Tanggal Terbit SPK/SPGR",
    width: 19,
    fmt: MAG_DATE_FMT,
    align: "center",
    value: (c) => excelDate(c.spkDate),
  },
  { en: "Status", id: "Status Klaim", width: 13.54, align: "center", value: (c) => c.status },
  { en: "Remark", id: "Ket", width: 30, value: (c) => c.remark },
  { en: "Note", id: "Catatan", width: 60, value: (c) => c.note },
]

const excelDate = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00.000Z`) : null)

/** Klaim: judul LIST CLAIM, keterangan dasar data, judul kolom dua baris, lalu daftar klaim. */
function fillClaimSheet(
  wb: Workbook,
  name: string,
  rows: readonly MagClaimRow[],
  year: string,
  basis: string
) {
  const ws = wb.addWorksheet(sheetName(wb, name))
  ws.columns = CLAIM_COLUMNS.map((c) => ({ width: c.width }))
  ws.getCell("A1").value = `LIST CLAIM ${year}`
  ws.getCell("A1").font = MAG_FONT
  ws.getCell("A2").value = basis
  ws.getCell("A2").font = MAG_PLAIN
  const allSides = { top: BLACK_THIN, left: BLACK_THIN, bottom: BLACK_THIN, right: BLACK_THIN }
  const headerRows: [number, "en" | "id", Fill][] = [
    [6, "en", MAG_ORANGE],
    [7, "id", MAG_GREY],
  ]
  for (const [rowNo, key, fill] of headerRows) {
    const row = ws.getRow(rowNo)
    if (key === "id") row.height = 40.5
    CLAIM_COLUMNS.forEach((col, i) => {
      const c = row.getCell(i + 1)
      c.value = col[key]
      c.font = MAG_FONT
      c.fill = fill
      c.border = allSides
      c.alignment = { horizontal: col.en === "Note" ? "left" : "center", vertical: "middle", wrapText: true }
    })
  }
  rows.forEach((r, index) => {
    const row = ws.getRow(8 + index)
    CLAIM_COLUMNS.forEach((col, i) => {
      const c = row.getCell(i + 1)
      c.value = col.value(r, index + 1)
      c.font = MAG_PLAIN
      c.border = allSides
      c.alignment = { horizontal: col.align, vertical: "middle", wrapText: col.width >= 30 }
      if (col.fmt) c.numFmt = col.fmt
    })
  })
}

/** Sum Klaim: judul, filter, lalu estimated claim dan klaim loss ratio per COB dan tertanggung. */
function fillClaimSummary(
  wb: Workbook,
  name: string,
  rows: readonly MagClaimRow[],
  label: string,
  asOf: string,
  multi: boolean,
  filters: readonly [string, string][]
) {
  const ws = wb.addWorksheet(sheetName(wb, name), {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  ws.columns = [60.91, 22, 22].map((width) => ({ width }))
  magTitle(ws, `CLAIM ${label} ${asOf}`, 3)
  writeFilters(ws, 3, filters)
  writePivot(
    ws,
    4 + filters.length,
    ["Row Labels", "Sum of Estimated Claim", "Sum of Claim Loss Ratio"],
    magClaimPivot(rows, multi),
    { fmt: MAG_AMOUNT_FMT, multi, netFormula: false }
  )
}

/** Sheet Keterangan: cara hitung report, supaya sheet lain bersih seperti Excel MAG. */
function fillCobNotes(
  wb: Workbook,
  period: { start: string; end: string },
  printedOn: string,
  attachment: MagAttachment | null
) {
  const ws = wb.addWorksheet(sheetName(wb, "Keterangan"))
  ws.getColumn(1).width = 120
  const asAt = magYearLabel(period.end.slice(0, 4), period.end)
  const lampiran = attachment
    ? [
        `Lampiran (Data Produksi, Sum Produksi, Klaim, Sum Klaim): polis yang tahun polisnya mulai ${dateShort(attachment.start)} s/d ${dateShort(period.end)} beserta endorsement, pembatalan, deklarasi, dan klaimnya, yaitu baris "${asAt}" di sheet COMPAR. Format seperti Excel produksi MAG "Produksi Lestari Cipta Hokindo all COB".`,
        "Data Produksi: satu baris per polis per asuransi, bagian asuransi sesuai share, nilai OC dan IDR. Kolom seperti data produksi MAG; Premium_Commission (brokerage) dan RM_Fee (EF) sebelum PPN, nilai keluar ditulis negatif. Kolom PPN tambahan: PPN 2,2% atas brokerage dan EF, supaya Net Premi sama dengan net premium COMPAR (data MAG tidak memotong PPN). INS_TYPE: DIRECT INSURANCE untuk satu asuransi, COINSURANCE LEADER/MEMBER untuk co-insurance.",
        `Sum Produksi: jumlah Data Produksi per COB lalu tertanggung; Net Premi = gross + diskon + komisi + RM_Fee + PPN. Grand Total sama dengan baris "${asAt}" di COMPAR.`,
        "Klaim: kolom seperti list klaim MAG, ditambah Share dan Claim Loss Ratio; nilai bagian asuransi sesuai share dalam IDR. Claim Loss Ratio = nilai disetujui/dibayar + adjuster fee − salvage (Rejected 0), nilai yang dijumlah COMPAR; Estimated Claim = perkiraan nilai kerugian di register. Remark = tindak lanjut terakhir.",
        `Sum Klaim: jumlah per COB lalu tertanggung tanpa klaim Rejected. Grand Total Claim Loss Ratio sama dengan klaim baris "${asAt}" di COMPAR.`,
      ]
    : []
  const lines = [
    "LOSS RATIO PER ASURANSI",
    `Periode: tahun polis mulai ${dateShort(period.start)} s/d ${dateShort(period.end)}. Tahun = tahun mulai polis (polis Baru/Renewal beserta endorsement, pembatalan, dan deklarasinya); tahun terakhir yang belum penuh ditulis "${asAt}".`,
    "Bagian asuransi sesuai share, dalam IDR. Net premium = gross − brokerage − diskon − additional fee (EF) − PPN 2,2% atas brokerage dan EF; brokerage dan EF sebelum PPN (brokerage incl. VAT: persen ÷ 1,022; EF incl. VAT: × 97,8%; EF MAG incl. VAT: fee − PPN komisi, sesuai produksi MAG), sama dengan Net ke asuransi di placing. Nilai dibulatkan ke sen per polis per asuransi.",
    'Klaim = nilai disetujui/dibayar + adjuster fee − salvage, tanpa klaim Rejected. Ratio = klaim ÷ gross premium dan klaim ÷ net premium; "-" bila dasarnya 0.',
    "Teks di kanan tabel COB (kolom H): akun (grouping insured) dengan klaim terbesar di tahun itu.",
    "Baris total hijau bila klaim tidak melebihi net premium, merah bila melebihi (ratio base on net premium di atas 100%).",
    ...lampiran,
    `Dibuat ${dateShort(printedOn)}.`,
  ]
  lines.forEach((text, i) => {
    const c = ws.getCell(i + 1, 1)
    c.value = text
    c.alignment = { vertical: "top", wrapText: true }
    if (i === 0) c.font = { ...MAG_FONT, size: 14 }
    // Tinggi baris ikut jumlah baris teks; Excel tidak selalu menyesuaikan sendiri.
    else ws.getRow(i + 1).height = 15 * Math.ceil(text.length / 110)
  })
}

/**
 * Workbook Loss Ratio per Asuransi seperti Excel produksi MAG (Agus, 18 Desember 2026): Data
 * Produksi, Sum Produksi, Klaim, dan Sum Klaim tahun terakhir periode (bila `attachment` ada), lalu
 * COMPAR PREMI VS CLAIM. Satu asuransi: nama sheet seperti MAG ("Data Produksi Nov 26", "COMPAR
 * PREMI VS CLAIM (Nov)"). Semua asuransi: lampiran digabung dengan kolom/tingkat asuransi dan satu
 * sheet COMPAR per asuransi bernama asuransinya. Sheet Keterangan di akhir.
 */
export function fillInsurerCobLossRatio(
  wb: Workbook,
  results: readonly InsurerCobLossRatio[],
  period: { start: string; end: string },
  printedOn: string,
  attachment: MagAttachment | null = null
) {
  const multi = results.length > 1
  const month = magSheetMonth(period.end)
  const asOf = magAsOf(period.end)
  const label = multi ? "SEMUA ASURANSI" : (results[0]?.insurer.toUpperCase() ?? "")
  const insurer = multi ? "(All)" : (results[0]?.insurer ?? "")
  if (attachment) {
    const insurers = new Set(results.map((r) => r.insurer))
    const production = attachment.production.filter((r) => insurers.has(r.insurer))
    const claims = attachment.claims.filter((r) => insurers.has(r.insurer))
    const year = period.end.slice(0, 4)
    fillProductionSheet(wb, `Data Produksi ${month}`, production, multi)
    fillProductionSummary(wb, `Sum Produksi ${month}`, production, label, asOf, multi, insurer)
    fillClaimSheet(
      wb,
      `Klaim ${month}`,
      claims,
      year,
      `Klaim polis tahun ${year} (tahun polis mulai ${dateShort(attachment.start)} s/d ${dateShort(period.end)}), ${multi ? "semua asuransi" : `asuransi ${insurer}`}; nilai bagian asuransi sesuai share dalam IDR.`
    )
    fillClaimSummary(wb, `Sum Klaim ${month}`, claims, label, asOf, multi, [
      ["Insurer", insurer],
      ["Status", "Tanpa Rejected"],
    ])
  }
  for (const r of results) {
    const name = multi ? r.insurer : `COMPAR PREMI VS CLAIM (${MONTH_NAMES_SHORT[Number(period.end.slice(5, 7)) - 1]})`
    fillComparSheet(wb, name, r, period.end)
  }
  fillCobNotes(wb, period, printedOn, attachment)
}

const ACCOUNT_HEADERS = [
  "Asuransi",
  "Share",
  "Premi Gross",
  "BF",
  "Diskon",
  "EF",
  "PPN",
  "Total Outgo",
  "Net Premium",
  "Klaim",
  "Loss Ratio",
]
const ACCOUNT_FORMATS = [null, PCT_FMT, IDR_FMT, IDR_FMT, IDR_FMT, IDR_FMT, IDR_FMT, IDR_FMT, IDR_FMT, IDR_FMT, PCT_FMT]

function accountRow(label: string, share: number | null, a: LrAmounts): Value[] {
  return [label, share, a.gross, a.brokerage, a.discount, a.fee, a.vat, outgo(a), netPremium(a), a.claim, ratio(a.claim, netPremium(a))]
}

/**
 * Workbook Loss Ratio Akun per Asuransi, seperti workbook DBEST Team LCH: sheet Per Tahun (blok
 * per tahun polis), Gabungan (semua tahun), dan satu sheet per asuransi.
 */
export function fillAccountLossRatio(
  wb: Workbook,
  result: AccountLossRatio,
  period: { start: string; end: string },
  printedOn: string
) {
  const intro = (ws: Worksheet, heading: string) => {
    title(ws, 1, heading, 14)
    ws.getRow(2).getCell(1).value = `Akun: ${result.account}. Tahun polis mulai ${dateShort(period.start)} s/d ${dateShort(period.end)}; nilai dalam IDR, bagian asuransi sesuai share.`
    ws.getRow(3).getCell(1).value =
      "BF = brokerage dan EF = additional fee, keduanya sebelum PPN (BF incl. VAT: persen ÷ 1,022; EF incl. VAT: × 97,8%); PPN = 2,2% × BF sebelum PPN + 2,2% × nominal EF. EF MAG incl. VAT sesuai produksi MAG: EF = nominal − PPN BF, tanpa PPN EF (outgo 42,5% = BF 15% + EF 27,17% + PPN 0,33%). Total Outgo = BF + diskon + EF + PPN, Net Premium = premi gross − total outgo (sama dengan Net ke asuransi di placing). Klaim = nilai disetujui/dibayar + adjuster fee − salvage (tanpa Rejected); Loss Ratio = klaim / net premium."
    ws.getRow(4).getCell(1).value = `Dibuat ${dateShort(printedOn)}.`
  }
  const widths = [{ width: 40 }, { width: 10 }, ...Array.from({ length: 9 }, () => ({ width: 19 }))]

  const perYear = wb.addWorksheet("Per Tahun")
  perYear.columns = widths
  intro(perYear, `LOSS RATIO ${result.account.toUpperCase()}`)
  let row = 6
  for (const y of result.years) {
    const t = perYear.getRow(row).getCell(1)
    t.value = `TOTAL ${y.label}`
    t.font = { bold: true }
    t.fill = TITLE_FILL
    row = writeTable(
      perYear,
      row + 1,
      ACCOUNT_HEADERS,
      y.insurers.map((r) => accountRow(r.insurer, r.share, r)),
      ACCOUNT_FORMATS,
      accountRow("Total", y.total.gross ? 1 : null, y.total)
    ) + 1
  }

  const combined = wb.addWorksheet("Gabungan")
  combined.columns = widths
  intro(combined, `LOSS RATIO ${result.account.toUpperCase()} - SEMUA TAHUN`)
  writeTable(
    combined,
    6,
    ["Tahun Polis", "", ...ACCOUNT_HEADERS.slice(2)],
    result.years.map((y) => accountRow(y.label, null, y.total)),
    ACCOUNT_FORMATS,
    accountRow("Total", null, result.total)
  )
  const insurerStart = 8 + result.years.length + 1
  title(combined, insurerStart, "Per asuransi, semua tahun")
  writeTable(
    combined,
    insurerStart + 1,
    ACCOUNT_HEADERS,
    result.insurers.map((r) => accountRow(r.insurer, r.share, r)),
    ACCOUNT_FORMATS,
    accountRow("Total", result.total.gross ? 1 : null, result.total)
  )

  for (const ins of result.insurers) {
    const ws = wb.addWorksheet(sheetName(wb, ins.insurer))
    ws.columns = widths
    intro(ws, `${ins.insurer.toUpperCase()} - ${result.account.toUpperCase()}`)
    const rows = result.years.flatMap((y) => {
      const r = y.insurers.find((x) => x.insurer === ins.insurer)
      return r ? [accountRow(y.label, r.share, r)] : []
    })
    writeTable(
      ws,
      6,
      ["Tahun Polis", "Share", ...ACCOUNT_HEADERS.slice(2)],
      rows,
      ACCOUNT_FORMATS,
      accountRow("Total", ins.share, ins)
    )
  }
}
