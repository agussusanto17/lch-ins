import {
  additionalFeeVatFor,
  beforeVat,
  grossPremium,
  magCommissionVatFor,
  policyAdditionalDiscount,
  policyIdr,
  type PolicyCurrency,
} from "../calc"
import { OPEN_CLAIM_STATUSES } from "./reference"
import type { Claim, PolicyType, SecurityPanelRow } from "./types"

/**
 * Gross Premium polis dalam IDR: total premi sebelum diskon, brokerage, dan additional fee (Team
 * LCH, 19 November 2026). Dipakai Dashboard, report, Policy Database, dan pengingat renewal.
 */
export function premiumIdr(p: PolicyCurrency & { premium: number }) {
  return policyIdr(grossPremium(p), p)
}

/**
 * Brokerage dalam IDR sebelum PPN, dari premi sebelum diskon (sejalan batas OJK brokerage +
 * diskon). Incl. VAT: persen ÷ 1,022, sama dengan placing (22 November 2026).
 */
export function brokerageIdr(
  p: PolicyCurrency & {
    premium: number
    brokeragePct: number
    includeVat?: boolean
  }
) {
  return beforeVat((policyIdr(p.premium, p) * p.brokeragePct) / 100, p.includeVat)
}

/**
 * Additional discount Quotation polis dalam IDR: persen × gross premium, ditanggung LCH (Agus, 25
 * November 2026), ditambah admin cost dan stamp duty bila polis dibayar penuh LCH. Tidak
 * mengurangi premi ke asuransi; polis tanpa additional discount 0.
 */
export function additionalDiscountIdr(
  p: PolicyCurrency & {
    premium: number
    discountAmount?: number
    additionalDiscountPct?: number
    adminCost?: number
    stampDuty?: number
  }
) {
  return policyIdr(policyAdditionalDiscount(p), p)
}

/**
 * Additional fee polis dalam IDR sebelum PPN (fee incl. VAT × 97,8%, sheet TARIF EF; EF MAG = fee −
 * PPN komisi, sesuai produksi MAG); polis tanpa fee 0.
 */
export function feeIdr(
  p: PolicyCurrency & {
    additionalFee?: number
    premium?: number
    brokeragePct?: number
    includeVat?: boolean
    insurers?: readonly Pick<
      SecurityPanelRow,
      "share" | "additionalFeePct" | "additionalFeeIncludeVat" | "feeSubAccountCode"
    >[]
  }
) {
  const brokerage = { pct: p.brokeragePct ?? 0, includeVat: p.includeVat }
  const inside =
    p.premium != null
      ? additionalFeeVatFor(p.premium, p.insurers) +
        magCommissionVatFor(p.premium, p.insurers, brokerage)
      : 0
  return policyIdr((p.additionalFee ?? 0) - inside, p)
}

export function isOpenClaim(claim: Pick<Claim, "status">) {
  return OPEN_CLAIM_STATUSES.includes(claim.status)
}

/**
 * Jumlah polis yang bulan mulai, COB, asuransi leader, tipe, mata uang, kurs, dan status PPN
 * brokerage-nya sama. Database yang menjumlah (lib/server/production-summary.ts), supaya Dashboard dan
 * Report Operational tidak memuat semua polis (23 Desember 2026). Nilainya masih mata uang polis.
 */
export interface ProductionSum extends PolicyCurrency {
  /** Bulan mulai polis, "YYYY-MM". */
  month: string
  cob: string
  insurer: string
  type: PolicyType
  includeVat: boolean
  policies: number
  premium: number
  /** Jumlah premi × persen brokerage; PPN brokerage incl. VAT masih di dalamnya. */
  brokerage: number
  sumInsured: number
}

/** Additional fee dan additional discount satu polis (IDR), dihitung per polis lewat `feeIdr`. */
export interface ProductionExtra {
  cob: string
  insurer: string
  fee: number
  additionalDiscount: number
}

/** Produksi dalam IDR. */
export interface Production {
  policies: number
  sumInsured: number
  premium: number
  brokerage: number
  fee: number
  /** Additional discount Quotation, beban LCH. */
  additionalDiscount: number
}

const sumBrokerageIdr = (s: ProductionSum) => beforeVat(policyIdr(s.brokerage, s), s.includeVat)

export function productionTotal(
  sums: readonly ProductionSum[],
  extras: readonly ProductionExtra[] = []
): Production {
  const total: Production = {
    policies: 0,
    sumInsured: 0,
    premium: 0,
    brokerage: 0,
    fee: 0,
    additionalDiscount: 0,
  }
  for (const s of sums) {
    total.policies += s.policies
    total.sumInsured += policyIdr(s.sumInsured, s)
    total.premium += premiumIdr(s)
    total.brokerage += sumBrokerageIdr(s)
  }
  for (const e of extras) {
    total.fee += e.fee
    total.additionalDiscount += e.additionalDiscount
  }
  return total
}

/** Produksi per COB atau per asuransi leader, premi terbesar dulu. */
export function productionBy(
  key: "cob" | "insurer",
  sums: readonly ProductionSum[],
  extras: readonly ProductionExtra[] = []
): (Production & { name: string })[] {
  return [...new Set(sums.map((s) => s[key]))]
    .map((name) => ({
      name,
      ...productionTotal(
        sums.filter((s) => s[key] === name),
        extras.filter((e) => e[key] === name)
      ),
    }))
    .sort((a, b) => b.premium - a.premium || a.name.localeCompare(b.name))
}

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
]

/** Premium dan brokerage per bulan mulai polis (juta IDR) untuk satu tahun. */
export function monthlyProduction(sums: readonly ProductionSum[], year: number) {
  const rows = MONTHS_SHORT.map((month) => ({
    month,
    premium: 0,
    brokerage: 0,
    policies: 0,
  }))
  for (const s of sums) {
    const [y, m] = s.month.split("-").map(Number)
    if (y !== year) continue
    const row = rows[m - 1]
    row.premium += premiumIdr(s) / 1_000_000
    row.brokerage += sumBrokerageIdr(s) / 1_000_000
    row.policies += s.policies
  }
  return rows.map((r) => ({
    ...r,
    premium: Math.round(r.premium * 10) / 10,
    brokerage: Math.round(r.brokerage * 10) / 10,
  }))
}

export type MonthlyProductionRow = ReturnType<typeof monthlyProduction>[number]

export function claimsByStatus(claims: Claim[]) {
  const map = new Map<string, number>()
  for (const c of claims) map.set(c.status, (map.get(c.status) ?? 0) + 1)
  return [...map.entries()].map(([status, count]) => ({ status, count }))
}
