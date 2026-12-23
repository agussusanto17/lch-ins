import {
  PAR_EQVET_FORMULA_NAMES,
  PAR_EQVET_FULL_NAMES,
} from "./data/reference"
import { BI_SCALE_OJK } from "./data/ojk-tariff"
import type { PlacingSlip, RateLine, SecurityPanelRow, SlipPart } from "./data/types"

/** Bagian slip PAR + EQVET; bagian periode polis Marine Hull dihitung di policy-parts.ts. */
export type ParEqvetPart = Extract<SlipPart, "PAR" | "EQVET">
import { num } from "./format"
import { hullSlipRows, usesHullSchedule } from "./marine-hull"
import { healthSlipRows, usesHealthPremium } from "./health-premium"
import { multiYearPremium, policyYears, yearlySumInsured } from "./multi-year"
import { usesOpenCover } from "./open-cover"
import { locationGroups, locationOwner, withLocations } from "./slip-locations"
import {
  isFlatLine,
  isLimitOnlyItem,
  itemOwner,
  withItemRates,
} from "./slip-items"

/** Kurs tetap report, untuk nilai yang tidak punya kurs sendiri (lihat `policyRate`). */
export const FX: Record<string, number> = {
  IDR: 1,
  USD: 16_200,
  SGD: 12_050,
  EUR: 17_600,
}

export function toIdr(amount: number, currency: string) {
  return amount * (FX[currency] ?? 1)
}

/** Mata uang satu polis dan kursnya sendiri dari upload, bila ada. */
export interface PolicyCurrency {
  currency: string
  exchangeRate?: number | null
}

/**
 * Kurs ke Rupiah satu polis: kurs dari kolom rate upload (tim finance LCH, 23 Desember 2026), selain
 * itu kurs tetap report. Kurs rekap finance berbeda per polis di bulan yang sama, jadi disimpan per
 * polis, bukan per bulan.
 */
export function policyRate(p: PolicyCurrency, fx: Record<string, number> = FX) {
  if (p.currency === "IDR") return 1
  return p.exchangeRate || (fx[p.currency] ?? 1)
}

/** Nilai polis dalam Rupiah, lihat `policyRate`. */
export function policyIdr(amount: number, p: PolicyCurrency) {
  return amount * policyRate(p)
}

/** Kalimat kurs di keterangan report. */
export const RATE_NOTE = "kurs dari upload polis bila ada, selain itu kurs tetap report"

/**
 * Round to cents so floating-point errors do not compound into totals and documents.
 * Stored as numeric(18,2) in the backend.
 */
export function roundCents(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/**
 * Divide an amount across multiple percentage shares. Each share is rounded to cents,
 * with any rounding difference allocated to the final share (PRD section 6).
 */
export function splitByShares(total: number, shares: number[]) {
  const parts = shares.map((s) => roundCents((total * s) / 100))
  if (parts.length) {
    const diff = roundCents(total - parts.reduce((a, b) => a + b, 0))
    parts[parts.length - 1] = roundCents(parts[parts.length - 1] + diff)
  }
  return parts
}

/** Total percentage computed in basis points so 33.33 + 33.33 + 33.34 equals exactly 100. */
export function sumPercent(values: number[]) {
  return values.reduce((a, v) => a + Math.round((v || 0) * 10_000), 0) / 10_000
}

export function sumItems(items: { amount: number }[]) {
  return roundCents(items.reduce((acc, i) => acc + (i.amount || 0), 0))
}

export function sumPremium(lines: { premium: number }[]) {
  return roundCents(lines.reduce((acc, l) => acc + (l.premium || 0), 0))
}

/** Total sum insured — Property uses Sections 1 & 2; other COBs use interest items. */
export function totalSumInsured(slip: PlacingSlip) {
  if (slip.cob === "Property") {
    return sumItems(slip.sumInsuredSection1) + sumItems(slip.sumInsuredSection2)
  }
  // Objek "limit saja" (misalnya limit any one carrying) tidak ikut TSI.
  return sumItems(slip.interestItems.filter((i) => !isLimitOnlyItem(slip.cob, i)))
}

/** Total gross premium before discounts and statutory charges. */
export function totalPremium(slip: PlacingSlip) {
  return (
    sumPremium(slip.rateLines) +
    sumPremium(slip.tplLines) +
    sumPremium(slip.paLines)
  )
}

export function discountAmount(slip: PlacingSlip) {
  return roundCents((totalPremium(slip) * (slip.discountPct || 0)) / 100)
}

export function totalPayable(slip: PlacingSlip) {
  if (isParEqvetSlip(slip)) {
    return calculateParEqvet(slip).grandTotal
  }
  return roundCents(
    totalPremium(slip) -
      discountAmount(slip) +
      (slip.adminCost || 0) +
      (slip.stampDuty || 0)
  )
}

/**
 * Batas additional discount Quotation. Awalnya 15% (MoM review Phase 1, poin 7); sejak 22 November
 * 2026 tidak dibatasi (Agus), hanya tidak boleh lebih dari 100% supaya premi tidak negatif.
 */
export const MAX_ADDITIONAL_DISCOUNT_PCT = 100

/**
 * Batas additional discount slip ini. Sejak dihitung dari gross premium (25 November 2026), discount
 * + additional discount maksimal 100% supaya premi tidak negatif; discount 10% menyisakan 90%.
 */
export function maxAdditionalDiscountPct(slip: Pick<PlacingSlip, "discountPct">) {
  return Math.max(0, MAX_ADDITIONAL_DISCOUNT_PCT - (slip.discountPct || 0))
}

/**
 * Additional discount Quotation (MoM review Phase 1, poin 7): persen dari gross premium, yaitu premi
 * sebelum discount utama (Agus, 25 November 2026; sebelumnya dari premi setelah discount). Hanya
 * untuk cetakan Quotation Slip Internal LCH; Closing Instruction, polis, dan report tetap memakai
 * discount utama.
 */
export function additionalDiscountFor(grossPremium: number, pct: number | undefined) {
  return roundCents((grossPremium * (pct || 0)) / 100)
}

/**
 * Polis dibayar penuh oleh LCH (Harry lewat Agus, 26 November 2026): discount + additional discount
 * menutup seluruh gross premium. Admin cost dan stamp duty ikut ditanggung LCH, jadi klien tidak
 * membayar apa pun.
 */
export function paidByLch(gross: number, discount: number, additional: number) {
  return additional > 0 && gross > 0 && roundCents(gross - discount - additional) <= 0
}

/** Kelompok PAR atau EQVET yang dibayar penuh LCH, lihat `paidByLch`. */
export function parEqvetGroupPaidByLch(
  group: Pick<ParEqvetGroup, "subtotal" | "discountAmount">,
  additionalPct: number | undefined
) {
  return paidByLch(
    group.subtotal,
    group.discountAmount,
    additionalDiscountFor(group.subtotal, additionalPct)
  )
}

/**
 * Admin cost + stamp duty slip yang ditanggung LCH karena slip (atau kelompok PAR/EQVET-nya)
 * dibayar penuh LCH; 0 bila klien masih membayar sebagian premi.
 */
export function slipChargesPaidByLch(slip: PlacingSlip) {
  const pct = slip.additionalDiscountPct || 0
  if (isParEqvetSlip(slip)) {
    const { par, eqvet } = calculateParEqvet(slip)
    return roundCents(
      [par, eqvet].reduce(
        (sum, g) => sum + (parEqvetGroupPaidByLch(g, pct) ? g.policyCost : 0),
        0
      )
    )
  }
  const gross = totalPremium(slip)
  return paidByLch(gross, discountAmount(slip), additionalDiscountFor(gross, pct))
    ? roundCents((slip.adminCost || 0) + (slip.stampDuty || 0))
    : 0
}

/**
 * Total Payable cetakan internal: premi setelah discount dan additional discount, ditambah biaya
 * polis. Additional discount dihitung dari gross premium. Slip PAR + EQVET menghitungnya per
 * kelompok, seperti discount utama. Polis yang dibayar penuh LCH: 0, karena biaya polisnya juga
 * ditanggung LCH.
 */
export function internalTotalPayable(slip: PlacingSlip) {
  const pct = slip.additionalDiscountPct || 0
  if (isParEqvetSlip(slip)) {
    const { par, eqvet } = calculateParEqvet(slip)
    return roundCents(
      [par, eqvet].reduce(
        (sum, g) =>
          sum +
          (parEqvetGroupPaidByLch(g, pct) ? 0 : g.total - additionalDiscountFor(g.subtotal, pct)),
        0
      )
    )
  }
  const gross = totalPremium(slip)
  const discount = discountAmount(slip)
  const additional = additionalDiscountFor(gross, pct)
  if (paidByLch(gross, discount, additional)) return 0
  return roundCents(
    gross - discount - additional + (slip.adminCost || 0) + (slip.stampDuty || 0)
  )
}

/**
 * Beban LCH dari additional discount satu polis: persen × gross premium, ditambah admin cost dan
 * stamp duty bila polis dibayar penuh LCH (Harry, 26 November 2026). Bertanda sama dengan premi.
 */
export function policyAdditionalDiscount(p: {
  premium: number
  discountAmount?: number
  additionalDiscountPct?: number
  adminCost?: number
  stampDuty?: number
}) {
  const additional = additionalDiscountFor(p.premium, p.additionalDiscountPct)
  const charges = paidByLch(p.premium, p.discountAmount ?? 0, additional)
    ? (p.adminCost || 0) + (p.stampDuty || 0)
    : 0
  return roundCents(additional + charges)
}

/**
 * Bagian slip yang terbit sebagai polis terpisah: PAR + EQVET dengan premi di kedua
 * kelompok jadi dua polis (Harry, 3 November 2026); slip lain satu polis, daftar kosong.
 */
export function slipPolicyParts(slip: PlacingSlip): ParEqvetPart[] {
  if (!isParEqvetSlip(slip)) return []
  const { par, eqvet } = calculateParEqvet(slip)
  return par.subtotal > 0 && eqvet.subtotal > 0 ? ["PAR", "EQVET"] : []
}

/** Premi polis dari slip: per bagian untuk slip PAR + EQVET, selain itu total. */
export function slipPolicyPremium(slip: PlacingSlip, part: ParEqvetPart | null) {
  if (!part) return totalPremium(slip)
  const { par, eqvet } = calculateParEqvet(slip)
  return part === "PAR" ? par.subtotal : eqvet.subtotal
}

/** Diskon slip dalam nominal: per kelompok PAR dan EQVET untuk slip PAR + EQVET, selain itu total. */
export function slipDiscountAmount(slip: PlacingSlip) {
  if (!isParEqvetSlip(slip)) return discountAmount(slip)
  const { par, eqvet } = calculateParEqvet(slip)
  return roundCents(par.discountAmount + eqvet.discountAmount)
}

/**
 * Diskon polis dari slip (MoM review Phase 1, poin 19), pasangan slipPolicyPremium: per bagian
 * untuk slip PAR + EQVET, selain itu diskon seluruh slip.
 */
export function slipPolicyDiscount(slip: PlacingSlip, part: ParEqvetPart | null) {
  if (!part) return slipDiscountAmount(slip)
  const { par, eqvet } = calculateParEqvet(slip)
  return part === "PAR" ? par.discountAmount : eqvet.discountAmount
}

/**
 * Gross Premium = total premi sebelum dikurangi diskon, brokerage, dan additional fee (Team LCH,
 * 19 November 2026; MoM review Phase 1, poin 19). Dipakai Policy Database, Dashboard, report,
 * Renewal Notice, dan loss ratio. Negatif pada pengembalian premi.
 */
export function grossPremium(p: { premium: number }) {
  return roundCents(p.premium)
}

/** Brokerage polis: dari premi sebelum diskon, sejalan batas OJK brokerage + diskon. */
export function policyBrokerage(p: { premium: number; brokeragePct: number }) {
  return roundCents((p.premium * (p.brokeragePct || 0)) / 100)
}

/**
 * Nett Premium = Gross Premium − Diskon − Brokerage − Additional Fee (Team LCH, 19 November 2026).
 * Brokerage dan additional fee dihitung dari Gross Premium, yaitu premi sebelum diskon.
 */
export function nettPremium(p: {
  premium: number
  discountAmount?: number
  brokeragePct: number
  additionalFee?: number
  /** PPN 2,2% yang ditambahkan di atas brokerage dan fee excl. VAT, ikut dipotong dari premi. */
  vatAdded?: number
  /** PPh 23 atas brokerage, dipotong asuransi, jadi ikut disetor bersama premi (`pph23`). */
  pph23?: number
}) {
  return roundCents(
    grossPremium(p) -
      (p.discountAmount ?? 0) -
      policyBrokerage(p) -
      (p.additionalFee ?? 0) -
      (p.vatAdded ?? 0) +
      (p.pph23 ?? 0)
  )
}

export function isParEqvetSlip(slip: PlacingSlip): boolean {
  if (slip.cob !== "Property") return false
  return (
    slip.rateLines?.some((l) =>
      /flexas|eqvet|fwtwd|rsmdcc/i.test(l.label)
    ) ?? false
  )
}

export interface ParEqvetLine {
  id: string
  /** Nomor lokasi slip, mulai 1. Slip satu lokasi selalu 1. */
  locationNo: number
  label: string
  formulaLabel: string
  fullName: string
  basis: number
  ratePercent: number | null
  /** Rate as entered on the slip, per mil (‰). */
  ratePermil: number | null
  rateText: string
  /** Persen premi loss limit OJK, kosong untuk full value dan baris BI. */
  lossLimitPct: number | null
  premium: number
}

export interface ParEqvetGroup {
  name: "PAR" | "EQVET"
  lines: ParEqvetLine[]
  subtotal: number
  discountPct: number
  discountAmount: number
  afterDiscount: number
  policyCost: number
  total: number
}

export interface ParEqvetCalculation {
  currency: string
  par: ParEqvetGroup
  eqvet: ParEqvetGroup
  grandTotal: number
}

/**
 * Property rates print per mil like the slip input, six decimals so the
 * smallest entered rate (0,000009‰) still shows.
 */
export function ratePermilText(ratePermil: number) {
  return `${num(ratePermil, 6)}‰`
}

/** Policy cost plus stamp duty charged on each PAR or EQVET policy. */
export function parEqvetPolicyCharge(slip: PlacingSlip) {
  return roundCents((slip.adminCost || 0) + (slip.stampDuty || 0))
}

/**
 * Sum insured Section 1 dan 2 tiap lokasi slip Property, beserta nomor
 * lokasinya. Slip tanpa daftar lokasi menjadi satu lokasi.
 */
function locationBases(slip: PlacingSlip) {
  return new Map(
    locationGroups(slip).map((g) => [
      g.location.id,
      { no: g.no, md: sumItems(g.section1), bi: sumItems(g.section2) },
    ])
  )
}

export function calculateParEqvet(slip: PlacingSlip): ParEqvetCalculation {
  // Tiap baris memakai sum insured lokasi dan section-nya sendiri, sama seperti recalcSlip.
  const bases = locationBases(slip)
  const owner = locationOwner(slip)

  // Property rates in rateLines are per mil (‰); divided by 10 to represent percent (%).
  function mapLine(l: RateLine): ParEqvetLine {
    const isBi = BI_RATE_LABELS.includes(l.label)
    const location = bases.get(owner(l.locationId))!
    const basis = isBi ? location.bi : location.md
    // Slip yang tersimpan sebelum perbaikan ini masih membawa rate BI otomatis
    // walaupun Section 2 kosong; rate itu tidak dicetak.
    const rate = isBi && location.bi <= 0 ? null : l.rate
    const ratePercent = rate != null ? rate / 10 : null
    const lossLimitPct = isBi ? null : (l.lossLimitPct ?? null)
    const premium =
      l.premium ||
      (ratePercent != null
        ? roundCents((basis * ratePercent * (lossLimitPct ?? 100)) / 10_000)
        : 0)

    return {
      id: l.id,
      locationNo: location.no,
      label: l.label,
      formulaLabel: PAR_EQVET_FORMULA_NAMES[l.label] ?? l.label,
      fullName: PAR_EQVET_FULL_NAMES[l.label] ?? l.label,
      basis,
      ratePercent,
      ratePermil: rate,
      rateText: rate != null ? ratePermilText(rate) : "—",
      lossLimitPct,
      premium,
    }
  }

  const allLines = slip.rateLines.map(mapLine)
  const parLines = allLines.filter((l) => !/eqvet/i.test(l.label))
  const eqvetLines = allLines.filter((l) => /eqvet/i.test(l.label))

  const discountPct = slip.discountPct || 0
  const policyCharge = parEqvetPolicyCharge(slip)

  function buildGroup(name: "PAR" | "EQVET", lines: ParEqvetLine[]): ParEqvetGroup {
    const subtotal = sumPremium(lines)
    const discountAmount = roundCents((subtotal * discountPct) / 100)
    const afterDiscount = roundCents(subtotal - discountAmount)
    // A group without premium is not issued as a policy, so it carries no charge.
    const policyCost = subtotal > 0 ? policyCharge : 0
    const total = roundCents(afterDiscount + policyCost)

    return {
      name,
      lines,
      subtotal,
      discountPct,
      discountAmount,
      afterDiscount,
      policyCost,
      total,
    }
  }

  const par = buildGroup("PAR", parLines)
  const eqvet = buildGroup("EQVET", eqvetLines)
  const grandTotal = roundCents(par.total + eqvet.total)

  return {
    currency: slip.currency || "IDR",
    par,
    eqvet,
    grandTotal,
  }
}

/** Brokerage menurut persen slip; pada slip incl. VAT nilai ini sudah termasuk PPN 2,2%. */
export function brokerageGross(slip: PlacingSlip) {
  return roundCents((totalPremium(slip) * (slip.brokeragePct || 0)) / 100)
}

/**
 * Nilai brokerage sebelum PPN (Agus, 22 November 2026). Brokerage incl. VAT: persen slip sudah
 * termasuk PPN 2,2%, jadi nilainya brokerage ÷ 1,022, misalnya 15% incl. VAT = 14,6771%
 * (13.750.200 menjadi 13.454.207,44). Excl. VAT: premi × persen, PPN ditambahkan di atasnya.
 */
export function brokerageAmount(slip: PlacingSlip) {
  const gross = brokerageGross(slip)
  return slip.includeVat ? roundCents(gross / (1 + BROKERAGE_VAT_RATE)) : gross
}

/** Net premium payable to insurer: premi − brokerage − PPN brokerage (di dalam atau ditambahkan). */
export function netPremium(slip: PlacingSlip) {
  return roundCents(totalPremium(slip) - brokerageGross(slip) - brokerageVatAdded(slip))
}

/**
 * VAT on brokerage uses a deemed tax base (DPP nilai lain) of 20% (PMK 67/PMK.03/2022),
 * so the effective rate is 11% x 20% = 2.2% of brokerage.
 */
export const BROKERAGE_VAT_RATE = 0.022

/** Effective brokerage percentage after VAT when the input rate is VAT-inclusive. */
export function effectiveBrokeragePct(slip: PlacingSlip) {
  const b = slip.brokeragePct || 0
  return slip.includeVat ? b / (1 + BROKERAGE_VAT_RATE) : b
}

/**
 * PPN 2,2% yang ditambahkan di atas brokerage atau fee excl. VAT (Agus, 20 November 2026). Contoh
 * slip LCH menulis "Brokerage 15% excl. VAT": asuransi membayar komisi ditambah PPN-nya, jadi PPN
 * ikut dipotong dari premi yang disetor ke asuransi. Nol bila nominalnya sudah termasuk PPN.
 */
export function vatAdded(amount: number, includeVat: boolean | undefined) {
  return includeVat ? 0 : roundCents(amount * BROKERAGE_VAT_RATE)
}

/** PPN yang ditambahkan di atas brokerage slip excl. VAT. */
export function brokerageVatAdded(slip: PlacingSlip) {
  return vatAdded(brokerageAmount(slip), slip.includeVat)
}

/** PPN di dalam brokerage incl. VAT: brokerage menurut persen slip − nilai brokerage sebelum PPN. */
export function brokerageVatAmount(slip: PlacingSlip) {
  if (!slip.includeVat) return 0
  return roundCents(brokerageGross(slip) - brokerageAmount(slip))
}

/**
 * PPh 23 atas jasa broker: 2% dari brokerage sebelum PPN (Harry, 4 Desember 2026). Brokerage incl.
 * VAT: 2% × efektif brokerage (brokerage ÷ 1,022); excl. VAT: 2% × brokerage. Asuransi memotongnya
 * dari brokerage, jadi nilainya ikut disetor bersama premi ke asuransi dan mengurangi pendapatan LCH.
 */
export const PPH23_RATE = 0.02

/** PPh 23 dari nilai brokerage sebelum PPN. */
export function pph23(brokerageBeforeVat: number) {
  return roundCents(brokerageBeforeVat * PPH23_RATE)
}

/** PPh 23 brokerage slip. */
export function brokeragePph23(slip: PlacingSlip) {
  return pph23(brokerageAmount(slip))
}

/**
 * Additional fee (%) tertimbang share: Σ share × fee (%) / 100. Satu asuransi
 * 100% dengan fee 15% menjadi 15; co-insurance 60% × 15% + 40% × 10% menjadi 13.
 */
export function weightedFeePct(
  rows: readonly Pick<SecurityPanelRow, "share" | "additionalFeePct">[] | undefined
) {
  return (rows ?? []).reduce(
    (sum, r) => sum + ((r.share || 0) * (r.additionalFeePct || 0)) / 100,
    0
  )
}

/**
 * Nominal additional fee: premi × fee (%) per asuransi sesuai share-nya, diisi saat closing
 * (Harry, 12 November 2026). Premi negatif (refund) menghasilkan fee negatif.
 */
export function additionalFeeFor(
  premium: number,
  rows: readonly Pick<SecurityPanelRow, "share" | "additionalFeePct">[] | undefined
) {
  return roundCents((premium * weightedFeePct(rows)) / 100)
}

/** Nominal additional fee satu asuransi di panel: premi × share × fee (%). */
export function insurerAdditionalFee(
  premium: number,
  row: Pick<SecurityPanelRow, "share" | "additionalFeePct">
) {
  return roundCents((premium * (row.share || 0) * (row.additionalFeePct || 0)) / 10_000)
}

/** Nominal additional fee slip dari premi slip dan fee (%) di panel Security. */
export function additionalFeeAmount(slip: PlacingSlip) {
  return additionalFeeFor(totalPremium(slip), slip.securityPanel)
}

/** Kode Sub akun EF "EF (MAG)" di Master Data > Asuransi & Adjuster (lookup ef_sub_account). */
export const MAG_FEE_SUB_ACCOUNT = "ef_mag"

type FeeRow = Pick<
  SecurityPanelRow,
  "share" | "additionalFeePct" | "additionalFeeIncludeVat" | "feeSubAccountCode"
>

/**
 * PPN atas komisi yang diambil dari EF incl. VAT asuransi EF (MAG), mengikuti produksi MAG (sheet
 * TARIF EF Team LCH, kolom "ef (sesuai prod mag)"; Agus, 23 November 2026). EF MAG tidak kena PPN
 * sendiri; PPN 2,2% atas komisi bagian asuransi itu diambil dari EF. Contoh outgo 42,5% = FB 15%
 * excl. VAT + EF 27,5% incl. VAT: EF sebelum PPN = 42,5% − 15% − (15% × 2,2%) = 27,17%. Brokerage
 * incl. VAT sudah memuat PPN komisinya, jadi EF MAG utuh (0).
 *
 * `commission` = brokerage sebelum PPN bagian asuransi itu. Undefined berarti aturan umum: PPN EF =
 * 2,2% × fee.
 */
export function magCommissionVat(
  row: Pick<FeeRow, "additionalFeePct" | "additionalFeeIncludeVat" | "feeSubAccountCode">,
  commission: number,
  brokerageIncludeVat: boolean | undefined
): number | undefined {
  if (!magFeeRule(row)) return undefined
  return brokerageIncludeVat ? 0 : commission * BROKERAGE_VAT_RATE
}

/** Additional fee incl. VAT asuransi EF (MAG): dihitung seperti produksi MAG. */
export function magFeeRule(
  row: Pick<FeeRow, "additionalFeePct" | "additionalFeeIncludeVat" | "feeSubAccountCode">
) {
  return (
    Boolean(row.additionalFeeIncludeVat) &&
    Boolean(row.additionalFeePct) &&
    row.feeSubAccountCode === MAG_FEE_SUB_ACCOUNT
  )
}

/**
 * PPN 2,2% di dalam nominal additional fee incl. VAT, mengikuti hitungan Team LCH (sheet "2 NOV"
 * skenario D'Best 2026-2027, kolom TARIF EF; Agus, 23 November 2026): PPN = 2,2% × nominal fee,
 * jadi fee bersih = 97,8% (EF 35% incl. VAT = 34,23%). Brokerage incl. VAT tetap ÷ 1,022. EF
 * asuransi EF (MAG) tidak kena PPN sendiri (`magRule`, lihat `magCommissionVat`).
 */
export function feeVatInside(fee: number, includeVat: boolean | undefined, magRule = false) {
  if (!includeVat || magRule) return 0
  return roundCents(fee * BROKERAGE_VAT_RATE)
}

/**
 * Brokerage sebelum PPN bagian satu asuransi: premi × share × persen brokerage, dibulatkan seperti
 * `brokerageGross`, supaya PPN komisi satu asuransi 100% sama dengan PPN brokerage slip.
 */
function insurerCommission(
  premium: number,
  row: Pick<FeeRow, "share">,
  brokerage: { pct: number; includeVat?: boolean }
) {
  return beforeVat(
    roundCents((premium * (row.share || 0) * (brokerage.pct || 0)) / 10_000),
    brokerage.includeVat
  )
}

/**
 * Additional fee sebelum PPN satu asuransi di panel, lihat `feeBeforeVat`. PPN-nya dibulatkan dulu
 * dan fee sebelum PPN adalah sisanya, sama seperti kolom PPN Ringkasan Penutupan.
 */
export function insurerFeeBeforeVat(
  premium: number,
  row: FeeRow,
  brokerage: { pct: number; includeVat?: boolean }
) {
  const fee = insurerAdditionalFee(premium, row)
  if (!row.additionalFeeIncludeVat) return fee
  const commissionVat = magCommissionVat(
    row,
    insurerCommission(premium, row, brokerage),
    brokerage.includeVat
  )
  const vat = commissionVat === undefined ? feeVatInside(fee, true) : roundCents(commissionVat)
  return roundCents(fee - vat)
}

/**
 * PPN komisi yang diambil dari EF incl. VAT asuransi EF (MAG), dijumlah per asuransi panel. PPN ini
 * tidak ditambahkan lagi di atas brokerage excl. VAT (lihat `magCommissionVat`).
 */
export function magCommissionVatFor(
  premium: number,
  rows: readonly FeeRow[] | undefined,
  brokerage: { pct: number; includeVat?: boolean }
) {
  return roundCents(
    (rows ?? []).reduce(
      (sum, r) =>
        sum +
        roundCents(
          magCommissionVat(r, insurerCommission(premium, r, brokerage), brokerage.includeVat) ?? 0
        ),
      0
    )
  )
}

/** Additional fee sebelum PPN semua asuransi di panel. */
export function additionalFeeBeforeVatFor(
  premium: number,
  rows: readonly FeeRow[] | undefined,
  brokerage: { pct: number; includeVat?: boolean }
) {
  return roundCents(
    (rows ?? []).reduce((sum, r) => sum + insurerFeeBeforeVat(premium, r, brokerage), 0)
  )
}

/** Additional fee sebelum PPN slip, dari panel Security dan brokerage slip. */
export function additionalFeeBeforeVatAmount(slip: PlacingSlip) {
  return additionalFeeBeforeVatFor(totalPremium(slip), slip.securityPanel, {
    pct: slip.brokeragePct,
    includeVat: slip.includeVat,
  })
}

/**
 * Kode Sub akun EF asuransi per baris panel, dicocokkan lewat nama dari pilihan Master Data. Form
 * memakai ini karena asuransi di panel bisa diganti sebelum disimpan.
 */
export function withFeeSubAccounts<T extends { insurer: string }>(
  rows: readonly T[] | undefined,
  insurers: readonly { name: string; feeSubAccountCode?: string | null }[]
): (T & { feeSubAccountCode: string | null })[] {
  const codes = new Map(insurers.map((i) => [i.name, i.feeSubAccountCode ?? null]))
  return (rows ?? []).map((r) => ({
    ...r,
    feeSubAccountCode: codes.has(r.insurer)
      ? (codes.get(r.insurer) ?? null)
      : ((r as { feeSubAccountCode?: string | null }).feeSubAccountCode ?? null),
  }))
}

/** PPN 2,2% di dalam brokerage incl. VAT: nominal − nominal ÷ 1,022 (15% incl. VAT = 14,6771%). */
export function brokerageVatInside(amount: number, includeVat: boolean | undefined) {
  if (!includeVat) return 0
  return roundCents(amount - amount / (1 + BROKERAGE_VAT_RATE))
}

/**
 * PPN di dalam additional fee, per asuransi yang fee-nya termasuk PPN, tarifnya sama seperti
 * brokerage. Status PPN tiap asuransi bisa berbeda (Harry, 12 November 2026).
 */
export function additionalFeeVatFor(premium: number, rows: readonly FeeRow[] | undefined) {
  return roundCents(
    (rows ?? []).reduce(
      (sum, r) =>
        sum +
        feeVatInside(insurerAdditionalFee(premium, r), r.additionalFeeIncludeVat, magFeeRule(r)),
      0
    )
  )
}

/** PPN yang ditambahkan di atas additional fee asuransi yang excl. VAT, per asuransi. */
export function additionalFeeVatAddedFor(
  premium: number,
  rows:
    | readonly Pick<SecurityPanelRow, "share" | "additionalFeePct" | "additionalFeeIncludeVat">[]
    | undefined
) {
  return roundCents(
    (rows ?? []).reduce(
      (sum, r) => sum + vatAdded(insurerAdditionalFee(premium, r), r.additionalFeeIncludeVat),
      0
    )
  )
}

/** PPN yang ditambahkan di atas additional fee slip, dari status PPN tiap asuransi di panel. */
export function additionalFeeVatAddedAmount(slip: PlacingSlip) {
  return additionalFeeVatAddedFor(totalPremium(slip), slip.securityPanel)
}

/** PPN di dalam additional fee slip, dari status PPN tiap asuransi di panel. */
export function additionalFeeVatAmount(slip: PlacingSlip) {
  return additionalFeeVatFor(totalPremium(slip), slip.securityPanel)
}

/**
 * Ringkasan additional fee per asuransi untuk audit trail, misalnya
 * "PT A 12.5% termasuk PPN · PT B 10%". Asuransi tanpa fee tidak ditulis.
 */
export function additionalFeePanelText(
  rows:
    | readonly Pick<SecurityPanelRow, "insurer" | "additionalFeePct" | "additionalFeeIncludeVat">[]
    | undefined
) {
  return (rows ?? [])
    .filter((r) => r.insurer && (r.additionalFeePct ?? 0) > 0)
    .map((r) => `${r.insurer} ${r.additionalFeePct}%${r.additionalFeeIncludeVat ? " termasuk PPN" : ""}`)
    .join(" · ")
}

export function slipRateBasis(slip: PlacingSlip) {
  return totalSumInsured(slip)
}

/** Rate calculation basis: Property uses per mil (‰); every other COB uses percent (%). */
export type RateMode = "permil" | "percent"

export function rateModeFor(cob: string): RateMode {
  return cob === "Property" ? "permil" : "percent"
}

/** Unit symbol printed beside a slip rate, matching rateModeFor. */
export function rateUnitFor(cob: string) {
  return rateModeFor(cob) === "permil" ? "‰" : "%"
}

export function premiumFromRate(
  basis: number,
  rate: number | null,
  mode: RateMode,
  /** Persentase loss limit baris rate; 100 berarti full value. */
  lossLimitPct = 100
) {
  if (!rate) return 0
  const full = mode === "percent" ? (basis * rate) / 100 : (basis * rate) / 1000
  return roundCents((full * lossLimitPct) / 100)
}

/** Property rate line items calculated against Business Interruption sum insured. */
export const BI_RATE_LABELS = [
  "BI PAR (FLEXAS + FWTWD + RSMDCC + Others)",
  "BI EQVET",
]

/** Base rate line items used for BI PAR tariff scaling per OJK guidelines. */
export const BI_BASE_LABELS = ["FLEXAS", "FWTWD", "RSMDCC", "Other Losses"]

/**
 * Type of cover yang tarif OJK-nya dimatikan di Master Data, misalnya Heavy Equipment,
 * tidak punya batas rate maupun batas brokerage OJK (Harry, 9 November 2026).
 */
export function usesOjkTariff(slip: Pick<PlacingSlip, "ojkTariff">) {
  return slip.ojkTariff !== false
}

/**
 * Baris rate tanpa batas OJK. Batas yang pernah tersimpan ikut dibuang,
 * misalnya saat type of cover slip diganti ke Heavy Equipment.
 */
export function withoutOjkBounds(lines: RateLine[]): RateLine[] {
  return lines.map((l) =>
    l.min == null && l.max == null && !l.boundSource
      ? l
      : { ...l, min: null, max: null, boundSource: undefined }
  )
}

/**
 * Acquisition cost limits per SE OJK No. 6/SEOJK.05/2017: Property 15%, Motor Vehicle 25%.
 * A cover type without the OJK tariff (`ojkTariff` false) has no limit.
 */
export function brokerageCapFor(cob: string, ojkTariff?: boolean) {
  if (ojkTariff === false) return null
  if (cob === "Property") return 15
  if (cob === "Motor Vehicle") return 25
  return null
}

/**
 * The OJK limit covers brokerage plus discount (Harry, 3 November 2026), so a discount
 * lowers it: Motor Vehicle 25% with a 15% discount leaves at most 10% brokerage.
 */
export function maxBrokeragePct(slip: PlacingSlip) {
  const cap = brokerageCapFor(slip.cob, slip.ojkTariff)
  if (cap == null) return null
  // Rounded so 25 - 12.3 compares equal to an entered 12.7.
  return Math.max(0, Math.round((cap - (slip.discountPct || 0)) * 1e6) / 1e6)
}

/** "maksimal 10% (25% dikurangi diskon 15%)", or null where OJK sets no limit. */
export function brokerageLimitText(slip: PlacingSlip) {
  const cap = brokerageCapFor(slip.cob, slip.ojkTariff)
  const max = maxBrokeragePct(slip)
  if (cap == null || max == null) return null
  const discount = slip.discountPct || 0
  return discount > 0
    ? `maksimal ${num(max, 0, 2)}% (${cap}% dikurangi diskon ${num(discount, 0, 2)}%)`
    : `maksimal ${cap}%`
}

/** Release issue when the entered brokerage is above the OJK limit, else null. */
export function brokerageLimitIssue(slip: PlacingSlip) {
  const max = maxBrokeragePct(slip)
  const current = slip.brokeragePct || 0
  if (max == null || current <= max) return null
  return `Brokerage ${num(current, 0, 2)}% melebihi batas OJK untuk ${slip.cob}: ${brokerageLimitText(slip)}.`
}

/**
 * Property lines use their location's Section 1 sum insured × rate × loss limit (BI lines
 * Section 2); other COBs the interest item value × rate, TPL and PA their liability limits.
 */
export function recalcSlip(input: PlacingSlip): PlacingSlip {
  // Jadwal kapal Marine Hull: interest dan premi per section dihitung dari jadwal.
  if (usesHullSchedule(input)) return { ...input, ...hullSlipRows(input, input.hullSchedule) }
  // Health: interest dan premi flat per produk dihitung dari tabel premi per peserta.
  if (usesHealthPremium(input)) return { ...input, ...healthSlipRows(input, input.healthPremium) }
  const slip = withItemRates(withLocations(input))
  const mode = rateModeFor(slip.cob)
  const property = slip.cob === "Property"
  const bases = locationBases(slip)
  const owner = locationOwner(slip)
  const itemOf = itemOwner(slip)
  const itemValue = new Map(slip.interestItems.map((v) => [v.id, v.amount || 0]))
  // Nilai casco manual per tahun polis MV multi tahun (Harry, 22 November 2026).
  const itemYearValues = new Map(slip.interestItems.map((v) => [v.id, v.yearValues]))
  const limitItems = new Set(
    slip.interestItems.filter((v) => isLimitOnlyItem(slip.cob, v)).map((v) => v.id)
  )

  // Open cover tidak punya premi di slip; premi dicatat per deklarasi di polis.
  const openCover = usesOpenCover(slip)
  // Polis multi tahun Motor Vehicle: premi per tahun polis dijumlah, nilai casco menyusut.
  const years = slip.cob === "Motor Vehicle" ? policyYears(slip) : []
  const multiYear = years.length > 1
  const rateLines = (property ? withBiRates(slip) : slip.rateLines).map((l) => {
    if (openCover) return { ...l, flatPremium: undefined, premium: 0 }
    if (!property) {
      // Objek "limit saja" tidak dikenai premi.
      if (limitItems.has(itemOf(l.vehicleId) ?? "")) {
        return { ...l, rate: null, flatPremium: undefined, premium: 0 }
      }
      // Premi flat diisi langsung; rate-nya dikosongkan supaya tidak tercetak.
      if (isFlatLine(slip.cob, l)) {
        return { ...l, rate: null, premium: roundCents(Math.max(0, l.premium || 0)) }
      }
      const value = itemValue.get(itemOf(l.vehicleId) ?? "") ?? 0
      if (multiYear) {
        const values = yearlySumInsured(
          value,
          slip.multiYearDepreciationPct,
          years.length,
          itemYearValues.get(itemOf(l.vehicleId) ?? "")
        )
        return {
          ...l,
          flatPremium: undefined,
          premium: multiYearPremium(years, (i) => premiumFromRate(values[i], l.rate, mode)),
        }
      }
      return { ...l, flatPremium: undefined, premium: premiumFromRate(value, l.rate, mode) }
    }
    const location = bases.get(owner(l.locationId))!
    return {
      ...l,
      premium: BI_RATE_LABELS.includes(l.label)
        ? premiumFromRate(location.bi, l.rate, mode)
        : premiumFromRate(location.md, l.rate, mode, l.lossLimitPct ?? 100),
    }
  })

  // TPL dan PA: limitnya sama setiap tahun polis.
  const withBasis = (lines: RateLine[]) =>
    lines.map((l) => {
      const yearly = premiumFromRate(Number(l.basis ?? 0), l.rate, "percent")
      return { ...l, premium: multiYear ? multiYearPremium(years, () => yearly) : yearly }
    })

  return {
    ...slip,
    rateLines,
    tplLines: withBasis(slip.tplLines),
    paLines: withBasis(slip.paLines),
  }
}

/**
 * Nilai yang dikalikan rate tiap baris, dengan aturan yang sama seperti recalcSlip.
 * Dipakai perhitungan endorsement untuk mencetak "TSI × rate".
 */
export function rateLineBasis(input: PlacingSlip): Map<string, number> {
  const slip = withItemRates(withLocations(input))
  const bases = locationBases(slip)
  const owner = locationOwner(slip)
  const itemOf = itemOwner(slip)
  const itemValue = new Map(slip.interestItems.map((v) => [v.id, v.amount || 0]))
  const out = new Map<string, number>()
  for (const l of slip.rateLines) {
    if (slip.cob === "Property") {
      const location = bases.get(owner(l.locationId))
      if (location) out.set(l.id, BI_RATE_LABELS.includes(l.label) ? location.bi : location.md)
    } else {
      out.set(l.id, itemValue.get(itemOf(l.vehicleId) ?? "") ?? 0)
    }
  }
  for (const l of [...slip.tplLines, ...slip.paLines]) out.set(l.id, Number(l.basis ?? 0))
  return out
}

/**
 * Rate dibulatkan ke enam desimal seperti kolom numeric(12,6), setengah ke atas.
 * toPrecision membuang galat float dulu: 1,0963305 tersimpan sebagai 1,09633049….
 */
function roundRate(value: number) {
  return Math.round(Number((value * 1e6).toPrecision(12))) / 1e6
}

/** Rate setelah persentase loss limit; kosong berarti full value. */
export function effectiveRate(line: Pick<RateLine, "rate" | "lossLimitPct">) {
  return ((line.rate ?? 0) * (line.lossLimitPct ?? 100)) / 100
}

/**
 * Skala BI OJK untuk indemnity period slip. Periode di antara dua baris skala
 * memakai baris berikutnya; periode kosong dihitung 100% seperti 12 bulan.
 */
export function biScalePct(indemnityPeriod?: string) {
  const months = Number(indemnityPeriod?.match(/\d+/)?.[0])
  if (!months) return 100
  const row =
    BI_SCALE_OJK.find((s) => s.months >= months) ??
    BI_SCALE_OJK[BI_SCALE_OJK.length - 1]
  return row.pct
}

/**
 * Dasar rate BI sebelum dikali skala indemnity period: FLEXAS + FWTWD + RSMDCC + Other
 * Losses untuk BI PAR, EQVET untuk BI EQVET, masing-masing setelah persentase loss limit.
 */
export function biRateBasis(
  slip: Pick<PlacingSlip, "rateLines" | "indemnityPeriod">
) {
  const sum = (labels: string[]) =>
    slip.rateLines
      .filter((l) => labels.includes(l.label))
      .reduce((a, l) => a + effectiveRate(l), 0)
  return {
    par: sum(BI_BASE_LABELS),
    eqvet: sum(["EQVET"]),
    scalePct: biScalePct(slip.indemnityPeriod),
  }
}

/**
 * Rate BI selalu dihitung dari baris lain di lokasi yang sama (Harry, 5 November 2026).
 * Contoh LCH, 24 bulan: (0,048300% + 0,045000% × 85% + 0,000001% + 0,000001%) × 90%.
 */
function withBiRates(slip: PlacingSlip): RateLine[] {
  const owner = locationOwner(slip)
  const bases = new Map(
    locationGroups(slip).map((g) => {
      const basis = biRateBasis({
        rateLines: g.rateLines,
        indemnityPeriod: slip.indemnityPeriod,
      })
      // Tanpa sum insured Section 2 tidak ada jaminan BI, jadi rate BI lokasi
      // itu kosong dan tidak tercetak di dokumen.
      const covered = sumItems(g.section2) > 0
      return [
        g.location.id,
        {
          scalePct: basis.scalePct,
          rates: new Map([
            [BI_RATE_LABELS[0], covered ? basis.par : 0],
            [BI_RATE_LABELS[1], covered ? basis.eqvet : 0],
          ]),
        },
      ]
    })
  )
  return slip.rateLines.map((l) => {
    const basis = bases.get(owner(l.locationId))!
    const base = basis.rates.get(l.label)
    if (base === undefined) return l
    return {
      ...l,
      rate: base > 0 ? roundRate((base * basis.scalePct) / 100) : null,
      lossLimitPct: null,
      min: null,
      max: null,
      boundSource: undefined,
    }
  })
}

/**
 * Bagian brokerage yang di-sharing ke LCH Insurance Brokers Pte Ltd (Singapore): brokerage ×
 * persen sharing (Agus, 22 November 2026). Beban komisi LCH Indonesia.
 */
export function sgCommissionShare(brokerage: number, sharePct: number | undefined) {
  return roundCents((brokerage * (sharePct || 0)) / 100)
}

/**
 * Referral fee yang diambil dari brokerage (Agus, 4 Desember 2026): nominal bila diisi, selain itu
 * brokerage sebelum PPN × persen. Beban marketing LCH; bertanda sama dengan brokerage, jadi
 * pengembalian premi membalik referral fee persen.
 */
export function referralFeeFor(
  brokerage: number,
  terms: { referralFeePct?: number; referralFeeAmount?: number }
) {
  if (terms.referralFeeAmount) return roundCents(terms.referralFeeAmount)
  return roundCents((brokerage * (terms.referralFeePct || 0)) / 100)
}

/**
 * Brokerage sebelum PPN 2,2% untuk report (Agus dan Harry, 22 November 2026), sama dengan placing:
 * incl. VAT berarti PPN sudah di dalam persennya, jadi nominal ÷ 1,022 (15% incl. VAT =
 * 14,6771%); excl. VAT apa adanya. PPN-nya = nominal sebelum PPN × 2,2%.
 */
export function beforeVat(amount: number, includeVat: boolean | undefined) {
  return includeVat ? amount / (1 + BROKERAGE_VAT_RATE) : amount
}

/**
 * Additional fee sebelum PPN untuk report, sama dengan placing: incl. VAT = nominal × 97,8%
 * (sheet TARIF EF Team LCH, 23 November 2026); excl. VAT apa adanya. PPN-nya 2,2% × nominal fee,
 * di dalam (incl.) atau ditambahkan (excl.). EF incl. VAT asuransi EF (MAG) = nominal − PPN atas
 * komisi (`commissionVat`, lihat `magCommissionVat`).
 */
export function feeBeforeVat(
  amount: number,
  includeVat: boolean | undefined,
  commissionVat?: number
) {
  if (!includeVat) return amount
  return commissionVat === undefined ? amount * (1 - BROKERAGE_VAT_RATE) : amount - commissionVat
}
