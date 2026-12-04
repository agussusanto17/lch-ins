/**
 * Open cover (Tahap 3 nomor 15): slip berisi rate per kategori tanpa TSI dan premi; premi
 * dicatat per deklarasi (Harry, 6 November 2026). Sejak 16 November 2026 (Agus) MOP tercatat
 * sebagai satu polis induk dari Closing Instruction, dan tiap deklarasi menjadi polis bertipe
 * Deklarasi di bawahnya dengan nomor sertifikat dan premi sendiri.
 */
import type { OpenCoverRate, PlacingSlip, Policy } from "./data/types"
import { money, num } from "./format"

export const OPEN_COVER_LIMITS = { rows: 30, text: 200, unit: 50 }

/** Open cover hanya untuk COB selain Property dan Motor Vehicle. */
export function usesOpenCover(slip: Pick<PlacingSlip, "cob" | "openCover">) {
  return (
    Boolean(slip.openCover) &&
    slip.cob !== "Property" &&
    slip.cob !== "Motor Vehicle"
  )
}

/** Polis induk MOP: polis baru atau renewal dari slip open cover, tempat deklarasi dicatat. */
export function isOpenCoverMaster(
  policy: Pick<Policy, "type" | "placingSlipId">,
  slipOf: (id: string) => Pick<PlacingSlip, "cob" | "openCover"> | null | undefined
) {
  if (policy.type !== "Baru" && policy.type !== "Renewal") return false
  const slip = policy.placingSlipId ? slipOf(policy.placingSlipId) : null
  return Boolean(slip && usesOpenCover(slip))
}

/**
 * Isian deklarasi yang ikut polis MOP: tertanggung, asuransi, brokerage, fee, additional discount,
 * referral fee persen dan penerimanya, dan akhir periode.
 * Dipakai form Tambah deklarasi dan upload deklarasi dari Excel supaya keduanya sama.
 */
export function declarationPreset(master: Policy) {
  return {
    type: "Deklarasi" as const,
    parentPolicyId: master.id,
    placingSlipId: master.placingSlipId,
    clientId: master.clientId,
    insuredName: master.insuredName,
    insurer: master.insurer,
    insurers: master.insurers,
    cob: master.cob,
    typeOfCover: master.typeOfCover,
    currency: master.currency,
    riskLocation: master.riskLocation,
    brokeragePct: master.brokeragePct,
    includeVat: master.includeVat,
    commissionShareSgPct: master.commissionShareSgPct,
    // Referral fee persen slip open cover, dihitung dari brokerage tiap deklarasi (Agus, 4 Desember
    // 2026). Nominal polis MOP tidak ikut.
    referralFeePct: master.referralFeePct ?? 0,
    referralFeeRecipient: master.referralFeeRecipient ?? null,
    // Additional discount slip open cover, dihitung dari premi tiap deklarasi (Agus, 4 Desember 2026).
    additionalDiscountPct: master.additionalDiscountPct ?? 0,
    additionalFeePct: master.additionalFeePct,
    additionalFeeIncludeVat: master.additionalFeeIncludeVat,
    cobOjkClassId: master.cobOjkClassId,
    placementLocationId: master.placementLocationId,
    groupingInsured: master.groupingInsured,
    expiryDate: master.expiryDate,
  } satisfies Partial<Policy>
}

/** Baris rate open cover yang valid dari JSON tersimpan atau input. */
export function cleanOpenCoverRates(input: unknown): OpenCoverRate[] {
  if (!Array.isArray(input)) return []
  const rows: OpenCoverRate[] = []
  for (const item of input) {
    if (!item || typeof item !== "object") continue
    const r = item as Record<string, unknown>
    const label =
      typeof r.label === "string"
        ? r.label.trim().slice(0, OPEN_COVER_LIMITS.text)
        : ""
    const rate =
      typeof r.rate === "number" && Number.isFinite(r.rate) && r.rate >= 0
        ? r.rate
        : null
    const basis = r.basis === "per_unit" ? "per_unit" : "percent"
    const unit =
      typeof r.unit === "string"
        ? r.unit.trim().slice(0, OPEN_COVER_LIMITS.unit)
        : ""
    if (!label && rate == null) continue
    rows.push({
      id:
        typeof r.id === "string" && r.id
          ? r.id.slice(0, 80)
          : `oc${rows.length + 1}`,
      label,
      basis,
      rate,
      ...(basis === "per_unit" && unit ? { unit } : {}),
    })
  }
  return rows.slice(0, OPEN_COVER_LIMITS.rows)
}

/** Rate tercetak: "0,075%" atau "IDR 150.000 per container". */
export function openCoverRateText(rate: OpenCoverRate, currency: string) {
  if (rate.rate == null) return "—"
  if (rate.basis === "percent") return `${num(rate.rate, 0, 6)}%`
  const unit = rate.unit?.trim()
  return `${money(rate.rate, currency)}${unit ? ` per ${unit}` : ""}`
}

/** Isian open cover yang wajib sebelum release: minimal satu rate berkategori. */
export function openCoverIssues(
  slip: Pick<PlacingSlip, "openCoverRates">
): string[] {
  const rows = slip.openCoverRates ?? []
  const issues: string[] = []
  rows.forEach((r, i) => {
    if ((r.rate ?? 0) > 0 && !r.label.trim())
      issues.push(`Isi kategori rate open cover nomor ${i + 1}.`)
  })
  if (!rows.some((r) => (r.rate ?? 0) > 0 && r.label.trim())) {
    issues.push("Isi minimal satu rate open cover.")
  }
  return issues
}

/**
 * Premi satu deklarasi dari satu baris rate: nilai deklarasi × persen, atau
 * jumlah unit × tarif per unit. Dibulatkan ke sen.
 */
export function openCoverPremium(
  rate: Pick<OpenCoverRate, "basis" | "rate">,
  quantity: number
) {
  if (!(quantity > 0) || !(rate.rate != null && rate.rate > 0)) return 0
  const raw =
    rate.basis === "percent"
      ? (quantity * rate.rate) / 100
      : quantity * rate.rate
  return Math.round(raw * 100) / 100
}

/**
 * Margin deklarasi MOP: premi tagihan ke klien dikurangi premi deklarasi (premi ke asuransi menurut
 * rate MOP), misalnya rate klien 0,12% dan rate MOP 0,0925% (Agus, 22 November 2026). Null bila
 * premi tagihan ke klien belum diisi.
 */
export function declarationMargin(p: Pick<Policy, "premium" | "clientPremium">) {
  if (p.clientPremium == null) return null
  return Math.round((p.clientPremium - p.premium) * 100) / 100
}
