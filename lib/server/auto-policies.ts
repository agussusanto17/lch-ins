import "server-only"

import { derivedDocNumber } from "@/components/underwriting/slip-model"
import type { SlipPart } from "@/lib/data/types"
import { POLICY_TYPE_CODES } from "@/lib/form-options"
import {
  changedSlipFields,
  changeSlipReferralFee,
  isProvisionalPolicyNo,
  policyFieldsFromSlip,
  provisionalPolicyNo,
  slipExistingPolicyNo,
} from "@/lib/policy-from-slip"
import { parseSlipPart, policyParts } from "@/lib/policy-parts"
import { prisma } from "@/lib/prisma"
import { getPlacingSlipById, type PlacingSlipRecord } from "@/lib/server/placing-slips"
import { createPolicy, getPolicyById, updatePolicy } from "@/lib/server/policies"
import { slipEndorsementAdjustment } from "@/lib/endorsement-calc"

/**
 * Deklarasi MOP ikut menautkan slip-nya, tapi bukan polis dari CI itu: polis CI-nya polis induk
 * MOP. Deklarasi tidak dihitung saat mencari polis dari slip.
 */
const NOT_DECLARATION = { NOT: { policyType: { code: POLICY_TYPE_CODES.Deklarasi } } }

/** Nomor polis yang berasal dari slip ini, untuk keterangan di dokumen CI. */
export async function policyNosForSlip(slipId: string): Promise<string[]> {
  const policies = await prisma.policy.findMany({
    where: { placingSlipId: slipId, ...NOT_DECLARATION },
    select: { policyNo: true },
    orderBy: { createdAt: "asc" },
  })
  return policies.map((p) => p.policyNo)
}

export interface AutoPolicyResult {
  /** Nomor polis yang baru dicatat. */
  created: string[]
  /** Alasan polis tidak dicatat otomatis, untuk ditampilkan ke pengguna. */
  skipped: string | null
}

/**
 * Begitu CI terbit, polisnya langsung tercatat dengan nomor sementara dari CI; petugas polis
 * tinggal mengganti nomor dan mengunggah polis dari asuransi (meeting LCH, 10 November 2026).
 * Slip open cover mencatat polis induk MOP dengan nilai dan premi 0; premi masuk lewat
 * deklarasinya (Agus, 16 November 2026).
 */
export async function recordPoliciesFromClosing(
  slipId: string,
  userId: string
): Promise<AutoPolicyResult> {
  const slip = await getPlacingSlipById(slipId)
  if (!slip || slip.status !== "Closed") return { created: [], skipped: null }
  if (!slip.inceptionDate || !slip.expiryDate) {
    return {
      created: [],
      skipped: "Periode slip belum diisi, jadi polis belum dicatat otomatis.",
    }
  }

  const existing = await prisma.policy.findMany({
    where: { placingSlipId: slip.id, ...NOT_DECLARATION },
    select: { slipPart: true },
  })
  // Polis lama tanpa bagian memakai seluruh slip.
  if (existing.some((p) => !p.slipPart)) return { created: [], skipped: null }
  // PAR + EQVET dua polis; Marine Hull 12 + 12 months satu polis per periode (Agus, 2 Desember 2026).
  const parts = policyParts(slip)
  const wanted: (SlipPart | null)[] = parts.length ? parts : [null]
  const missing = wanted.filter(
    (part) => !existing.some((p) => (p.slipPart ?? null) === part)
  )
  if (!missing.length) return { created: [], skipped: null }

  const client = slip.clientId
    ? await prisma.client.findUnique({
        where: { id: slip.clientId },
        select: { id: true, name: true, groupingInsured: { select: { name: true } } },
      })
    : null
  const ciNo = derivedDocNumber(slip.slipNo, "CI") ?? slip.slipNo ?? slip.id
  const previousPolicyNo = slipExistingPolicyNo(slip)

  const created: string[] = []
  for (const part of missing) {
    const policy = await createPolicy(
      {
        ...policyFieldsFromSlip(slip, part, client),
        policyNo: provisionalPolicyNo(ciNo, part),
        type: previousPolicyNo ? "Renewal" : "Baru",
        parentPolicyId: null,
        previousPolicyNo,
        cobOjkClassId: null,
        placementLocationId: null,
        // Grouping Insured dari grup klien di Database Klien (Team LCH, 4 Desember 2026).
        groupingInsured: client?.groupingInsured?.name ?? "",
      },
      userId
    )
    created.push(policy.policyNo)
  }
  return { created, skipped: null }
}

/**
 * Revisi slip setelah CI terbit ikut ke polis yang masih bernomor sementara (Agus, 10 November 2026).
 * Hanya isian yang berubah di revisi ini yang disalin, supaya editan petugas polis tidak tertimpa.
 */
export async function syncPoliciesFromSlipRevision(
  before: PlacingSlipRecord,
  userId: string
): Promise<string[]> {
  const after = await getPlacingSlipById(before.id)
  if (!after || after.status !== "Closed") return []
  // Nilai dan premi deklarasi diisi per pengiriman, jadi revisi slip tidak menyentuhnya.
  const policies = await prisma.policy.findMany({
    where: { placingSlipId: after.id, ...NOT_DECLARATION },
    select: { id: true, policyNo: true, slipPart: true },
    orderBy: { createdAt: "asc" },
  })
  const targets = policies.filter((p) => isProvisionalPolicyNo(p.policyNo))
  if (!targets.length) return []

  const clientOf = (id: string | null | undefined) =>
    id
      ? prisma.client.findUnique({ where: { id }, select: { id: true, name: true } })
      : Promise.resolve(null)
  const clientAfter = await clientOf(after.clientId)
  const clientBefore =
    before.clientId === after.clientId ? clientAfter : await clientOf(before.clientId)

  const updated: string[] = []
  for (const target of targets) {
    const part: SlipPart | null = parseSlipPart(target.slipPart)
    const changes = changedSlipFields(
      policyFieldsFromSlip(before, part, clientBefore),
      policyFieldsFromSlip(after, part, clientAfter)
    )
    if (!Object.keys(changes).length) continue
    const policy = await getPolicyById(target.id)
    if (!policy) continue
    const saved = await updatePolicy(policy.id, { ...policy, ...changes }, userId)
    updated.push(saved.policyNo)
  }
  return updated
}

/**
 * Endorsement/cancellation slip yang Closed tercatat sebagai Endorsement/Cancellation polis induknya
 * dengan nomor ES/CS sementara, diganti petugas polis saat unggah (Harry, 11 November 2026).
 */
export async function recordEndorsementFromSlip(
  slipId: string,
  userId: string
): Promise<AutoPolicyResult> {
  const slip = await getPlacingSlipById(slipId)
  if (!slip || slip.status !== "Closed" || !slip.kind || slip.kind === "Placing") {
    return { created: [], skipped: null }
  }
  const recorded = await prisma.policy.findFirst({
    where: { placingSlipId: slip.dbId },
    select: { id: true },
  })
  if (recorded) return { created: [], skipped: null }
  const parent = slip.parentPolicyId ? await getPolicyById(slip.parentPolicyId) : null
  if (!parent) {
    return { created: [], skipped: "Polis induk endorsement slip ini tidak ditemukan di Policy Database." }
  }
  const adjustment = slipEndorsementAdjustment(slip)
  if (!adjustment || !slip.effectiveDate) {
    return { created: [], skipped: "Tanggal efektif endorsement slip belum diisi." }
  }
  const policy = await createPolicy(
    {
      ...parent,
      policyNo: slip.slipNo ?? slip.dbId,
      type: slip.kind,
      parentPolicyId: parent.id,
      previousPolicyNo: null,
      placingSlipId: slip.dbId,
      slipPart: null,
      inceptionDate: slip.effectiveDate,
      expiryDate: parent.expiryDate,
      sumInsured: adjustment.sumInsuredChange,
      premium: adjustment.premium,
      // Diskon atas selisih premi, bertanda sama dengan selisihnya (MoM review Phase 1, poin 19).
      discountAmount: -adjustment.discount,
      // Additional fee dihitung server: premi endorsement × fee (%) asuransi polis induk.
      rate: null,
      premiumBasis: null,
      adminCost: slip.adminCost ?? 0,
      stampDuty: slip.stampDuty ?? 0,
      premiumPaidDate: null,
      remarks: slip.changeDescription ?? null,
      ...changeSlipReferralFee(slip, adjustment.premium),
      // Pendapatan dan beban lain dari upload Per Polis milik polis induk, bukan endorsement ini.
      sponsorshipAmount: 0,
      cashbackAmount: 0,
      commissionExpenseAmount: 0,
      lchPremiumExpenseAmount: 0,
    },
    userId
  )
  return { created: [policy.policyNo], skipped: null }
}
