/**
 * Bagian polis dari satu placing slip. Slip PAR + EQVET terbit sebagai dua polis. Slip Marine Hull
 * lebih dari 12 bulan (12 + 12 months) terbit sebagai satu polis per periode polis, masing-masing
 * dengan periode, premi, dan cicilan periodenya, supaya polis dan produksi tercatat per tahun
 * (Agus, 2 Desember 2026: "kalo yang periode lebih dari 1 tahun tetap tercatat polisnya nanti per
 * 1 tahun bro dan produksi juga tercatat per 1 tahun"). COB lain tetap satu polis multi tahun
 * dengan hitungan per tahun.
 */
import {
  roundCents,
  slipDiscountAmount,
  slipPolicyDiscount,
  slipPolicyParts,
  slipPolicyPremium,
  totalPremium,
} from "./calc"
import type { PlacingSlip, PremiumInstallment, SlipPart } from "./data/types"
import { hullInstallmentParts, hullPeriodInstallmentRows } from "./hull-installments"
import { hullPeriodPremiums, hullPolicyPeriods, usesHullSchedule } from "./marine-hull"
import { cleanInstallments, installmentAmounts } from "./premium-installments"

type YearPart = `Y${number}`

/** Bagian polis periode ke-n (mulai 1). */
export function yearPart(no: number): YearPart {
  return `Y${no}`
}

export function isYearPart(part: string | null | undefined): part is YearPart {
  return typeof part === "string" && /^Y[1-9]\d*$/.test(part)
}

/** Indeks periode (mulai 0) bagian tahun polis. */
function yearIndex(part: YearPart) {
  return Number(part.slice(1)) - 1
}

/** Bagian slip dari kolom polis; nilai lain dianggap tanpa bagian. */
export function parseSlipPart(value: string | null | undefined): SlipPart | null {
  if (value === "PAR" || value === "EQVET") return value
  return isYearPart(value) ? value : null
}

/** Nama bagian di form, pesan, dan nomor polis sementara: PAR, EQVET, Tahun 1, Tahun 2, …. */
export function slipPartLabel(part: SlipPart) {
  return isYearPart(part) ? `Tahun ${yearIndex(part) + 1}` : part
}

/** Periode polis slip Marine Hull berjadwal kapal yang lebih dari 12 bulan. */
function hullYears(slip: PlacingSlip) {
  return usesHullSchedule(slip) ? hullPolicyPeriods(slip) : []
}

/** Bagian polis slip: PAR + EQVET, atau satu per periode polis Marine Hull; kosong berarti satu polis. */
export function policyParts(slip: PlacingSlip): SlipPart[] {
  const parEqvet = slipPolicyParts(slip)
  if (parEqvet.length) return parEqvet
  const years = hullYears(slip)
  return years.length > 1 ? years.map((p) => yearPart(p.no)) : []
}

/** Premi satu periode polis: premi jadwal setahun × porsi periode, sama dengan cetak QS. */
function yearPremium(slip: PlacingSlip, part: YearPart) {
  if (!usesHullSchedule(slip)) return 0
  return hullPeriodPremiums(slip, slip.hullSchedule)[yearIndex(part)]?.total ?? 0
}

/** Premi polis dari slip: per bagian, selain itu total slip. */
export function policyPartPremium(slip: PlacingSlip, part: SlipPart | null) {
  if (isYearPart(part)) return yearPremium(slip, part)
  return slipPolicyPremium(slip, part)
}

/**
 * Diskon polis dari slip. Periode polis: diskon slip dibagi menurut porsi premi periodenya; periode
 * terakhir menampung selisih pembulatan supaya jumlahnya sama dengan diskon slip.
 */
export function policyPartDiscount(slip: PlacingSlip, part: SlipPart | null) {
  if (!isYearPart(part)) return slipPolicyDiscount(slip, part)
  const discount = slipDiscountAmount(slip)
  const total = totalPremium(slip)
  if (!discount || !total) return 0
  const parts = policyParts(slip)
  const index = yearIndex(part)
  if (index < parts.length - 1) return roundCents((discount * yearPremium(slip, part)) / total)
  const earlier = parts
    .slice(0, -1)
    .reduce((sum, p) => sum + roundCents((discount * yearPremium(slip, p as YearPart)) / total), 0)
  return roundCents(discount - earlier)
}

/**
 * Referral fee nominal slip untuk polis ini (Agus, 4 Desember 2026). Slip yang terbit sebagai
 * beberapa polis (PAR + EQVET, periode Marine Hull) membaginya menurut porsi premi, yang sama dengan
 * porsi brokerage karena persen brokerage-nya satu; polis terakhir menampung selisih pembulatan.
 */
export function policyPartReferralFee(slip: PlacingSlip, part: SlipPart | null) {
  const amount = slip.referralFeeAmount || 0
  const parts = policyParts(slip)
  if (!amount || !part || !parts.length) return roundCents(amount)
  const premiums = parts.map((p) => policyPartPremium(slip, p))
  const total = premiums.reduce((a, b) => a + b, 0)
  const index = parts.indexOf(part)
  if (index < 0) return 0
  // Tanpa premi sama sekali: seluruhnya di polis pertama.
  if (!total) return index === 0 ? roundCents(amount) : 0
  const share = (i: number) => roundCents((amount * premiums[i]) / total)
  if (index < parts.length - 1) return share(index)
  const earlier = parts.slice(0, -1).reduce((sum, _p, i) => sum + share(i), 0)
  return roundCents(amount - earlier)
}

/** Periode polis dari slip: tanggal periodenya untuk bagian tahun, selain itu periode slip. */
export function policyPartPeriod(slip: PlacingSlip, part: SlipPart | null) {
  const period = isYearPart(part) ? hullYears(slip)[yearIndex(part)] : undefined
  return {
    inceptionDate: period?.start ?? slip.inceptionDate ?? "",
    expiryDate: period?.end ?? slip.expiryDate ?? "",
  }
}

/**
 * Admin cost dan stamp duty ikut polis. Periode polis: hanya polis periode pertama, karena slip
 * memasukkannya sekali ke cicilan pertama. PAR + EQVET tetap per polis yang berpremi.
 */
export function policyPartCharges(slip: PlacingSlip, part: SlipPart | null, premium: number) {
  const first = !isYearPart(part) || yearIndex(part) === 0
  return {
    adminCost: first && premium > 0 ? slip.adminCost || 0 : 0,
    stampDuty: first && premium > 0 ? slip.stampDuty || 0 : 0,
  }
}

/**
 * Cicilan polis dari slip. Periode polis: cicilan slip yang jatuh di periodenya (pembagian yang
 * sama dengan IV & War per periode), persennya dihitung ulang dari nominal cicilan itu supaya
 * jumlahnya 100% premi periode. Kurang dari dua cicilan berarti premi periode dibayar sekaligus.
 */
export function policyPartInstallments(
  slip: PlacingSlip,
  part: SlipPart | null
): PremiumInstallment[] {
  const rows = slip.premiumInstallments ?? []
  if (!isYearPart(part)) return rows
  const parts = hullInstallmentParts(slip)
  if (!parts || rows.length < 2) return []
  const firsts = hullPeriodInstallmentRows(rows, parts)
  const index = yearIndex(part)
  const from = firsts[index]
  if (from == null || (index > 0 && from === firsts[index - 1])) return []
  const to = firsts.slice(index + 1).find((i) => i > from) ?? rows.length
  const amounts = installmentAmounts(rows, parts.total).slice(from, to)
  const sum = amounts.reduce((a, b) => a + b, 0)
  if (!(sum > 0)) return []
  return cleanInstallments(
    rows.slice(from, to).map((r, i) => ({ no: i + 1, dueDate: r.dueDate, pct: (amounts[i] / sum) * 100 }))
  )
}
