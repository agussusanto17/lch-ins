import "server-only"

import { coverCodeFor } from "@/components/underwriting/slip-model"
import {
  CLAIM_LOCKED_MESSAGE,
  documentReceiptLocked,
  isClaimLocked,
} from "@/lib/claim-detail"
import type { Claim, ClaimInsurerShare, ClaimStage, ClaimStatus } from "@/lib/data/types"
import { todayIso } from "@/lib/date"
import { CLAIM_STATUS_CODES, POLICY_TYPE_CODES, systemValueFromRow } from "@/lib/form-options"
import {
  isPolicyChange,
  policyFamilies,
  policyFamilyFiles,
  type ClaimPolicyFile,
  type PolicyChangeTerms,
  type PolicyFamily,
} from "@/lib/claim-policy-files"
import { dateShort, normalizeCob } from "@/lib/format"
import { Prisma } from "@/lib/generated/prisma/client"
import { effectivePaBenefitLimits, type PaBenefitOption } from "@/lib/pa-benefits"
import { participantActiveOn } from "@/lib/policy-participants"
import { prisma } from "@/lib/prisma"
import { rosterPolicyId } from "@/lib/server/policies"
import {
  POLICY_OPTION_LIMIT,
  listPolicyChanges,
  policyTextWhere,
} from "@/lib/server/policy-lookup"
import { getPlacingSlipById } from "@/lib/server/placing-slips"
import { deductibleGroups, type DeductibleGroupText } from "@/lib/slip-deductibles"
import type { LossRatioData } from "@/lib/loss-ratio"
import { recordAudit } from "@/server/services/audit"
import { nextDocumentNumber } from "@/server/services/number-generator"
import { shouldSeedMockData } from "@/lib/server/mock-seed"
import {
  assertClaimableFile,
  deleteStoredFiles,
  storedFilePath,
  storedFileUrl,
} from "@/lib/server/stored-files"

export interface ClaimRecord extends Claim {
  dbId: string
  clientName?: string
}

export interface ClaimDocumentRecord {
  id: string
  claimId: string
  documentTypeId: string | null
  documentTypeName: string
  isRequired: boolean
  isReceived: boolean
  receivedDate: string | null
  filePath: string | null
  /** Link to the uploaded file, or undefined when only a sample path exists. */
  fileUrl?: string
  notes: string | null
  sortOrder: number
}

export interface ClaimFollowupRecord {
  id: string
  claimId: string
  followupDate: string
  note: string
  createdById: string | null
  createdByName: string | null
  createdAt: string
}

export interface ClaimInput {
  policyId: string
  claimNo?: string
  adjusterId?: string | null
  adjuster?: string
  lossDate: string
  reportedDate?: string | null
  documentCompleteDate?: string | null
  spkDate?: string | null
  lodDate?: string | null
  location?: string | null
  lossDescription?: string | null
  assetDescription?: string | null
  currencyCode: string
  estimatedLoss: number
  claimedAmount: number
  paidAmount: number
  /** Deductible yang diterapkan pada klaim; kosong berarti 0. */
  deductibleAmount?: number
  adjustmentAmount?: number
  salvageAmount?: number
  adjusterFeeAmount?: number
  statusId?: string
  stageId?: string
  status?: ClaimStatus
  stage?: ClaimStage
  notes?: string | null
  /** Peserta PA grup; wajib bila polisnya punya daftar peserta. */
  participantId?: string | null
  /** Jenis manfaat klaim PA; wajib bersama peserta. */
  paBenefitId?: string | null
  /**
   * Tanggal bayar klaim per asuransi polis, dengan kunci id asuransi (Agus, 20 November 2026).
   * Null menghapus tanggalnya. Asuransi yang tidak dikirim tanggalnya tetap.
   */
  insurerPaidDates?: Record<string, string | null>
}

/** Polis di form klaim beserta keluarganya. */
export interface ClaimPolicyOption extends PolicyFamily {
  id: string
  policyNo: string
  insuredName: string
  insurer: string
  /** Asuransi polis untuk isian tanggal bayar per asuransi. */
  insurers: ClaimInsurerShare[]
  cob: Claim["cob"]
  currency: string
}

export interface ClaimFormOptions {
  /** Polis yang sudah berklaim, untuk form edit. Polis lain dicari lewat `searchClaimPolicies`. */
  policies: ClaimPolicyOption[]
  adjusters: Array<{
    id: string
    name: string
  }>
  /** Jenis manfaat PA aktif dari Master Data. */
  paBenefits: PaBenefitOption[]
}

const claimIncludeRelations = {
  policy: {
    select: {
      id: true,
      policyNo: true,
      insuredName: true,
      cob: { select: { name: true } },
      insurers: {
        include: {
          insurer: { select: { name: true } },
          position: { select: { code: true } },
        },
        orderBy: { sharePct: "desc" },
      },
    },
  },
  status: { select: { code: true, name: true } },
  stage: { select: { code: true, name: true } },
  adjuster: { select: { id: true, name: true } },
  participant: {
    select: {
      id: true,
      name: true,
      sumInsured: true,
      policy: { select: { paBenefitLimits: true } },
    },
  },
  paBenefit: { select: { id: true, code: true, name: true } },
  insurerPayments: { select: { insurerId: true, paidDate: true } },
} satisfies Prisma.ClaimInclude

type PrismaClaimWithRelations = Prisma.ClaimGetPayload<{
  include: typeof claimIncludeRelations
}>

const statusCache = new Map<string, string>()
const stageCache = new Map<string, string>()

async function resolveStatusId(status: ClaimStatus): Promise<string> {
  const cached = statusCache.get(status)
  if (cached) return cached

  const searchNames = status === "Closed" ? ["Closed", "Close"] : [status]
  const record = await prisma.lookupValue.findFirst({
    where: {
      lookupType: "claim_status",
      OR: [
        { name: { in: searchNames, mode: "insensitive" } },
        { code: { in: [status.toLowerCase(), ...searchNames.map((s) => s.toLowerCase())], mode: "insensitive" } },
      ],
    },
  })

  if (record) {
    statusCache.set(status, record.id)
    return record.id
  }

  throw new Error(`Status klaim "${status}" tidak ditemukan di database.`)
}

async function resolveStageId(stage: ClaimStage): Promise<string> {
  const cached = stageCache.get(stage)
  if (cached) return cached

  const record = await prisma.lookupValue.findFirst({
    where: {
      lookupType: "claim_stage",
      OR: [
        { name: { equals: stage, mode: "insensitive" } },
        { code: { equals: stage.toLowerCase(), mode: "insensitive" } },
      ],
    },
  })

  if (record) {
    stageCache.set(stage, record.id)
    return record.id
  }

  throw new Error(`Tahapan klaim "${stage}" tidak ditemukan di database.`)
}

async function resolveAdjusterId(adjusterIdOrName?: string | null): Promise<string | null> {
  if (!adjusterIdOrName?.trim()) return null
  const trimmed = adjusterIdOrName.trim()

  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    const existing = await prisma.adjuster.findUnique({ where: { id: trimmed } })
    if (existing) return existing.id
  }

  const existingByName = await prisma.adjuster.findFirst({
    where: { name: { equals: trimmed, mode: "insensitive" } },
  })
  if (existingByName) return existingByName.id

  const created = await prisma.adjuster.create({
    data: { name: trimmed },
  })
  return created.id
}

/** Asuransi polis klaim, dengan tanggal bayar bagian klaimnya bila sudah dicatat. */
export function insurerShares(
  rows: ReadonlyArray<{
    insurerId: string
    sharePct: Prisma.Decimal
    insurer: { name: string } | null
    position: { code: string | null }
  }>,
  payments: ReadonlyArray<{ insurerId: string; paidDate: Date }> = []
): ClaimInsurerShare[] {
  const paid = new Map(payments.map((p) => [p.insurerId, p.paidDate.toISOString().slice(0, 10)]))
  return rows.map((i) => ({
    insurerId: i.insurerId,
    insurer: i.insurer?.name ?? "",
    sharePct: Number(i.sharePct),
    leader: i.position.code === "leader",
    paidDate: paid.get(i.insurerId) ?? null,
  }))
}

function toClaimRecord(record: PrismaClaimWithRelations): ClaimRecord {
  const leaderInsurer = record.policy?.insurers?.find((i) => i.position.code === "leader")?.insurer?.name
  const firstInsurer = record.policy?.insurers?.[0]?.insurer?.name || ""
  const primaryInsurer = leaderInsurer || firstInsurer

  // Status dicocokkan lewat kode, jadi nama yang diganti di Master Data aman.
  const status = systemValueFromRow(CLAIM_STATUS_CODES, record.status, "Outstanding")

  const rawStage = (record.stage?.name || record.stage?.code || "Tunggu Dokumen") as ClaimStage

  return {
    dbId: record.id,
    id: record.id,
    claimNo: record.claimNo,
    policyId: record.policyId,
    policyNo: record.policy?.policyNo || "",
    insuredName: record.policy?.insuredName || "",
    insurer: primaryInsurer,
    insurers: insurerShares(record.policy?.insurers ?? [], record.insurerPayments),
    cob: normalizeCob(record.policy?.cob?.name),
    currency: record.currencyCode as Claim["currency"],
    lossDate: record.lossDate.toISOString().slice(0, 10),
    reportedDate: record.reportedDate ? record.reportedDate.toISOString().slice(0, 10) : null,
    documentCompleteDate: record.documentCompleteDate ? record.documentCompleteDate.toISOString().slice(0, 10) : null,
    spkDate: record.spkDate ? record.spkDate.toISOString().slice(0, 10) : null,
    lodDate: record.lodDate ? record.lodDate.toISOString().slice(0, 10) : null,
    location: record.location || "",
    lossDescription: record.lossDescription || "",
    assetDescription: record.assetDescription || "",
    estimatedLoss: Number(record.estimatedLoss),
    claimedAmount: Number(record.claimedAmount),
    paidAmount: Number(record.paidAmount),
    deductibleAmount: Number(record.deductibleAmount),
    adjustmentAmount: Number(record.adjustmentAmount),
    salvageAmount: Number(record.salvageAmount),
    adjusterFeeAmount: Number(record.adjusterFeeAmount),
    adjuster: record.adjuster?.name || "",
    status,
    stage: rawStage,
    notes: record.notes || "",
    participantId: record.participantId,
    participantName: record.participant?.name ?? "",
    paBenefitId: record.paBenefitId,
    paBenefitName: record.paBenefit?.name ?? "",
    participantSumInsured: record.participant ? Number(record.participant.sumInsured) : null,
    // Limit dari polis pemilik daftar peserta, sama dengan form klaim.
    benefitLimitPct:
      record.participant && record.paBenefit
        ? (effectivePaBenefitLimits(record.participant.policy.paBenefitLimits)[
            record.paBenefit.code
          ] ?? null)
        : null,
  }
}

/** Status klaim dari baris lookup, dicocokkan lewat kode seperti toClaimRecord. */
function claimStatusOf(row: { code: string | null; name: string } | null | undefined) {
  return systemValueFromRow(CLAIM_STATUS_CODES, row, "Outstanding")
}

/**
 * Tolak perubahan klaim Settled: data, dokumen, dan tindak lanjutnya terkunci (MoM review
 * Phase 1, poin 9). Admin membuka kuncinya lewat unlockSettledClaim.
 */
async function assertClaimUnlocked(claimId: string, db: Prisma.TransactionClient = prisma) {
  const claim = await db.claim.findUnique({
    where: { id: claimId },
    select: { status: { select: { code: true, name: true } } },
  })
  if (!claim) throw new Error("Klaim tidak ditemukan.")
  if (isClaimLocked(claimStatusOf(claim.status))) throw new Error(CLAIM_LOCKED_MESSAGE)
}

/**
 * Semua klaim, atau hanya klaim atas polis satu klien (`clientId`, UUID) dan klaim yang tanggal
 * kejadiannya dalam `lossDate`.
 */
export async function listClaims(
  params: { clientId?: string; lossDate?: { start: string; end: string } } = {}
): Promise<ClaimRecord[]> {
  const { clientId, lossDate } = params
  const records = await prisma.claim.findMany({
    where: {
      ...(clientId ? { policy: { clientId } } : {}),
      ...(lossDate
        ? { lossDate: { gte: new Date(lossDate.start), lte: new Date(lossDate.end) } }
        : {}),
    },
    include: claimIncludeRelations,
    orderBy: { lossDate: "desc" },
  })

  return records.map(toClaimRecord)
}

export async function getClaimById(id: string): Promise<ClaimRecord | null> {
  const record = await prisma.claim.findUnique({
    where: { id },
    include: claimIncludeRelations,
  })

  return record ? toClaimRecord(record) : null
}

export async function getClaimByNo(claimNo: string): Promise<ClaimRecord | null> {
  const record = await prisma.claim.findUnique({
    where: { claimNo },
    include: claimIncludeRelations,
  })

  return record ? toClaimRecord(record) : null
}

const claimPolicyInclude = {
  cob: { select: { name: true } },
  policyType: { select: { code: true, name: true } },
  insurers: {
    include: {
      insurer: { select: { name: true } },
      position: { select: { code: true } },
    },
    orderBy: { sharePct: "desc" },
  },
} satisfies Prisma.PolicyInclude

const claimPolicyOrder: Prisma.PolicyOrderByWithRelationInput[] = [
  { createdAt: "desc" },
  { policyNo: "asc" },
]

/** Pilihan polis beserta jumlah endorsement dan status batal polis induknya. */
async function claimPolicyOptions(
  rows: Prisma.PolicyGetPayload<{ include: typeof claimPolicyInclude }>[]
): Promise<ClaimPolicyOption[]> {
  const rootIds = await Promise.all(
    rows.map((p) =>
      p.parentPolicyId && isPolicyChange(systemValueFromRow(POLICY_TYPE_CODES, p.policyType, "Baru"))
        ? rosterPolicyId(prisma, p.id)
        : p.id
    )
  )
  const families = policyFamilies([
    ...[...new Set(rootIds)].map((id) => ({ id, type: "Baru" as const, parentPolicyId: null })),
    ...(await listPolicyChanges(rootIds)),
  ])
  return rows.map((p) => {
    const leader = p.insurers.find((i) => i.position.code === "leader")?.insurer.name
    const first = p.insurers[0]?.insurer.name || ""
    return {
      id: p.id,
      policyNo: p.policyNo,
      insuredName: p.insuredName,
      insurer: leader || first,
      insurers: insurerShares(p.insurers),
      cob: normalizeCob(p.cob.name),
      currency: p.currencyCode,
      ...(families.get(p.id) ?? { rootId: p.id, endorsements: 0, cancelled: false }),
    }
  })
}

/**
 * Polis untuk klaim baru, terbaru dicatat lebih dulu: polis induk saja, karena klaim dicatat ke polis
 * dan endorsement serta pembatalannya digabung ke sana (Agus, 13 November 2026). Perubahan yang polis
 * induknya belum ada di sistem berdiri sendiri.
 */
export async function searchClaimPolicies(
  query: string
): Promise<{ policies: ClaimPolicyOption[]; more: boolean }> {
  const change = { code: { in: [POLICY_TYPE_CODES.Endorsement, POLICY_TYPE_CODES.Cancellation] } }
  const rows = await prisma.policy.findMany({
    where: {
      AND: [
        { OR: [{ parentPolicyId: null }, { NOT: { policyType: change } }] },
        query.trim() ? policyTextWhere(query) : {},
      ],
    },
    include: claimPolicyInclude,
    orderBy: claimPolicyOrder,
    take: POLICY_OPTION_LIMIT + 1,
  })
  return {
    policies: await claimPolicyOptions(rows.slice(0, POLICY_OPTION_LIMIT)),
    more: rows.length > POLICY_OPTION_LIMIT,
  }
}

export async function listClaimFormOptions(): Promise<ClaimFormOptions> {
  const [policies, adjusters, paBenefits] = await Promise.all([
    prisma.policy
      .findMany({
        where: { claims: { some: {} } },
        include: claimPolicyInclude,
        orderBy: claimPolicyOrder,
      })
      .then(claimPolicyOptions),
    prisma.adjuster.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.lookupValue.findMany({
      where: { lookupType: "pa_benefit", isActive: true },
      select: { id: true, code: true, name: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
  ])

  return { policies, adjusters, paBenefits }
}

/**
 * Info polis untuk form dan detail klaim: status premi, deductible slip asal, dan berkas polis
 * terakhir (LCH, 10 November 2026). Semuanya milik polis induk (13 November 2026).
 */
export interface ClaimPolicyInfo {
  /** "YYYY-MM-DD"; kosong berarti premi belum dibayar. */
  premiumPaidDate: string | null
  /** Polis dibuat dari placing slip, jadi deductible-nya tercatat. */
  fromSlip: boolean
  deductibleIntro: string | null
  deductibles: DeductibleGroupText[]
  /**
   * Deductible dari endorsement slip yang sudah tercatat, urut tanggal
   * efektif. Form klaim memakai yang berlaku pada tanggal kejadian.
   */
  deductibleChanges: PolicyChangeTerms[]
  /** Pembatalan polis, untuk peringatan bila tanggal kejadian sesudahnya. */
  cancellation: { policyNo: string; effectiveDate: string } | null
  /**
   * Berkas Polis polis induk beserta endorsement dan pembatalannya, sudah
   * tampil saat polis dipilih di form klaim (Agus, 13 November 2026).
   */
  policyFiles: ClaimPolicyFile[]
  /** Premi dan klaim per tahun polis untuk loss ratio (MoM review Phase 1, poin 13). */
  lossRatio: LossRatioData
}

const policyLinkSelect = {
  id: true,
  parentPolicyId: true,
  policyType: { select: { code: true, name: true } },
} satisfies Prisma.PolicySelect

/** Endorsement, pembatalan, dan deklarasi masuk tahun polis induknya. */
function followsParentYear(row: Prisma.PolicyGetPayload<{ select: typeof policyLinkSelect }>) {
  const type = systemValueFromRow(POLICY_TYPE_CODES, row.policyType, "Baru")
  return Boolean(row.parentPolicyId) && (isPolicyChange(type) || type === "Deklarasi")
}

/**
 * Premi dan klaim per tahun polis untuk loss ratio (MoM review Phase 1, poin 13; sheet
 * Perhitungan LOSS RATIO dari Team LCH). Tahun polisnya rantai renewal polis klaim, sebelum
 * dan sesudahnya. Tiap tahun berisi polis Baru/Renewal, endorsement, pembatalan, dan deklarasinya.
 */
async function lossRatioData(policyId: string): Promise<LossRatioData> {
  // Naik ke polis tahun pertama: lewati perubahan dan deklarasi, lalu ikuti renewal ke induknya.
  let currentRoot: string | null = null
  let firstRoot: string | null = null
  const visited = new Set<string>()
  let id: string | null = policyId
  while (id && !visited.has(id) && visited.size < 100) {
    visited.add(id)
    const row: Prisma.PolicyGetPayload<{ select: typeof policyLinkSelect }> | null =
      await prisma.policy.findUnique({ where: { id }, select: policyLinkSelect })
    if (!row) break
    if (!followsParentYear(row)) {
      currentRoot ??= row.id
      firstRoot = row.id
      const type = systemValueFromRow(POLICY_TYPE_CODES, row.policyType, "Baru")
      if (type !== "Renewal") break
    }
    id = row.parentPolicyId
  }
  if (!currentRoot || !firstRoot) return { currentPolicyId: policyId, years: [] }

  // Turun dari tahun pertama: renewal membuka tahun baru, sisanya ikut tahun induknya.
  const yearOf = new Map<string, string>([[firstRoot, firstRoot]])
  let frontier = [firstRoot]
  for (let depth = 0; depth < 100 && frontier.length; depth++) {
    const children = await prisma.policy.findMany({
      where: { parentPolicyId: { in: frontier } },
      select: policyLinkSelect,
    })
    frontier = []
    for (const child of children) {
      const parentYear = child.parentPolicyId ? yearOf.get(child.parentPolicyId) : undefined
      if (yearOf.has(child.id) || !parentYear) continue
      yearOf.set(child.id, followsParentYear(child) ? parentYear : child.id)
      frontier.push(child.id)
    }
  }
  if (!yearOf.has(currentRoot)) yearOf.set(currentRoot, currentRoot)

  const ids = [...yearOf.keys()]
  const [policies, claims] = await Promise.all([
    prisma.policy.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        policyNo: true,
        inceptionDate: true,
        expiryDate: true,
        premium: true,
        discountAmount: true,
        brokeragePct: true,
        additionalFee: true,
        currencyCode: true,
        exchangeRate: true,
      },
    }),
    prisma.claim.findMany({
      where: { policyId: { in: ids } },
      select: {
        id: true,
        policyId: true,
        estimatedLoss: true,
        paidAmount: true,
        adjusterFeeAmount: true,
        salvageAmount: true,
        currencyCode: true,
        status: { select: { code: true, name: true } },
      },
    }),
  ])
  const isoDate = (d: Date) => d.toISOString().slice(0, 10)
  const roots = policies
    .filter((p) => yearOf.get(p.id) === p.id)
    .sort(
      (a, b) =>
        a.inceptionDate.getTime() - b.inceptionDate.getTime() ||
        a.policyNo.localeCompare(b.policyNo)
    )
  return {
    currentPolicyId: currentRoot,
    years: roots.map((root) => ({
      policyId: root.id,
      policyNo: root.policyNo,
      inceptionDate: isoDate(root.inceptionDate),
      expiryDate: isoDate(root.expiryDate),
      policies: policies
        .filter((p) => yearOf.get(p.id) === root.id)
        .map((p) => ({
          premium: Number(p.premium),
          discountAmount: Number(p.discountAmount),
          brokeragePct: Number(p.brokeragePct),
          additionalFee: Number(p.additionalFee),
          currency: p.currencyCode,
          exchangeRate: p.exchangeRate == null ? null : Number(p.exchangeRate),
        })),
      claims: claims
        .filter((c) => c.policyId && yearOf.get(c.policyId) === root.id)
        .map((c) => ({
          id: c.id,
          status: claimStatusOf(c.status),
          estimatedLoss: Number(c.estimatedLoss),
          paidAmount: Number(c.paidAmount),
          adjusterFeeAmount: Number(c.adjusterFeeAmount),
          salvageAmount: Number(c.salvageAmount),
          currency: c.currencyCode,
        })),
    })),
  }
}

const familySelect = {
  id: true,
  policyNo: true,
  endorsementSeq: true,
  inceptionDate: true,
  premiumPaidDate: true,
  placingSlipId: true,
  slipPart: true,
  policyType: { select: { code: true, name: true } },
  files: {
    where: { kind: "Policy" },
    orderBy: { version: "desc" },
    take: 1,
    select: { fileName: true, filePath: true, version: true },
  },
} satisfies Prisma.PolicySelect

type FamilyPolicy = Prisma.PolicyGetPayload<{ select: typeof familySelect }>

/**
 * Polis induk beserta endorsement dan pembatalannya, termasuk endorsement atas
 * endorsement dari Policy Database. Renewal tidak ikut karena berdiri sendiri.
 */
async function policyFamily(rootId: string): Promise<FamilyPolicy[]> {
  const family = await prisma.policy.findMany({ where: { id: rootId }, select: familySelect })
  const seen = new Set(family.map((p) => p.id))
  let parents = [rootId]
  for (let depth = 0; depth < 20 && parents.length; depth++) {
    const children = (
      await prisma.policy.findMany({
        where: { parentPolicyId: { in: parents } },
        select: familySelect,
      })
    ).filter(
      (p) =>
        !seen.has(p.id) &&
        isPolicyChange(systemValueFromRow(POLICY_TYPE_CODES, p.policyType, "Baru"))
    )
    children.forEach((p) => seen.add(p.id))
    family.push(...children)
    parents = children.map((p) => p.id)
  }
  return family
}

export async function getClaimPolicyInfo(policyId: string): Promise<ClaimPolicyInfo | null> {
  const exists = await prisma.policy.findUnique({ where: { id: policyId }, select: { id: true } })
  if (!exists) return null

  const rootId = await rosterPolicyId(prisma, policyId)
  const family = await policyFamily(rootId)
  const root = family.find((p) => p.id === rootId)
  if (!root) return null

  const typed = family.map((p) => ({
    ...p,
    type: systemValueFromRow(POLICY_TYPE_CODES, p.policyType, "Baru"),
    effectiveDate: p.inceptionDate.toISOString().slice(0, 10),
  }))
  const policyFiles = policyFamilyFiles(
    typed.map((r) => {
      const file = r.files[0]
      const url = file ? storedFileUrl(file.filePath) : undefined
      return {
        id: r.id,
        policyNo: r.policyNo,
        type: r.type,
        endorsementSeq: r.endorsementSeq,
        inceptionDate: r.effectiveDate,
        file: file && url ? { url, fileName: file.fileName, version: file.version } : null,
      }
    }),
    rootId,
    policyId
  )
  const labelOf = new Map(policyFiles.map((f) => [f.policyId, f.label]))

  const slip = root.placingSlipId ? await getPlacingSlipById(root.placingSlipId) : null
  // Slip PAR + EQVET terbit sebagai dua polis; deductible ikut bagian polisnya.
  const part = root.slipPart === "PAR" || root.slipPart === "EQVET" ? root.slipPart : null

  const deductibleChanges: PolicyChangeTerms[] = []
  const endorsements = typed
    .filter((r) => r.type === "Endorsement" && r.placingSlipId)
    .sort(
      (a, b) =>
        a.effectiveDate.localeCompare(b.effectiveDate) ||
        (a.endorsementSeq ?? 0) - (b.endorsementSeq ?? 0)
    )
  for (const r of endorsements) {
    const es = r.placingSlipId ? await getPlacingSlipById(r.placingSlipId) : null
    if (!es) continue
    deductibleChanges.push({
      policyId: r.id,
      label: labelOf.get(r.id) ?? "Endorsement",
      policyNo: r.policyNo,
      effectiveDate: r.effectiveDate,
      deductibleIntro: es.deductibleIntro?.trim() || null,
      deductibles: deductibleGroups(es, part),
    })
  }
  const cancellation =
    typed
      .filter((r) => r.type === "Cancellation")
      .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))[0] ?? null

  return {
    premiumPaidDate: root.premiumPaidDate
      ? root.premiumPaidDate.toISOString().slice(0, 10)
      : null,
    fromSlip: slip !== null,
    deductibleIntro: slip?.deductibleIntro?.trim() || null,
    deductibles: slip ? deductibleGroups(slip, part) : [],
    deductibleChanges,
    cancellation: cancellation
      ? { policyNo: cancellation.policyNo, effectiveDate: cancellation.effectiveDate }
      : null,
    policyFiles,
    lossRatio: await lossRatioData(policyId),
  }
}

/**
 * Singkatan {COVER} untuk nomor klaim. Polis lama belum punya cover type,
 * jadi label type of cover di form polis dipakai sebagai cadangan.
 */
async function policyCoverCode(tx: Prisma.TransactionClient, policyId: string) {
  const policy = await tx.policy.findUnique({
    where: { id: policyId },
    select: {
      typeOfCover: true,
      cob: { select: { name: true } },
      coverType: { select: { abbreviation: true } },
    },
  })
  if (!policy) throw new Error("Polis tidak ditemukan.")
  return (
    policy.coverType?.abbreviation ??
    coverCodeFor(normalizeCob(policy.cob.name), policy.typeOfCover ?? "")
  )
}

/** Batas percobaan saat nomor otomatis ternyata sudah dipakai klaim lain. */
const CLAIM_NO_ATTEMPTS = 50

/**
 * Nomor klaim berurutan per COB, yaitu per kode cover di nomornya: CLM-LCH001/MV/XI/2026,
 * CLM-LCH002/MV/XI/2026, dan CLM-LCH001/PAR/XI/2026 untuk PAR (Team LCH, 19 November 2026).
 * Nomor yang sudah dipakai, misalnya diketik manual, dilewati.
 */
async function nextClaimNo(tx: Prisma.TransactionClient, policyId: string) {
  const coverCode = await policyCoverCode(tx, policyId)
  for (let i = 0; i < CLAIM_NO_ATTEMPTS; i++) {
    const claimNo = await nextDocumentNumber(tx, { code: "CLM", coverCode, perCover: true })
    const taken = await tx.claim.findUnique({ where: { claimNo }, select: { id: true } })
    if (!taken) return claimNo
  }
  throw new Error("Nomor klaim otomatis sudah terpakai. Isi Nomor Klaim secara manual.")
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10)

/**
 * Peserta klaim PA grup wajib bila daftar peserta polis terisi, harus ada di daftar itu, dan
 * dijamin pada tanggal kejadian; polis tanpa daftar tidak menyimpan peserta (Harry, 6 November 2026).
 */
async function checkedPaClaim(
  tx: Prisma.TransactionClient,
  input: Pick<ClaimInput, "policyId" | "participantId" | "lossDate" | "paBenefitId">
): Promise<{ participantId: string | null; paBenefitId: string | null }> {
  const ownerId = await rosterPolicyId(tx, input.policyId)
  const rosterSize = await tx.policyParticipant.count({ where: { policyId: ownerId } })
  if (!rosterSize) {
    if (input.participantId) throw new Error("Polis ini tidak punya daftar peserta.")
    return { participantId: null, paBenefitId: null }
  }
  if (!input.participantId) throw new Error("Pilih peserta yang mengalami kejadian.")
  // Jenis manfaat menentukan limit untuk peringatan nilai klaim (Harry, 7 November 2026).
  if (!input.paBenefitId) throw new Error("Pilih jenis manfaat klaim.")
  const benefit = await tx.lookupValue.findFirst({
    where: { id: input.paBenefitId, lookupType: "pa_benefit" },
    select: { id: true },
  })
  if (!benefit) throw new Error("Jenis manfaat klaim tidak valid.")
  const participant = await tx.policyParticipant.findUnique({
    where: { id: input.participantId },
    select: { id: true, name: true, policyId: true, startDate: true, endDate: true },
  })
  if (!participant || participant.policyId !== ownerId) {
    throw new Error("Peserta tidak ada di daftar peserta polis ini.")
  }
  const startDate = isoDay(participant.startDate)
  const endDate = participant.endDate ? isoDay(participant.endDate) : null
  if (!participantActiveOn({ startDate, endDate }, input.lossDate)) {
    throw new Error(
      `${participant.name} tidak dijamin pada tanggal kejadian: dijamin mulai ${dateShort(startDate)}${
        endDate ? ` dan berhenti ${dateShort(endDate)}` : ""
      }.`
    )
  }
  return { participantId: participant.id, paBenefitId: benefit.id }
}

/**
 * Simpan tanggal bayar klaim per asuransi polis klaim (Agus, 20 November 2026), lalu kembalikan
 * semua tanggal bayar klaim itu. Tanggal asuransi yang sudah tidak ada di polis ikut dihapus.
 */
async function saveInsurerPaidDates(
  tx: Prisma.TransactionClient,
  claim: { id: string; policyId: string; lossDate: string },
  dates: ClaimInput["insurerPaidDates"]
) {
  const insurers = await tx.policyInsurer.findMany({
    where: { policyId: claim.policyId },
    select: { insurerId: true, insurer: { select: { name: true } } },
  })
  await tx.claimInsurerPayment.deleteMany({
    where: { claimId: claim.id, insurerId: { notIn: insurers.map((i) => i.insurerId) } },
  })
  for (const { insurerId, insurer } of insurers) {
    const paidDate = dates?.[insurerId]
    if (paidDate === undefined) continue
    if (!paidDate) {
      await tx.claimInsurerPayment.deleteMany({ where: { claimId: claim.id, insurerId } })
      continue
    }
    if (paidDate < claim.lossDate) {
      throw new Error(`Tanggal bayar ${insurer.name} tidak boleh mendahului tanggal kejadian.`)
    }
    await tx.claimInsurerPayment.upsert({
      where: { claimId_insurerId: { claimId: claim.id, insurerId } },
      create: { claimId: claim.id, insurerId, paidDate: new Date(paidDate) },
      update: { paidDate: new Date(paidDate) },
    })
  }
  return tx.claimInsurerPayment.findMany({
    where: { claimId: claim.id },
    select: { insurerId: true, paidDate: true },
  })
}

/** Tanggal bayar per asuransi untuk Audit Trail, satu baris per asuransi yang sudah membayar. */
function insurerPaidDatesAudit(claim: Pick<Claim, "insurers">) {
  return (claim.insurers ?? [])
    .filter((i) => i.paidDate)
    .map((i) => `${i.insurer}: ${dateShort(i.paidDate!)}`)
}

export async function createClaim(
  input: ClaimInput,
  userId: string
): Promise<ClaimRecord> {
  return prisma.$transaction(async (tx) => {
    // Klaim dicatat ke polis induk (13 November 2026). Form yang dibuka
    // sebelum pilihan polis digabung masih bisa mengirim endorsement.
    const policyId = await rosterPolicyId(tx, input.policyId)
    const claimNo = input.claimNo?.trim() || (await nextClaimNo(tx, policyId))

    const { participantId, paBenefitId } = await checkedPaClaim(tx, { ...input, policyId })
    const [statusId, stageId, adjusterId] = await Promise.all([
      input.status ? resolveStatusId(input.status) : (input.statusId ? Promise.resolve(input.statusId) : resolveStatusId("Outstanding")),
      input.stage ? resolveStageId(input.stage) : (input.stageId ? Promise.resolve(input.stageId) : resolveStageId("Tunggu Dokumen")),
      resolveAdjusterId(input.adjusterId || input.adjuster),
    ])

    const record = await tx.claim.create({
      data: {
        claimNo,
        policyId,
        adjusterId,
        lossDate: new Date(input.lossDate),
        reportedDate: input.reportedDate ? new Date(input.reportedDate) : null,
        documentCompleteDate: input.documentCompleteDate ? new Date(input.documentCompleteDate) : null,
        spkDate: input.spkDate ? new Date(input.spkDate) : null,
        lodDate: input.lodDate ? new Date(input.lodDate) : null,
        location: input.location?.trim() || null,
        lossDescription: input.lossDescription?.trim() || null,
        assetDescription: input.assetDescription?.trim() || null,
        currencyCode: input.currencyCode,
        estimatedLoss: input.estimatedLoss,
        claimedAmount: input.claimedAmount,
        paidAmount: input.paidAmount,
        deductibleAmount: input.deductibleAmount ?? 0,
        adjustmentAmount: input.adjustmentAmount ?? 0,
        salvageAmount: input.salvageAmount ?? 0,
        adjusterFeeAmount: input.adjusterFeeAmount ?? 0,
        statusId,
        stageId,
        notes: input.notes?.trim() || null,
        participantId,
        paBenefitId,
      },
      include: claimIncludeRelations,
    })
    const insurerPayments = await saveInsurerPaidDates(
      tx,
      { id: record.id, policyId, lossDate: input.lossDate },
      input.insurerPaidDates
    )
    const saved = toClaimRecord({ ...record, insurerPayments })

    await recordAudit(tx, {
      userId,
      entity: "claims",
      entityId: record.id,
      action: "Create",
      before: null,
      after: {
        claimNo: record.claimNo,
        policyId: record.policyId,
        statusId: record.statusId,
        stageId: record.stageId,
        participantId: record.participantId,
        paBenefitId: record.paBenefitId,
        insurerPaidDates: insurerPaidDatesAudit(saved),
      },
    })

    return saved
  })
}

export async function updateClaim(
  id: string,
  input: ClaimInput,
  userId: string
): Promise<ClaimRecord> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.claim.findUnique({
      where: { id },
      include: claimIncludeRelations,
    })
    if (!existing) {
      throw new Error("Klaim tidak ditemukan.")
    }
    if (isClaimLocked(claimStatusOf(existing.status))) {
      throw new Error(CLAIM_LOCKED_MESSAGE)
    }

    const { participantId, paBenefitId } = await checkedPaClaim(tx, input)
    const [statusId, stageId, adjusterId] = await Promise.all([
      input.status ? resolveStatusId(input.status) : (input.statusId ? Promise.resolve(input.statusId) : Promise.resolve(existing.statusId)),
      input.stage ? resolveStageId(input.stage) : (input.stageId ? Promise.resolve(input.stageId) : Promise.resolve(existing.stageId)),
      resolveAdjusterId(input.adjusterId || input.adjuster),
    ])

    const record = await tx.claim.update({
      where: { id },
      data: {
        claimNo: input.claimNo?.trim() || existing.claimNo,
        policyId: input.policyId,
        adjusterId,
        lossDate: new Date(input.lossDate),
        reportedDate: input.reportedDate ? new Date(input.reportedDate) : null,
        documentCompleteDate: input.documentCompleteDate ? new Date(input.documentCompleteDate) : null,
        spkDate: input.spkDate ? new Date(input.spkDate) : null,
        lodDate: input.lodDate ? new Date(input.lodDate) : null,
        location: input.location?.trim() || null,
        lossDescription: input.lossDescription?.trim() || null,
        assetDescription: input.assetDescription?.trim() || null,
        currencyCode: input.currencyCode,
        estimatedLoss: input.estimatedLoss,
        claimedAmount: input.claimedAmount,
        paidAmount: input.paidAmount,
        deductibleAmount: input.deductibleAmount ?? 0,
        adjustmentAmount: input.adjustmentAmount ?? 0,
        salvageAmount: input.salvageAmount ?? 0,
        adjusterFeeAmount: input.adjusterFeeAmount ?? 0,
        statusId,
        stageId,
        notes: input.notes !== undefined ? (input.notes?.trim() || null) : existing.notes,
        participantId,
        paBenefitId,
      },
      include: claimIncludeRelations,
    })
    const insurerPayments = await saveInsurerPaidDates(
      tx,
      { id, policyId: record.policyId, lossDate: input.lossDate },
      input.insurerPaidDates
    )
    const saved = toClaimRecord({ ...record, insurerPayments })

    await recordAudit(tx, {
      userId,
      entity: "claims",
      entityId: id,
      action: "Update",
      before: {
        claimNo: existing.claimNo,
        policyId: existing.policyId,
        statusId: existing.statusId,
        stageId: existing.stageId,
        estimatedLoss: Number(existing.estimatedLoss),
        claimedAmount: Number(existing.claimedAmount),
        paidAmount: Number(existing.paidAmount),
        deductibleAmount: Number(existing.deductibleAmount),
        adjustmentAmount: Number(existing.adjustmentAmount),
        salvageAmount: Number(existing.salvageAmount),
        adjusterFeeAmount: Number(existing.adjusterFeeAmount),
        participantId: existing.participantId,
        paBenefitId: existing.paBenefitId,
        insurerPaidDates: insurerPaidDatesAudit(toClaimRecord(existing)),
      },
      after: {
        claimNo: record.claimNo,
        policyId: record.policyId,
        statusId: record.statusId,
        stageId: record.stageId,
        estimatedLoss: Number(record.estimatedLoss),
        claimedAmount: Number(record.claimedAmount),
        paidAmount: Number(record.paidAmount),
        deductibleAmount: Number(record.deductibleAmount),
        adjustmentAmount: Number(record.adjustmentAmount),
        salvageAmount: Number(record.salvageAmount),
        adjusterFeeAmount: Number(record.adjusterFeeAmount),
        participantId: record.participantId,
        paBenefitId: record.paBenefitId,
        insurerPaidDates: insurerPaidDatesAudit(saved),
      },
    })

    return saved
  })
}

export async function updateClaimStatus(
  id: string,
  status: ClaimStatus,
  userId: string
): Promise<ClaimRecord> {
  const existing = await prisma.claim.findUnique({ where: { id } })
  if (!existing) {
    throw new Error("Klaim tidak ditemukan.")
  }
  await assertClaimUnlocked(id)

  const statusId = await resolveStatusId(status)

  const record = await prisma.claim.update({
    where: { id },
    data: {
      statusId,
    },
    include: claimIncludeRelations,
  })

  await recordAudit(prisma, {
    userId,
    entity: "claims",
    entityId: id,
    action: "Update",
    before: { statusId: existing.statusId },
    after: { statusId: record.statusId },
  })

  return toClaimRecord(record)
}

export async function deleteClaim(id: string, userId: string): Promise<void> {
  const existing = await prisma.claim.findUnique({ where: { id } })
  if (!existing) {
    throw new Error("Klaim tidak ditemukan.")
  }
  await assertClaimUnlocked(id)

  const paymentCount = await prisma.payment.count({ where: { claimId: id } })
  if (paymentCount > 0) {
    throw new Error("Klaim sudah memiliki catatan pembayaran dan tidak dapat dihapus.")
  }

  // Documents cascade with the claim, but their stored files do not.
  await prisma.$transaction(async (tx) => {
    const docs = await tx.claimDocument.findMany({
      where: { claimId: id },
      select: { filePath: true },
    })
    await tx.claim.delete({ where: { id } })
    await deleteStoredFiles(tx, docs.map((d) => d.filePath))
  })

  await recordAudit(prisma, {
    userId,
    entity: "claims",
    entityId: id,
    action: "Delete",
    before: {
      claimNo: existing.claimNo,
    },
    after: null,
  })
}

/**
 * Buka kunci klaim Settled oleh Admin bila ada salah input (MoM review Phase 1, poin 9). Status
 * pindah ke status pilihan supaya data bisa diperbaiki, dan alasannya tercatat di Audit Trail.
 * Setelah diperbaiki, ubah status ke Settled lagi untuk mengunci.
 */
export async function unlockSettledClaim(
  id: string,
  input: { status: ClaimStatus; reason: string },
  userId: string
): Promise<ClaimRecord> {
  const reason = input.reason.trim()
  if (isClaimLocked(input.status)) throw new Error("Pilih status selain Settled.")
  if (!reason) throw new Error("Alasan membuka kunci wajib diisi.")
  const statusId = await resolveStatusId(input.status)
  return prisma.$transaction(async (tx) => {
    const existing = await tx.claim.findUnique({ where: { id }, include: claimIncludeRelations })
    if (!existing) throw new Error("Klaim tidak ditemukan.")
    if (!isClaimLocked(claimStatusOf(existing.status))) {
      throw new Error("Klaim ini tidak berstatus Settled, jadi tidak terkunci.")
    }
    const record = await tx.claim.update({
      where: { id },
      data: { statusId },
      include: claimIncludeRelations,
    })
    await recordAudit(tx, {
      userId,
      entity: "claims",
      entityId: id,
      action: "Update",
      before: { statusId: existing.statusId, settledUnlockReason: "" },
      after: { statusId: record.statusId, settledUnlockReason: reason },
    })
    return toClaimRecord(record)
  })
}

export async function seedInitialClaimsIfEmpty(): Promise<number> {
  if (!shouldSeedMockData()) return 0
  const count = await prisma.claim.count()
  if (count > 0) return 0

  const standardAdjusters = [
    "Internal LCH",
    "PT Radita Hutama Internusa",
    "PT Cunningham Lindsey Indonesia",
    "PT McLarens Indonesia",
    "PT Crawford & Company Indonesia",
  ]
  for (const name of standardAdjusters) {
    const existing = await prisma.adjuster.findFirst({
      where: { name: { equals: name, mode: "insensitive" } },
    })
    if (!existing) {
      await prisma.adjuster.create({ data: { name } })
    }
  }

  const adjusters = await prisma.adjuster.findMany()
  const adjusterMap = new Map(adjusters.map((a) => [a.name.toLowerCase(), a.id]))

  const policies = await prisma.policy.findMany({
    select: { id: true, policyNo: true, currencyCode: true },
  })
  if (policies.length === 0) return 0

  const policyMap = new Map(policies.map((p) => [p.policyNo, p]))
  const fallbackPolicy = policies[0]

  const seedItems = [
    {
      claimNo: "CLM/2026/08/0031",
      policyNo: "PAR/2025/JKT/0871",
      lossDate: "2026-08-04",
      reportedDate: "2026-08-05",
      documentCompleteDate: "2026-08-12",
      spkDate: null,
      location: "Grand Sentosa Mall — Lantai B1, area food court",
      lossDescription:
        "Kebocoran pipa sprinkler pada plafon area food court menyebabkan kerusakan pada plafon, lantai vinyl, dan peralatan tenant.",
      assetDescription:
        "Plafon gypsum 340 m², lantai vinyl 210 m², 4 unit chiller display tenant",
      estimatedLoss: 620_000_000,
      claimedAmount: 585_000_000,
      paidAmount: 0,
      adjuster: "PT Radita Hutama Internusa",
      status: "Outstanding" as ClaimStatus,
      stage: "Proses Adjuster" as ClaimStage,
      notes: "Adjuster sudah survei 08/08. Menunggu laporan preliminary.",
    },
    {
      claimNo: "CLM/2026/07/0028",
      policyNo: "MV/FLT/2026/0088",
      lossDate: "2026-07-19",
      reportedDate: "2026-07-19",
      documentCompleteDate: "2026-07-24",
      spkDate: "2026-07-29",
      location: "Jl. Tol Jakarta–Cikampek Km 37, Bekasi",
      lossDescription:
        "Tabrakan beruntun melibatkan 2 unit Colt Diesel. Kerusakan pada bagian depan kendaraan dan kabin.",
      assetDescription:
        "Mitsubishi Colt Diesel FE 74 HD — B 9214 TYU dan B 9377 TYU",
      estimatedLoss: 285_000_000,
      claimedAmount: 271_400_000,
      paidAmount: 264_900_000,
      adjuster: "Internal LCH",
      status: "Settled" as ClaimStatus,
      stage: "SPK / SPGR terbit" as ClaimStage,
      notes:
        "Dibayar 12/08/2026 setelah dikurangi own risk 2 × IDR 500.000 dan penyesuaian harga part.",
    },
    {
      claimNo: "CLM/2026/08/0033",
      policyNo: "IAR/2025/SBY/0233",
      lossDate: "2026-08-11",
      reportedDate: "2026-08-12",
      documentCompleteDate: null,
      spkDate: null,
      location:
        "Kawasan Industri Rungkut Blok F-12, Surabaya — ruang panel produksi line 2",
      lossDescription:
        "Korsleting pada panel distribusi utama line 2 menyebabkan kebakaran terbatas dan kerusakan pada motor listrik serta conveyor.",
      assetDescription:
        "Panel distribusi 400A, 6 unit motor listrik, conveyor belt 24 m",
      estimatedLoss: 480_000_000,
      claimedAmount: 0,
      paidAmount: 0,
      adjuster: "PT Cunningham Lindsey Indonesia",
      status: "Outstanding" as ClaimStatus,
      stage: "Dokumen Belum Lengkap" as ClaimStage,
      notes:
        "Menunggu kelengkapan dokumen: berita acara, foto kerusakan, dan estimasi perbaikan dari vendor.",
    },
    {
      claimNo: "CLM/2026/06/0022",
      policyNo: "MC/OC/2025/0142",
      lossDate: "2026-06-08",
      reportedDate: "2026-06-10",
      documentCompleteDate: "2026-06-21",
      spkDate: "2026-06-27",
      location: "Pelabuhan Tanjung Priok — container yard blok C",
      lossDescription:
        "Container terjatuh saat proses bongkar. 3 pallet komponen elektronik mengalami kerusakan fisik total.",
      assetDescription:
        "3 pallet komponen elektronik — invoice INV/MLN/2026/0431",
      estimatedLoss: 38_500,
      claimedAmount: 38_500,
      paidAmount: 36_200,
      adjuster: "PT McLarens Indonesia",
      status: "Settled" as ClaimStatus,
      stage: "SPK / SPGR terbit" as ClaimStage,
      notes:
        "Pembayaran final disetujui setelah dipotong deductible USD 2.300. Settlement letter sudah dikirim ke klien.",
    },
    {
      claimNo: "CLM/2026/07/0030",
      policyNo: "CAR/2026/JTG/0019",
      lossDate: "2026-07-28",
      reportedDate: "2026-07-30",
      documentCompleteDate: "2026-08-08",
      spkDate: null,
      location:
        "Proyek Tol Semarang–Demak Seksi 2, Sta 14+200 — area pekerjaan abutment jembatan",
      lossDescription:
        "Hujan deras berkepanjangan memicu longsor lereng galian abutment jembatan. Scaffolding dan bekisting roboh tertimbun tanah.",
      assetDescription:
        "Pekerjaan tanah galian, perancah scaffolding 120 set, bekisting beton pier head",
      estimatedLoss: 350_000_000,
      claimedAmount: 312_000_000,
      paidAmount: 0,
      adjuster: "PT Radita Hutama Internusa",
      status: "Outstanding" as ClaimStatus,
      stage: "Proses Adjuster" as ClaimStage,
      notes:
        "Interim report adjuster diterima 10/08. Menunggu verifikasi kuantitas material dari konsultan pengawas proyek.",
    },
  ]

  let createdCount = 0
  for (const item of seedItems) {
    const matchedPolicy = policyMap.get(item.policyNo) || fallbackPolicy
    const [statusId, stageId] = await Promise.all([
      resolveStatusId(item.status),
      resolveStageId(item.stage),
    ])
    const adjusterId = adjusterMap.get(item.adjuster.toLowerCase()) || null

    await prisma.claim.create({
      data: {
        claimNo: item.claimNo,
        policyId: matchedPolicy.id,
        adjusterId,
        lossDate: new Date(item.lossDate),
        reportedDate: item.reportedDate ? new Date(item.reportedDate) : null,
        documentCompleteDate: item.documentCompleteDate ? new Date(item.documentCompleteDate) : null,
        spkDate: item.spkDate ? new Date(item.spkDate) : null,
        location: item.location,
        lossDescription: item.lossDescription,
        assetDescription: item.assetDescription,
        currencyCode: matchedPolicy.currencyCode || "IDR",
        estimatedLoss: item.estimatedLoss,
        claimedAmount: item.claimedAmount,
        paidAmount: item.paidAmount,
        statusId,
        stageId,
        notes: item.notes,
      },
    })
    createdCount++
  }

  return createdCount
}

export async function resolveClaimId(idOrNo: string): Promise<string | null> {
  if (!idOrNo || !idOrNo.trim()) return null
  const trimmed = idOrNo.trim()
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    const exists = await prisma.claim.findUnique({
      where: { id: trimmed },
      select: { id: true },
    })
    if (exists) return exists.id
  }

  const byNo = await prisma.claim.findUnique({
    where: { claimNo: trimmed },
    select: { id: true },
  })
  if (byNo) return byNo.id

  const fallback = await prisma.claim.findFirst({
    select: { id: true },
  })
  return fallback?.id ?? null
}

function toClaimDocumentRecord(doc: {
  id: string
  claimId: string
  documentTypeId: string | null
  isReceived: boolean
  receivedDate: Date | null
  filePath: string | null
  notes: string | null
  documentType?: {
    name: string
    isRequired: boolean
    sortOrder: number
  } | null
}): ClaimDocumentRecord {
  return {
    id: doc.id,
    claimId: doc.claimId,
    documentTypeId: doc.documentTypeId,
    documentTypeName: doc.documentType?.name ?? doc.notes ?? "Dokumen Klaim",
    isRequired: doc.documentType?.isRequired ?? false,
    isReceived: doc.isReceived,
    receivedDate: doc.receivedDate ? doc.receivedDate.toISOString().slice(0, 10) : null,
    filePath: doc.filePath,
    fileUrl: storedFileUrl(doc.filePath),
    notes: doc.notes,
    sortOrder: doc.documentType?.sortOrder ?? 0,
  }
}

/** Document and follow-up changes are logged under their claim so the audit row shows the claim number. */
function documentSnapshot(doc: ClaimDocumentRecord) {
  return {
    document: doc.documentTypeName,
    documentReceived: doc.isReceived,
    documentReceivedDate: doc.receivedDate,
    documentNotes: doc.notes,
    documentFile: doc.filePath,
  }
}

function followupSnapshot(f: ClaimFollowupRecord) {
  return { followupDate: f.followupDate, followupNote: f.note }
}

async function findClaimDocument(documentId: string) {
  const doc = await prisma.claimDocument.findUnique({
    where: { id: documentId },
    include: { documentType: true },
  })
  if (!doc) throw new Error("Dokumen klaim tidak ditemukan.")
  return toClaimDocumentRecord(doc)
}

function toClaimFollowupRecord(f: {
  id: string
  claimId: string
  followupDate: Date
  note: string
  createdById: string | null
  createdAt: Date
  createdBy?: { id: string; name: string } | null
}): ClaimFollowupRecord {
  return {
    id: f.id,
    claimId: f.claimId,
    followupDate: f.followupDate.toISOString().slice(0, 10),
    note: f.note,
    createdById: f.createdById,
    createdByName: f.createdBy?.name ?? null,
    createdAt: f.createdAt.toISOString(),
  }
}

export async function listClaimDocuments(claimId: string): Promise<ClaimDocumentRecord[]> {
  const realClaimId = await resolveClaimId(claimId)
  if (!realClaimId) return []

  try {
    const existingDocs = await prisma.claimDocument.findMany({
      where: { claimId: realClaimId },
      include: { documentType: true },
      orderBy: [
        { documentType: { sortOrder: "asc" } },
        { createdAt: "asc" },
      ],
    })

    if (existingDocs.length > 0) {
      return existingDocs.map(toClaimDocumentRecord)
    }

    const claim = await prisma.claim.findUnique({
      where: { id: realClaimId },
      include: { policy: { select: { cobId: true } } },
    })
    if (!claim) return []

    let docTypes = await prisma.claimDocumentType.findMany({
      where: {
        cobId: claim.policy.cobId,
        isActive: true,
      },
      orderBy: { sortOrder: "asc" },
    })

    if (docTypes.length === 0) {
      docTypes = await prisma.claimDocumentType.findMany({
        where: {
          cobId: null,
          isActive: true,
        },
        orderBy: { sortOrder: "asc" },
      })
    }

    if (docTypes.length > 0) {
      await prisma.claimDocument.createMany({
        data: docTypes.map((dt) => ({
          claimId: realClaimId,
          documentTypeId: dt.id,
          isReceived: false,
        })),
      })

      const initializedDocs = await prisma.claimDocument.findMany({
        where: { claimId: realClaimId },
        include: { documentType: true },
        orderBy: [
          { documentType: { sortOrder: "asc" } },
          { createdAt: "asc" },
        ],
      })

      return initializedDocs.map(toClaimDocumentRecord)
    }

    return []
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2021") {
      return []
    }
    throw err
  }
}

/**
 * Tanggal dokumen lengkap klaim mengikuti dokumen wajib: terisi saat semua
 * dokumen wajib diterima, dan kosong lagi saat salah satunya dibatalkan.
 */
async function syncDocumentCompleteDate(
  client: Prisma.TransactionClient,
  claimId: string,
  isReceived: boolean,
  receivedDate: Date | null
) {
  const allDocs = await client.claimDocument.findMany({
    where: { claimId },
    include: { documentType: true },
  })

  const requiredDocs = allDocs.filter((d) => d.documentType?.isRequired)
  const allRequiredReceived = requiredDocs.length > 0 && requiredDocs.every((d) => d.isReceived)

  const claim = await client.claim.findUnique({
    where: { id: claimId },
    select: { documentCompleteDate: true },
  })

  if (allRequiredReceived && !claim?.documentCompleteDate) {
    await client.claim.update({
      where: { id: claimId },
      data: { documentCompleteDate: receivedDate || new Date(todayIso()) },
    })
  } else if (!allRequiredReceived && claim?.documentCompleteDate && !isReceived) {
    const unreceivedRequired = requiredDocs.some((d) => !d.isReceived)
    if (unreceivedRequired) {
      await client.claim.update({
        where: { id: claimId },
        data: { documentCompleteDate: null },
      })
    }
  }
}

export async function toggleClaimDocument(
  documentId: string,
  isReceived: boolean,
  receivedDate: string | null | undefined,
  userId: string
): Promise<ClaimDocumentRecord> {
  const before = await findClaimDocument(documentId)
  await assertClaimUnlocked(before.claimId)
  if (!isReceived && documentReceiptLocked(before)) {
    throw new Error(
      `"${before.documentTypeName}" sudah punya file, jadi tetap ditandai diterima. Ganti file-nya bila perlu.`
    )
  }
  // Tanggal tanpa jam, hari ini di WIB (bukan UTC, yang sebelum pukul 07.00 masih kemarin).
  const dateVal = isReceived ? new Date(receivedDate || todayIso()) : null

  const updated = await prisma.claimDocument.update({
    where: { id: documentId },
    data: {
      isReceived,
      receivedDate: dateVal,
    },
    include: {
      documentType: true,
    },
  })

  await syncDocumentCompleteDate(prisma, updated.claimId, isReceived, dateVal)

  const record = toClaimDocumentRecord(updated)
  await recordAudit(prisma, {
    userId,
    entity: "claims",
    entityId: record.claimId,
    action: "Update",
    before: documentSnapshot(before),
    after: documentSnapshot(record),
    context: { document: record.documentTypeName },
  })
  return record
}

export async function updateClaimDocument(
  documentId: string,
  input: {
    notes?: string | null
    filePath?: string | null
    receivedDate?: string | null
  },
  userId: string
): Promise<ClaimDocumentRecord> {
  const before = await findClaimDocument(documentId)
  await assertClaimUnlocked(before.claimId)
  const data: { notes?: string | null; filePath?: string | null; receivedDate?: Date | null } = {}
  if (input.notes !== undefined) data.notes = input.notes
  if (input.filePath !== undefined) data.filePath = input.filePath
  if (input.receivedDate !== undefined) {
    data.receivedDate = input.receivedDate ? new Date(input.receivedDate) : null
  }

  const updated = await prisma.claimDocument.update({
    where: { id: documentId },
    data,
    include: {
      documentType: true,
    },
  })

  const record = toClaimDocumentRecord(updated)
  await recordAudit(prisma, {
    userId,
    entity: "claims",
    entityId: record.claimId,
    action: "Update",
    before: documentSnapshot(before),
    after: documentSnapshot(record),
    context: { document: record.documentTypeName },
  })
  return record
}

/**
 * Link an uploaded file to a claim document and drop the file it replaces. Upload pertama menandai
 * dokumen diterima hari ini; yang sudah diterima tetap memakai tanggalnya (LCH, 10 November 2026).
 */
export async function attachClaimDocumentFile(
  documentId: string,
  fileId: string,
  userId: string
): Promise<ClaimDocumentRecord> {
  const before = await findClaimDocument(documentId)
  await assertClaimUnlocked(before.claimId)
  const receiveNow = !before.isReceived

  return prisma.$transaction(async (tx) => {
    await assertClaimableFile(tx, fileId, "claim_document", userId)
    const updated = await tx.claimDocument.update({
      where: { id: documentId },
      data: {
        filePath: storedFilePath(fileId),
        ...(receiveNow ? { isReceived: true, receivedDate: new Date(todayIso()) } : {}),
      },
      include: { documentType: true },
    })
    if (receiveNow) {
      await syncDocumentCompleteDate(tx, updated.claimId, true, updated.receivedDate)
    }
    if (before.filePath !== updated.filePath) {
      await deleteStoredFiles(tx, [before.filePath])
    }
    const next = toClaimDocumentRecord(updated)
    await recordAudit(tx, {
      userId,
      entity: "claims",
      entityId: next.claimId,
      action: "Update",
      before: documentSnapshot(before),
      after: documentSnapshot(next),
      context: { document: next.documentTypeName },
    })
    return next
  })
}

export async function addClaimDocument(
  claimId: string,
  input: {
    name: string
    isRequired?: boolean
    notes?: string | null
  },
  userId: string
): Promise<ClaimDocumentRecord> {
  const realClaimId = await resolveClaimId(claimId)
  if (!realClaimId) throw new Error("Klaim tidak ditemukan.")
  await assertClaimUnlocked(realClaimId)

  const claim = await prisma.claim.findUnique({
    where: { id: realClaimId },
    include: { policy: { select: { cobId: true } } },
  })
  if (!claim) throw new Error("Klaim tidak ditemukan.")

  let docType = await prisma.claimDocumentType.findFirst({
    where: {
      name: input.name.trim(),
      cobId: claim.policy.cobId,
    },
  })

  if (!docType) {
    docType = await prisma.claimDocumentType.create({
      data: {
        name: input.name.trim(),
        cobId: claim.policy.cobId,
        isRequired: input.isRequired ?? false,
        sortOrder: 99,
        isActive: true,
      },
    })
  }

  const doc = await prisma.claimDocument.create({
    data: {
      claimId: realClaimId,
      documentTypeId: docType.id,
      isReceived: false,
      notes: input.notes ?? null,
    },
    include: {
      documentType: true,
    },
  })

  const record = toClaimDocumentRecord(doc)
  await recordAudit(prisma, {
    userId,
    entity: "claims",
    entityId: record.claimId,
    action: "Update",
    before: null,
    after: documentSnapshot(record),
  })
  return record
}

export async function deleteClaimDocument(documentId: string, userId: string): Promise<void> {
  const before = await findClaimDocument(documentId)
  await assertClaimUnlocked(before.claimId)
  await prisma.$transaction(async (tx) => {
    await tx.claimDocument.delete({ where: { id: documentId } })
    await deleteStoredFiles(tx, [before.filePath])
  })
  await recordAudit(prisma, {
    userId,
    entity: "claims",
    entityId: before.claimId,
    action: "Update",
    before: documentSnapshot(before),
    after: null,
  })
}

export async function listClaimFollowups(claimId: string): Promise<ClaimFollowupRecord[]> {
  const realClaimId = await resolveClaimId(claimId)
  if (!realClaimId) return []

  try {
    const followups = await prisma.claimFollowup.findMany({
      where: { claimId: realClaimId },
      include: {
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: [
        { followupDate: "desc" },
        { createdAt: "desc" },
      ],
    })

    return followups.map(toClaimFollowupRecord)
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2021") {
      return []
    }
    throw err
  }
}

export async function addClaimFollowup(
  claimId: string,
  input: {
    followupDate: string
    note: string
  },
  userId?: string
): Promise<ClaimFollowupRecord> {
  const realClaimId = await resolveClaimId(claimId)
  if (!realClaimId) throw new Error("Klaim tidak ditemukan.")
  await assertClaimUnlocked(realClaimId)

  let validUserId: string | null = null
  if (userId) {
    const userExists = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    })
    if (userExists) validUserId = userExists.id
  }

  if (!validUserId) {
    const fallbackUser = await prisma.user.findFirst({ select: { id: true } })
    validUserId = fallbackUser?.id ?? null
  }

  const created = await prisma.claimFollowup.create({
    data: {
      claimId: realClaimId,
      followupDate: new Date(input.followupDate),
      note: input.note.trim(),
      createdById: validUserId,
    },
    include: {
      createdBy: { select: { id: true, name: true } },
    },
  })

  const record = toClaimFollowupRecord(created)
  if (userId) {
    await recordAudit(prisma, {
      userId,
      entity: "claims",
      entityId: record.claimId,
      action: "Update",
      before: null,
      after: followupSnapshot(record),
    })
  }
  return record
}

export async function deleteClaimFollowup(followupId: string, userId: string): Promise<void> {
  const existing = await prisma.claimFollowup.findUnique({ where: { id: followupId } })
  if (!existing) throw new Error("Catatan follow-up tidak ditemukan.")
  await assertClaimUnlocked(existing.claimId)
  await prisma.claimFollowup.delete({
    where: { id: followupId },
  })
  await recordAudit(prisma, {
    userId,
    entity: "claims",
    entityId: existing.claimId,
    action: "Update",
    before: followupSnapshot(toClaimFollowupRecord(existing)),
    after: null,
  })
}

