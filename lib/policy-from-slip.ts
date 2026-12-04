/**
 * Data polis dari placing slip, dipakai form "polis dari slip" dan pencatatan otomatis saat CI
 * terbit (meeting LCH, 10 November 2026), supaya keduanya menyalin data yang sama.
 */

import { additionalFeeFor, totalSumInsured, weightedFeePct } from "@/lib/calc"
import type { PlacingSlip, Policy, SlipPart } from "@/lib/data/types"
import { usesOpenCover } from "@/lib/open-cover"
import {
  policyPartCharges,
  policyPartDiscount,
  policyPartInstallments,
  policyPartPeriod,
  policyPartPremium,
  policyPartReferralFee,
  slipPartLabel,
} from "@/lib/policy-parts"
import { isExistingPolicyLabel } from "@/lib/slip-details"

export type PolicySlipFields = Pick<
  Policy,
  | "placingSlipId"
  | "slipPart"
  | "clientId"
  | "insuredName"
  | "cob"
  | "typeOfCover"
  | "currency"
  | "inceptionDate"
  | "expiryDate"
  | "sumInsured"
  | "premium"
  | "discountAmount"
  | "additionalDiscountPct"
  | "adminCost"
  | "stampDuty"
  | "premiumInstallments"
  | "brokeragePct"
  | "includeVat"
  | "commissionShareSgPct"
  | "referralFeePct"
  | "referralFeeAmount"
  | "referralFeeRecipient"
  | "additionalFee"
  | "additionalFeePct"
  | "additionalFeeIncludeVat"
  | "riskLocation"
  | "insurer"
  | "insurers"
>

/**
 * PAR + EQVET jadi satu polis per bagian; EQVET memakai type of cover kedua. Slip Marine Hull
 * 12 + 12 months jadi satu polis per periode dengan periode, premi, dan cicilan periodenya. Fee dan
 * PPN fee per asuransi dari panel, PPN brokerage dari slip (Harry, 12 November 2026).
 */
export function policyFieldsFromSlip(
  slip: PlacingSlip,
  part: SlipPart | null,
  client?: { id: string; name: string } | null
): PolicySlipFields {
  const panel = slip.securityPanel?.filter((r) => r.insurer) ?? []
  const leader = panel.find((r) => r.role === "As Leader") ?? panel[0]
  const openCover = usesOpenCover(slip)
  const premium = openCover ? 0 : policyPartPremium(slip, part)
  const period = policyPartPeriod(slip, part)
  const charges = policyPartCharges(slip, part, premium)
  return {
    placingSlipId: slip.id,
    slipPart: part,
    clientId: client?.id ?? slip.clientId,
    // Nama tertanggung dari isian slip, bukan nama klien; nama klien hanya cadangan bila kosong
    // (Agus, 13 November 2026).
    insuredName: slip.insuredName?.trim() || client?.name || "",
    cob: slip.cob,
    typeOfCover:
      part === "EQVET" && slip.typeOfCover2 ? slip.typeOfCover2 : slip.typeOfCover,
    currency: slip.currency,
    inceptionDate: period.inceptionDate,
    expiryDate: period.expiryDate,
    sumInsured: openCover ? 0 : totalSumInsured(slip),
    premium,
    // Diskon slip ikut tercatat di polis (MoM review Phase 1, poin 19).
    discountAmount: openCover ? 0 : policyPartDiscount(slip, part),
    // Additional discount Quotation ikut ke polis sebagai beban LCH (Agus, 25 November 2026).
    // Polis MOP menyimpannya untuk deklarasi, yang menghitungnya dari premi masing-masing
    // (Agus, 4 Desember 2026).
    additionalDiscountPct: slip.additionalDiscountPct || 0,
    // Admin cost dan stamp duty slip ikut ke polis dan masuk cicilan pertama (Agus, 22 November
    // 2026). PAR + EQVET: dikenakan per polis yang berpremi, seperti cetakan slip; periode polis
    // Marine Hull: hanya periode pertama.
    adminCost: openCover ? 0 : charges.adminCost,
    stampDuty: openCover ? 0 : charges.stampDuty,
    // Premi installment ikut ke polis (Agus, 20 November 2026); open cover dibayar per deklarasi.
    // Periode polis Marine Hull: cicilan yang jatuh di periodenya.
    premiumInstallments: openCover ? [] : policyPartInstallments(slip, part),
    brokeragePct: slip.brokeragePct,
    includeVat: slip.includeVat,
    // Sharing brokerage ke LCH Singapore ikut ke polis (Agus, 22 November 2026).
    commissionShareSgPct: slip.commissionShareSgPct ?? 0,
    // Referral fee dari brokerage ikut ke polis (Agus, 4 Desember 2026): persen dihitung report dari
    // brokerage polis; nominal dibagi per polis. Open cover hanya persen, berlaku per deklarasi.
    referralFeePct: slip.referralFeeAmount && !openCover ? 0 : (slip.referralFeePct ?? 0),
    referralFeeAmount: openCover ? 0 : policyPartReferralFee(slip, part),
    referralFeeRecipient: slip.referralFeeRecipient?.trim() || null,
    additionalFee: additionalFeeFor(premium, panel),
    additionalFeePct: weightedFeePct(panel),
    // Isian form polis satu asuransi; co-insurance memakai status per asuransi.
    additionalFeeIncludeVat: panel.length === 1 ? Boolean(panel[0].additionalFeeIncludeVat) : false,
    riskLocation: slip.riskLocation ?? "",
    insurer: leader?.insurer ?? "",
    insurers: panel,
  }
}

/**
 * Referral fee polis endorsement atau pembatalan dari endorsement slip-nya, bukan salinan polis
 * induk (Agus, 4 Desember 2026). Persen dihitung report dari brokerage selisih premi; nominal
 * bertanda sama dengan selisih premi, jadi pengembalian premi membalik referral fee. Nama
 * penerimanya juga dari endorsement slip.
 */
export function changeSlipReferralFee(
  slip: Pick<PlacingSlip, "referralFeePct" | "referralFeeAmount" | "referralFeeRecipient">,
  premium: number
): Pick<Policy, "referralFeePct" | "referralFeeAmount" | "referralFeeRecipient"> {
  const amount = slip.referralFeeAmount ?? 0
  return {
    referralFeePct: amount ? 0 : (slip.referralFeePct ?? 0),
    referralFeeAmount: amount && premium < 0 ? -amount : amount,
    referralFeeRecipient: slip.referralFeeRecipient?.trim() || null,
  }
}

/**
 * Revisi slip setelah CI terbit diteruskan ke polis tanpa menimpa isian petugas polis. Panel
 * asuransi dibandingkan dari nama, share, dan peran, bukan id barisnya.
 */
export function changedSlipFields(
  before: PolicySlipFields,
  after: PolicySlipFields
): Partial<PolicySlipFields> {
  const comparable = (fields: PolicySlipFields, key: keyof PolicySlipFields) =>
    JSON.stringify(
      key === "insurers"
        ? fields.insurers.map((r) => [
            r.insurer,
            r.share,
            r.role,
            r.additionalFeePct ?? 0,
            r.additionalFeeIncludeVat ?? false,
          ])
        : fields[key]
    )
  const changes: Partial<PolicySlipFields> = {}
  for (const key of Object.keys(after) as (keyof PolicySlipFields)[]) {
    if (comparable(before, key) !== comparable(after, key)) {
      Object.assign(changes, { [key]: after[key] })
    }
  }
  return changes
}

/** Nomor polis tahun lalu dari baris Existing Policy No. slip, tanda renewal. */
export function slipExistingPolicyNo(slip: PlacingSlip): string | null {
  const row = (slip.detailRows ?? []).find(
    (r) => isExistingPolicyLabel(r.label) && r.value.trim()
  )
  return row ? row.value.trim() : null
}

/**
 * Nomor sementara polis otomatis: nomor CI, plus bagiannya untuk PAR + EQVET atau periode polis
 * ("Tahun 1"). Petugas polis menggantinya dengan nomor dari asuransi saat mengunggah polis.
 */
export function provisionalPolicyNo(ciNo: string, part: SlipPart | null) {
  return part ? `${ciNo} (${slipPartLabel(part)})` : ciNo
}

/** Nomor polis masih nomor sementara dari Closing Instruction. */
export function isProvisionalPolicyNo(policyNo: string) {
  return /\/LCH-PLCMT\/CI\b/.test(policyNo)
}
