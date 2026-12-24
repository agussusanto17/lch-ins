import "server-only"

import { Prisma } from "@/lib/generated/prisma/client"
import { CLIENTS } from "@/lib/data/clients"
import { POLICIES as MOCK_POLICIES } from "@/lib/data/policies"
import { POLICY_TYPE_CODES, systemValueFromRow } from "@/lib/form-options"
import { SLIPS as MOCK_SLIPS } from "@/lib/data/slips"
import type {
  ClassOfBusiness,
  Policy,
  PolicyFileKind,
  PolicyType,
  SecurityPanelRow,
  SlipPart,
} from "@/lib/data/types"
import { policyFileKindLabel } from "@/lib/policy-files"
import { additionalFeeFor, additionalFeePanelText, weightedFeePct } from "@/lib/calc"
import { parseSlipPart, policyParts, slipPartLabel } from "@/lib/policy-parts"
import { addDays, todayIso, wibDate } from "@/lib/date"
import { normalizeCob } from "@/lib/format"
import { cleanInstallments, installmentAuditLines, installmentsError } from "@/lib/premium-installments"
import { prisma } from "@/lib/prisma"
import { MAX_RENEWAL_DAYS } from "@/lib/renewal"
import { seedInitialClientsIfEmpty } from "@/lib/server/clients"
import { getPlacingSlipById } from "@/lib/server/placing-slips"
import {
  assertClaimableFile,
  deleteStoredFiles,
  storedFilePath,
  storedFileUrl,
} from "@/lib/server/stored-files"
import { recordAudit } from "@/server/services/audit"
import { usesOpenCover } from "@/lib/open-cover"
import { effectivePaBenefitLimits, type PaBenefitLimits } from "@/lib/pa-benefits"
import type { ParticipantChanges, PolicyParticipant } from "@/lib/policy-participants"
import { PARTICIPANT_LIMITS, usesParticipants } from "@/lib/slip-participants"
import { shouldSeedMockData } from "@/lib/server/mock-seed"
import { storedPreviousPolicyNo } from "@/lib/policy-parent"
import { endorsementPremium } from "@/lib/endorsement-premium"
import { loadCancelledPolicies } from "@/lib/server/cancelled-policies"
import {
  closedMonthText,
  isMonthClosed,
  monthOf,
  monthStartIso,
  productionMonthFor,
} from "@/lib/production-cutoff"

export type PolicyRecord = Policy
export type PolicyInput = Omit<
  Policy,
  "id" | "files" | "endorsementSeq" | "placingSlipNo" | "participantCount" | "cancelled" | "createdDate"
> & {
  /** Perubahan peserta PA grup, hanya untuk endorsement baru. */
  participantChanges?: ParticipantChanges
}

export interface PolicyFormOptions {
  insurers: string[]
  currencies: { code: string; name: string }[]
  placementLocations: { id: string; name: string; isActive: boolean }[]
  /** Lookup payment_model: via rekening LCH atau langsung ke asuransi. */
  paymentModels: { id: string; code: string; name: string; isActive: boolean }[]
  cobOjkClasses: { id: string; name: string; isActive: boolean }[]
}

type Tx = Prisma.TransactionClient

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const policyInclude = {
  cob: { select: { name: true } },
  policyType: { select: { code: true, name: true } },
  placingSlip: { select: { slipNo: true } },
  insurers: {
    include: {
      insurer: { select: { name: true, feeSubAccount: { select: { code: true } } } },
      position: { select: { code: true } },
    },
    orderBy: { sharePct: "desc" },
  },
  files: { orderBy: [{ kind: "asc" }, { version: "asc" }] },
  _count: { select: { participants: { where: { endDate: null } } } },
} satisfies Prisma.PolicyInclude

type PolicyRow = Prisma.PolicyGetPayload<{ include: typeof policyInclude }>

const isoDate = (d: Date) => d.toISOString().slice(0, 10)

export function toPolicyRecord(
  row: PolicyRow,
  cancelled: ReadonlyMap<string, string>
): PolicyRecord {
  const insurers: SecurityPanelRow[] = row.insurers.map((i) => ({
    id: i.id,
    insurer: i.insurer.name,
    share: Number(i.sharePct),
    role: i.position.code === "leader" ? "As Leader" : "As Member",
    additionalFeePct: Number(i.additionalFeePct),
    additionalFeeIncludeVat: i.additionalFeeIncludeVat,
    feeSubAccountCode: i.insurer.feeSubAccount?.code ?? null,
  }))
  const leader = insurers.find((i) => i.role === "As Leader") ?? insurers[0]
  return {
    id: row.id,
    policyNo: row.policyNo,
    clientId: row.clientId,
    placingSlipId: row.placingSlipId,
    placingSlipNo: row.placingSlip?.slipNo ?? null,
    slipPart: parseSlipPart(row.slipPart),
    parentPolicyId: row.parentPolicyId,
    previousPolicyNo: row.previousPolicyNo,
    insuredName: row.insuredName,
    insurer: leader?.insurer ?? "",
    insurers,
    cob: normalizeCob(row.cob.name),
    typeOfCover: row.typeOfCover ?? undefined,
    inceptionDate: isoDate(row.inceptionDate),
    expiryDate: isoDate(row.expiryDate),
    productionMonth: monthOf(isoDate(row.productionMonth)),
    currency: row.currencyCode,
    exchangeRate: row.exchangeRate == null ? null : Number(row.exchangeRate),
    sumInsured: Number(row.sumInsured),
    premium: Number(row.premium),
    discountAmount: Number(row.discountAmount),
    additionalDiscountPct: Number(row.additionalDiscountPct),
    brokeragePct: Number(row.brokeragePct),
    includeVat: row.includeVat,
    commissionShareSgPct: Number(row.commissionShareSgPct),
    referralFeePct: Number(row.referralFeePct),
    referralFeeRecipient: row.referralFeeRecipient ?? null,
    additionalFee: Number(row.additionalFee),
    additionalFeePct: weightedFeePct(insurers),
    // Isian form polis satu asuransi; co-insurance memakai status per asuransi.
    additionalFeeIncludeVat:
      insurers.length === 1 ? Boolean(insurers[0].additionalFeeIncludeVat) : false,
    rate: row.rate == null ? null : Number(row.rate),
    premiumBasis: row.premiumBasis == null ? null : Number(row.premiumBasis),
    adminCost: Number(row.adminCost),
    stampDuty: Number(row.stampDuty),
    clientPremium: row.clientPremium == null ? null : Number(row.clientPremium),
    etdDate: row.etdDate ? isoDate(row.etdDate) : null,
    sponsorshipAmount: Number(row.sponsorshipAmount),
    cashbackAmount: Number(row.cashbackAmount),
    commissionExpenseAmount: Number(row.commissionExpenseAmount),
    referralFeeAmount: Number(row.referralFeeAmount),
    lchPremiumExpenseAmount: Number(row.lchPremiumExpenseAmount),
    // Dicocokkan lewat kode, jadi nama yang diganti di Master Data aman.
    type: systemValueFromRow(POLICY_TYPE_CODES, row.policyType, "Baru"),
    riskLocation: row.riskLocation ?? "",
    endorsementSeq: row.endorsementSeq,
    cobOjkClassId: row.cobOjkClassId,
    placementLocationId: row.placementLocationId,
    sourceId: row.sourceId,
    paymentModelId: row.paymentModelId,
    efNotePolicyId: row.efNotePolicyId,
    groupingInsured: row.groupingInsured ?? "",
    premiumPaidDate: row.premiumPaidDate ? isoDate(row.premiumPaidDate) : null,
    premiumInstallments: cleanInstallments(row.premiumInstallments),
    remarks: row.remarks ?? null,
    files: row.files.map((f) => ({
      id: f.id,
      kind: f.kind,
      version: f.version,
      fileName: f.fileName,
      uploadedAt: f.uploadedAt.toISOString(),
      url: storedFileUrl(f.filePath),
    })),
    participantCount: row._count?.participants ?? 0,
    cancelled: cancelled.has(row.id),
    createdDate: wibDate(row.createdAt),
  }
}

function auditSnapshot(p: PolicyRecord) {
  return {
    policyNo: p.policyNo,
    insuredName: p.insuredName,
    type: p.type,
    insurer: p.insurer,
    inceptionDate: p.inceptionDate,
    expiryDate: p.expiryDate,
    productionMonth: p.productionMonth ?? null,
    exchangeRate: p.exchangeRate ?? null,
    sumInsured: p.sumInsured,
    premium: p.premium,
    discountAmount: p.discountAmount ?? 0,
    additionalDiscountPct: p.additionalDiscountPct ?? 0,
    brokeragePct: p.brokeragePct,
    commissionShareSgPct: p.commissionShareSgPct ?? 0,
    referralFeePct: p.referralFeePct ?? 0,
    referralFeeRecipient: p.referralFeeRecipient ?? null,
    additionalFee: p.additionalFee ?? 0,
    additionalFeePanel: additionalFeePanelText(p.insurers),
    rate: p.rate ?? null,
    premiumBasis: p.premiumBasis ?? null,
    adminCost: p.adminCost ?? 0,
    stampDuty: p.stampDuty ?? 0,
    clientPremium: p.clientPremium ?? null,
    etdDate: p.etdDate ?? null,
    sponsorshipAmount: p.sponsorshipAmount ?? 0,
    cashbackAmount: p.cashbackAmount ?? 0,
    commissionExpenseAmount: p.commissionExpenseAmount ?? 0,
    referralFeeAmount: p.referralFeeAmount ?? 0,
    lchPremiumExpenseAmount: p.lchPremiumExpenseAmount ?? 0,
    slipPart: p.slipPart ?? null,
    endorsementSeq: p.endorsementSeq,
    cobOjkClassId: p.cobOjkClassId,
    placementLocationId: p.placementLocationId,
    sourceId: p.sourceId ?? null,
    paymentModelId: p.paymentModelId ?? null,
    efNotePolicyId: p.efNotePolicyId ?? null,
    groupingInsured: p.groupingInsured,
    premiumPaidDate: p.premiumPaidDate ?? null,
    premiumInstallments: installmentAuditLines(p.premiumInstallments).join("\n"),
    remarks: p.remarks ?? null,
  }
}

/** App COB labels whose master-data row (SEOJK) carries a different name. */
const MASTER_COB_NAME: Partial<Record<ClassOfBusiness, string>> = {
  "Personal Accident": "GENERAL ACCIDENT",
}

async function resolveCobId(tx: Tx, cob: ClassOfBusiness): Promise<string> {
  const row = await tx.classOfBusiness.findFirst({
    where: { name: { equals: MASTER_COB_NAME[cob] ?? cob, mode: "insensitive" } },
    select: { id: true },
  })
  if (!row) throw new Error(`Class of business "${cob}" belum ada di master data.`)
  return row.id
}

async function resolvePolicyTypeId(tx: Tx, type: string): Promise<string> {
  // Kode tetap walau nama tipe polis diganti di Master Data.
  const code = POLICY_TYPE_CODES[type as PolicyType]
  const row = await tx.lookupValue.findFirst({
    where: {
      lookupType: "policy_type",
      OR: [...(code ? [{ code }] : []), { name: type }],
    },
    select: { id: true },
  })
  if (!row) throw new Error(`Tipe polis "${type}" belum ada di master data.`)
  return row.id
}

async function findCoverTypeId(tx: Tx, cobId: string, label?: string) {
  if (!label?.trim()) return null
  const row = await tx.coverType.findFirst({
    where: { cobId, name: { equals: label.trim(), mode: "insensitive" } },
    select: { id: true },
  })
  return row?.id ?? null
}

// The session store still carries mock ids (c-001, s-005, p-002); map them by
// their natural key so records picked from mock rows link to the DB rows.
async function findClientId(tx: Tx, clientId: string | null) {
  if (!clientId) return null
  if (UUID_RE.test(clientId)) {
    const row = await tx.client.findUnique({ where: { id: clientId }, select: { id: true } })
    if (row) return row.id
  }
  const mock = CLIENTS.find((c) => c.id === clientId)
  if (!mock) return null
  const row = await tx.client.findFirst({
    where: { name: { equals: mock.name.trim(), mode: "insensitive" } },
    select: { id: true },
  })
  return row?.id ?? null
}

async function findSlipId(tx: Tx, slipId: string | null) {
  if (!slipId) return null
  if (UUID_RE.test(slipId)) {
    const row = await tx.placingSlip.findUnique({ where: { id: slipId }, select: { id: true } })
    if (row) return row.id
  }
  const slipNo = MOCK_SLIPS.find((s) => s.id === slipId)?.slipNo
  if (!slipNo) return null
  const row = await tx.placingSlip.findUnique({ where: { slipNo }, select: { id: true } })
  return row?.id ?? null
}

async function findPolicyId(tx: Tx, policyId: string | null) {
  if (!policyId) return null
  if (UUID_RE.test(policyId)) {
    const row = await tx.policy.findUnique({ where: { id: policyId }, select: { id: true } })
    if (row) return row.id
  }
  const policyNo = MOCK_POLICIES.find((p) => p.id === policyId)?.policyNo
  if (!policyNo) return null
  const row = await tx.policy.findUnique({ where: { policyNo }, select: { id: true } })
  return row?.id ?? null
}

async function resolveInsurerId(tx: Tx, name: string): Promise<string> {
  const existing = await tx.insurer.findFirst({
    where: { name: { equals: name.trim(), mode: "insensitive" } },
    select: { id: true },
  })
  if (existing) return existing.id
  const created = await tx.insurer.create({ data: { name: name.trim() }, select: { id: true } })
  return created.id
}

/**
 * Baris asuransi polis beserta additional fee (%)-nya. Polis tanpa daftar
 * asuransi menjadi satu asuransi 100% dengan fee (%) polis.
 */
function insurerRows(input: PolicyInput): SecurityPanelRow[] {
  return input.insurers.length
    ? input.insurers
    : [
        {
          id: "",
          insurer: input.insurer,
          share: 100,
          role: "As Leader",
          additionalFeePct: input.additionalFeePct ?? 0,
          additionalFeeIncludeVat: input.additionalFeeIncludeVat ?? false,
        },
      ]
}

/**
 * Jadwal premi installment polis (Agus, 20 November 2026). Hanya polis Baru dan Renewal; tipe lain
 * selalu sekaligus. Undefined berarti tidak diubah.
 */
function policyInstallmentsData(input: PolicyInput) {
  if (input.premiumInstallments === undefined) return undefined
  if (input.type !== "Baru" && input.type !== "Renewal") return []
  const rows = cleanInstallments(input.premiumInstallments)
  const error = installmentsError(rows)
  if (error) throw new Error(error)
  return rows.map((r) => ({ no: r.no, dueDate: r.dueDate, pct: r.pct }))
}

async function policyData(tx: Tx, input: PolicyInput) {
  // Endorsement dengan rate: premi prorata dihitung ulang di server.
  const premium = endorsementPremium(input) ?? input.premium
  // Diskon bertanda sama dengan premi dan tidak melebihinya (MoM review Phase 1, poin 19).
  // Deklarasi MOP tidak berdiskon: preminya dihitung per pengiriman.
  const discountAmount = input.type === "Deklarasi" ? 0 : (input.discountAmount ?? 0)
  if (
    discountAmount !== 0 &&
    (Math.sign(discountAmount) !== Math.sign(premium) || Math.abs(discountAmount) > Math.abs(premium))
  ) {
    throw new Error("Diskon harus bertanda sama dengan premi dan tidak melebihi premi.")
  }
  const cobId = await resolveCobId(tx, input.cob)
  return {
    policyNo: input.policyNo.trim(),
    insuredName: input.insuredName.trim(),
    clientId: await findClientId(tx, input.clientId),
    placingSlipId: await findSlipId(tx, input.placingSlipId),
    parentPolicyId: await findPolicyId(tx, input.parentPolicyId),
    // Renewal yang polis sebelumnya belum ada di sistem cukup dicatat nomornya; begitu juga perubahan
    // polis dari upload yang polis induknya belum ada di sistem.
    previousPolicyNo: storedPreviousPolicyNo(input),
    cobId,
    coverTypeId: await findCoverTypeId(tx, cobId, input.typeOfCover),
    typeOfCover: input.typeOfCover?.trim() || null,
    policyTypeId: await resolvePolicyTypeId(tx, input.type),
    inceptionDate: new Date(input.inceptionDate),
    expiryDate: new Date(input.expiryDate),
    currencyCode: input.currency,
    // Kurs dari kolom rate upload. Form polis tidak mengirimnya, jadi undefined membiarkan nilai
    // tersimpan; `updatePolicy` menghapusnya bila mata uangnya diganti.
    exchangeRate: input.exchangeRate,
    sumInsured: input.sumInsured,
    premium,
    discountAmount,
    // Additional discount Quotation, beban LCH; polis Baru dan Renewal (Agus, 25 November 2026),
    // juga deklarasi MOP dari slip open cover (Agus, 4 Desember 2026).
    additionalDiscountPct:
      input.type === "Baru" || input.type === "Renewal" || input.type === "Deklarasi"
        ? (input.additionalDiscountPct ?? 0)
        : 0,
    brokeragePct: input.brokeragePct,
    includeVat: input.includeVat ?? false,
    // Sharing brokerage ke LCH Singapore, persen dari brokerage (Agus, 22 November 2026).
    commissionShareSgPct: input.commissionShareSgPct ?? 0,
    // Referral fee persen dari brokerage, dari slip atau form polis (Agus, 4 Desember 2026). Polis
    // memakai salah satu: nominal (referralFeeAmount) diutamakan.
    referralFeePct: input.referralFeeAmount ? 0 : (input.referralFeePct ?? 0),
    referralFeeRecipient: recipientData(input),
    // Nominal = premi × fee (%) per asuransi (Harry, 12 November 2026), jadi
    // ikut berubah bersama premi, termasuk premi negatif pada pembatalan.
    additionalFee: additionalFeeFor(premium, insurerRows(input)),
    // Rate dan dasar premi untuk endorsement manual; admin cost dan stamp duty
    // untuk endorsement dan pembatalan. Deklarasi MOP menyimpan Admin Fee dari
    // General Marine Report sebagai admin cost (Agus, 17 November 2026).
    rate: input.type === "Endorsement" ? (input.rate ?? null) : null,
    premiumBasis: input.type === "Endorsement" ? (input.premiumBasis ?? null) : null,
    // Polis Baru dan Renewal menyimpan admin cost dan stamp duty untuk cicilan pertama premi
    // installment (Agus, 22 November 2026).
    adminCost: input.adminCost ?? 0,
    stampDuty: input.type === "Deklarasi" ? 0 : (input.stampDuty ?? 0),
    // Premi ke asuransi menurut rate MOP, hanya deklarasi (Agus, 20 November 2026).
    clientPremium: input.type === "Deklarasi" ? (input.clientPremium ?? null) : null,
    // ETD deklarasi MOP dari General Marine Report (Agus, 23 November 2026).
    etdDate: input.type === "Deklarasi" && input.etdDate ? new Date(input.etdDate) : null,
    // Pendapatan dan beban lain dari upload Per Polis (2 Desember 2026). Form polis tidak
    // mengirimnya, jadi undefined membiarkan nilai tersimpan. Referral fee nominal juga diisi dari
    // slip dan form polis (Agus, 4 Desember 2026).
    sponsorshipAmount: input.sponsorshipAmount,
    cashbackAmount: input.cashbackAmount,
    commissionExpenseAmount: input.commissionExpenseAmount,
    referralFeeAmount: input.referralFeeAmount,
    lchPremiumExpenseAmount: input.lchPremiumExpenseAmount,
    riskLocation: input.riskLocation.trim() || null,
    cobOjkClassId: await findCobOjkClassId(tx, input.cobOjkClassId),
    placementLocationId: await findPlacementLocationId(tx, input.placementLocationId),
    // Polis dari slip memakai Source slipnya dan tidak mengirim isian ini.
    sourceId: await findSourceId(tx, input.sourceId),
    // Via LCH atau langsung ke asuransi, di polis Baru dan Renewal; perubahan dan deklarasi
    // mengikuti polis induknya di report (Harry, 4 Desember 2026).
    paymentModelId:
      input.type === "Baru" || input.type === "Renewal"
        ? await findPaymentModelId(tx, input.paymentModelId)
        : null,
    // Nota manual EF MAG atas nama polis lain, untuk Rekap Produksi versi 2 (4 Desember 2026).
    efNotePolicyId: await findEfNotePolicyId(tx, input.efNotePolicyId),
    groupingInsured: input.groupingInsured?.trim() || null,
    premiumPaidDate: input.premiumPaidDate ? new Date(input.premiumPaidDate) : null,
    premiumInstallments: policyInstallmentsData(input),
    // Remarks untuk endorsement dan pembatalan, serta keterangan pengiriman deklarasi MOP
    // (barang, kapal, rute, B/L, invoice); ETD-nya di etdDate.
    remarks:
      input.type === "Endorsement" || input.type === "Cancellation" || input.type === "Deklarasi"
        ? input.remarks?.trim() || null
        : null,
    // Bulan produksi diisi saat create dan update (cut off tanggal 5, lihat `newProductionMonth`).
  } satisfies Omit<Prisma.PolicyUncheckedCreateInput, "productionMonth">
}

async function findCobOjkClassId(tx: Tx, id: string | null | undefined) {
  if (!id) return null
  const row = await tx.cobOjkClass.findUnique({ where: { id }, select: { id: true } })
  if (!row) throw new Error("Klasifikasi OJK tidak ditemukan di master data.")
  return row.id
}

async function findPlacementLocationId(tx: Tx, id: string | null | undefined) {
  if (!id) return null
  const row = await tx.lookupValue.findFirst({
    where: { id, lookupType: "placement_location" },
    select: { id: true },
  })
  if (!row) throw new Error("Lokasi penempatan tidak ditemukan di master data.")
  return row.id
}

/** Undefined membiarkan nilai tersimpan, untuk pemanggil yang tidak mengirimnya. */
async function findSourceId(tx: Tx, id: string | null | undefined) {
  if (!id) return id === undefined ? undefined : null
  const row = await tx.source.findUnique({ where: { id }, select: { id: true } })
  if (!row) throw new Error("Source tidak ditemukan di master data.")
  return row.id
}

async function findPaymentModelId(tx: Tx, id: string | null | undefined) {
  if (!id) return null
  const row = await tx.lookupValue.findFirst({
    where: { id, lookupType: "payment_model" },
    select: { id: true },
  })
  if (!row) throw new Error("Pembayaran premi tidak ditemukan di master data.")
  return row.id
}

/** Polis nota EF MAG: polis Baru atau Renewal yang ada di Policy Database. */
async function findEfNotePolicyId(tx: Tx, id: string | null | undefined) {
  if (!id) return null
  const row = UUID_RE.test(id)
    ? await tx.policy.findUnique({
        where: { id },
        select: { id: true, policyType: { select: { code: true, name: true } } },
      })
    : null
  if (!row) throw new Error("Polis nota EF MAG tidak ditemukan di Policy Database.")
  const type = systemValueFromRow(POLICY_TYPE_CODES, row.policyType, "Baru")
  if (type !== "Baru" && type !== "Renewal") {
    throw new Error("Polis nota EF MAG harus polis Baru atau Renewal.")
  }
  return row.id
}

async function endorsementSeqFor(
  tx: Tx,
  type: PolicyInput["type"],
  parentPolicyId: string | null,
  selfId?: string
): Promise<number | null> {
  if (type !== "Endorsement" || !parentPolicyId) return null
  if (selfId) {
    const self = await tx.policy.findUnique({
      where: { id: selfId },
      select: { parentPolicyId: true, endorsementSeq: true },
    })
    if (self?.endorsementSeq && self.parentPolicyId === parentPolicyId) return self.endorsementSeq
  }
  const { _max } = await tx.policy.aggregate({
    where: { parentPolicyId, id: selfId ? { not: selfId } : undefined },
    _max: { endorsementSeq: true },
  })
  return (_max.endorsementSeq ?? 0) + 1
}

/**
 * Polis yang sudah dibatalkan tidak bisa di-renew, di-endorse, atau dibatalkan lagi. Record yang
 * sudah tersimpan dengan induk itu tetap bisa diedit selama induknya tidak diganti.
 */
async function assertParentNotCancelled(
  tx: Tx,
  parentPolicyId: string | null,
  selfId?: string
) {
  if (!parentPolicyId) return
  if (selfId) {
    const current = await tx.policy.findUnique({
      where: { id: selfId },
      select: { parentPolicyId: true },
    })
    if (current?.parentPolicyId === parentPolicyId) return
  }
  const cancellationNo = (await loadCancelledPolicies(tx)).get(parentPolicyId)
  if (cancellationNo) {
    throw new Error(`Polis yang dipilih sudah dibatalkan (${cancellationNo}).`)
  }
}

/** Data dari form: klien dan polis induk yang dipilih harus sudah ada di database. */
async function checkedPolicyData(tx: Tx, input: PolicyInput, selfId?: string) {
  const data = await policyData(tx, input)
  if (input.clientId && !data.clientId) {
    throw new Error("Klien yang dipilih belum tersimpan di database.")
  }
  if (input.parentPolicyId && !data.parentPolicyId) {
    throw new Error("Polis induk tidak ditemukan di database.")
  }
  if (selfId && data.parentPolicyId === selfId) {
    throw new Error("Polis tidak bisa menjadi induk dirinya sendiri.")
  }
  if (selfId && data.efNotePolicyId === selfId) {
    throw new Error("Polis nota EF MAG harus polis lain, bukan polis ini sendiri.")
  }
  await assertParentNotCancelled(tx, data.parentPolicyId, selfId)
  const duplicate = await tx.policy.findUnique({
    where: { policyNo: data.policyNo },
    select: { id: true },
  })
  if (duplicate && duplicate.id !== selfId) {
    throw new Error(`No. polis ${data.policyNo} sudah terdaftar.`)
  }
  // Deklarasi upload dengan polis MOP yang belum ada di sistem hanya punya no. polisnya.
  if (input.type === "Deklarasi" && !data.previousPolicyNo) {
    await assertOpenCoverParent(tx, data.parentPolicyId)
  }
  return {
    ...data,
    slipPart: await checkedSlipPart(tx, data.placingSlipId, input.slipPart, input.type, selfId),
    endorsementSeq: await endorsementSeqFor(tx, input.type, data.parentPolicyId, selfId),
  }
}

/** Deklarasi hanya dicatat di bawah polis induk MOP: polis baru atau renewal dari slip open cover. */
async function assertOpenCoverParent(tx: Tx, parentPolicyId: string | null) {
  const parent = parentPolicyId
    ? await tx.policy.findUnique({
        where: { id: parentPolicyId },
        select: {
          policyType: { select: { code: true } },
          placingSlip: { select: { openCover: true } },
        },
      })
    : null
  const masterType =
    parent?.policyType.code === POLICY_TYPE_CODES.Baru ||
    parent?.policyType.code === POLICY_TYPE_CODES.Renewal
  if (!parent || !masterType || !parent.placingSlip?.openCover) {
    throw new Error("Deklarasi hanya bisa dicatat di bawah polis MOP dari slip open cover.")
  }
}

/**
 * Satu placing slip satu polis (PAR + EQVET per bagian) supaya produksi tidak terhitung dua kali.
 * Slip open cover satu polis induk MOP, deklarasinya tidak dibatasi. Tautan yang tidak berubah
 * saat polis diedit tidak diperiksa ulang.
 */
async function checkedSlipPart(
  tx: Tx,
  slipId: string | null,
  part: SlipPart | null | undefined,
  type: PolicyInput["type"],
  selfId?: string
): Promise<SlipPart | null> {
  if (!slipId) return null
  if (selfId) {
    const current = await tx.policy.findUnique({
      where: { id: selfId },
      select: { placingSlipId: true, slipPart: true },
    })
    if (current?.placingSlipId === slipId) return parseSlipPart(current.slipPart)
  }
  const slip = await getPlacingSlipById(slipId)
  if (!slip) throw new Error("Placing slip tidak ditemukan.")
  // Endorsement dan cancellation slip mencatat satu record untuk polis induknya.
  if (slip.kind && slip.kind !== "Placing") return null
  if (usesOpenCover(slip)) {
    if (type === "Deklarasi") return null
    const master = await tx.policy.findFirst({
      where: {
        placingSlipId: slipId,
        ...(selfId ? { id: { not: selfId } } : {}),
        NOT: { policyType: { code: POLICY_TYPE_CODES.Deklarasi } },
      },
      select: { policyNo: true },
    })
    if (master) {
      throw new Error(
        `Placing slip ${slip.slipNo ?? "ini"} sudah dipakai polis MOP ${master.policyNo}. Catat deklarasinya dari polis itu.`
      )
    }
    return null
  }
  const parts = policyParts(slip)
  const slipPart = parts.length ? (part ?? null) : null
  if (parts.length && !(slipPart && parts.includes(slipPart))) {
    throw new Error(`Pilih bagian slip: ${parts.map(slipPartLabel).join(", ")}.`)
  }
  const others = await tx.policy.findMany({
    where: { placingSlipId: slipId, ...(selfId ? { id: { not: selfId } } : {}) },
    select: { policyNo: true, slipPart: true },
  })
  // Polis lama tanpa bagian dianggap memakai seluruh slip.
  const clash = others.find(
    (p) => !slipPart || !p.slipPart || p.slipPart === slipPart
  )
  if (clash) {
    const slipNo = slip.slipNo ?? "ini"
    throw new Error(
      slipPart
        ? `Bagian ${slipPartLabel(slipPart)} slip ${slipNo} sudah dipakai polis ${clash.policyNo}.`
        : `Placing slip ${slipNo} sudah dipakai polis ${clash.policyNo}.`
    )
  }
  return slipPart
}

async function writeInsurers(tx: Tx, policyId: string, input: PolicyInput) {
  const rows = insurerRows(input)
  const roles = await tx.lookupValue.findMany({
    where: { lookupType: "security_role" },
    select: { id: true, code: true },
  })
  const roleIds = new Map(roles.map((r) => [r.code, r.id]))

  await tx.policyInsurer.deleteMany({ where: { policyId } })
  for (const row of rows) {
    const positionId = roleIds.get(row.role === "As Leader" ? "leader" : "member")
    if (!positionId) throw new Error("Lookup security_role belum di-seed.")
    await tx.policyInsurer.create({
      data: {
        policyId,
        insurerId: await resolveInsurerId(tx, row.insurer),
        sharePct: row.share,
        positionId,
        additionalFeePct: row.additionalFeePct ?? 0,
        additionalFeeIncludeVat: row.additionalFeeIncludeVat ?? false,
      },
    })
  }
}

async function readPolicy(tx: Tx, id: string) {
  return toPolicyRecord(
    await tx.policy.findUniqueOrThrow({ where: { id }, include: policyInclude }),
    await loadCancelledPolicies(tx)
  )
}

/**
 * Polis menurut syarat pemanggil. Sejak rekap bulanan tim finance diupload isinya ribuan polis per
 * bulan, jadi selalu disaring atau dibatasi, jangan memuat seluruh tabel.
 */
export async function listPolicies(
  args: Pick<Prisma.PolicyFindManyArgs, "orderBy" | "skip" | "take"> & {
    where: Prisma.PolicyWhereInput
  },
  /** Dari seluruh tabel: record Cancellation bisa berada di luar syarat di atas. */
  cancelled?: ReadonlyMap<string, string>
): Promise<PolicyRecord[]> {
  const [rows, cancelledIds] = await Promise.all([
    prisma.policy.findMany({ ...args, include: policyInclude }),
    cancelled ?? loadCancelledPolicies(),
  ])
  return rows.map((row) => toPolicyRecord(row, cancelledIds))
}

/** Polis yang berakhir dalam `days` hari ke depan dan bisa diperpanjang, sama dengan `renewalCandidates`. */
export function renewalWhere(
  today: string,
  days: number,
  cancelled: ReadonlyMap<string, string>
): Prisma.PolicyWhereInput {
  return {
    id: { notIn: [...cancelled.keys()] },
    policyType: { code: { in: [POLICY_TYPE_CODES.Baru, POLICY_TYPE_CODES.Renewal] } },
    expiryDate: { gte: new Date(today), lte: new Date(addDays(today, days)) },
  }
}

/** Polis untuk Renewal Notice, sampai periode terpanjangnya. */
export async function listRenewalPolicies(today: string): Promise<PolicyRecord[]> {
  await seedInitialPoliciesIfEmpty()
  const cancelled = await loadCancelledPolicies()
  return listPolicies(
    { where: renewalWhere(today, MAX_RENEWAL_DAYS, cancelled), orderBy: { expiryDate: "asc" } },
    cancelled
  )
}

export async function listPolicyFormOptions(): Promise<PolicyFormOptions> {
  const [insurers, currencies, placementLocations, paymentModels, cobOjkClasses] = await Promise.all([
    prisma.insurer.findMany({
      where: { isActive: true },
      select: { name: true },
      orderBy: { name: "asc" },
    }),
    prisma.currency.findMany({
      where: { isActive: true },
      select: { code: true, name: true },
      orderBy: { code: "asc" },
    }),
    // Inactive values still used by a policy are kept so the form can show their name.
    prisma.lookupValue.findMany({
      where: {
        lookupType: "placement_location",
        OR: [{ isActive: true }, { policyPlacements: { some: {} } }],
      },
      select: { id: true, name: true, isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.lookupValue.findMany({
      where: {
        lookupType: "payment_model",
        OR: [{ isActive: true }, { policyPaymentModels: { some: {} } }],
      },
      select: { id: true, code: true, name: true, isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.cobOjkClass.findMany({
      where: { OR: [{ isActive: true }, { policies: { some: {} } }] },
      select: { id: true, name: true, isActive: true },
      orderBy: { name: "asc" },
    }),
  ])
  return {
    insurers: insurers.map((i) => i.name),
    currencies,
    placementLocations,
    paymentModels,
    cobOjkClasses,
  }
}

export async function getPolicyById(id: string): Promise<PolicyRecord | null> {
  if (!UUID_RE.test(id)) return null
  const row = await prisma.policy.findUnique({ where: { id }, include: policyInclude })
  return row ? toPolicyRecord(row, await loadCancelledPolicies()) : null
}

/** Polis pemilik daftar peserta: naik ke polis induk selama polisnya endorsement atau pembatalan. */
export async function rosterPolicyId(tx: Tx, policyId: string) {
  let id = policyId
  for (let i = 0; i < 20; i++) {
    const row = await tx.policy.findUnique({
      where: { id },
      select: { parentPolicyId: true, policyType: { select: { code: true, name: true } } },
    })
    if (!row) throw new Error("Polis induk tidak ditemukan.")
    const type = systemValueFromRow(POLICY_TYPE_CODES, row.policyType, "Baru")
    if ((type !== "Endorsement" && type !== "Cancellation") || !row.parentPolicyId) return id
    id = row.parentPolicyId
  }
  return id
}

/**
 * Peserta yang berhenti dijamin pada `endDate` tidak boleh punya klaim dengan
 * tanggal kejadian pada atau sesudah tanggal itu.
 */
async function assertNoLaterClaims(
  tx: Tx,
  participants: Prisma.PolicyParticipantWhereInput,
  endDate: Date
) {
  const claim = await tx.claim.findFirst({
    where: { participant: participants, lossDate: { gte: endDate } },
    select: { claimNo: true, participant: { select: { name: true } } },
    orderBy: { lossDate: "asc" },
  })
  if (claim) {
    throw new Error(
      `${claim.participant?.name ?? "Peserta"} punya klaim ${claim.claimNo} dengan tanggal kejadian pada atau sesudah tanggal berhenti dijamin.`
    )
  }
}

const participantText = (v?: string | null) =>
  v?.trim().slice(0, PARTICIPANT_LIMITS.text) || null

/**
 * Polis Baru atau Renewal dari slip menyalin peserta slip mulai tanggal polis; endorsement menambah
 * dan mengurangi peserta aktif polis induk mulai tanggal endorsement.
 */
async function writeParticipants(tx: Tx, policyId: string, input: PolicyInput) {
  const startDate = new Date(`${input.inceptionDate}T00:00:00Z`)
  if ((input.type === "Baru" || input.type === "Renewal") && input.placingSlipId) {
    // Limit manfaat PA ikut ke polis sebagai dasar peringatan klaim.
    const slip = await tx.placingSlip.findUnique({
      where: { id: input.placingSlipId },
      select: { paBenefitLimits: true, cob: { select: { name: true } } },
    })
    // Hanya peserta PA grup yang jadi daftar peserta polis (dasar klaim dan endorsement peserta).
    // Tertanggung slip Travel cukup di dokumen slip: klaim polis berdaftar peserta wajib memilih
    // peserta dan manfaat PA (Agus, 30 November 2026).
    const pa = slip != null && usesParticipants(normalizeCob(slip.cob.name))
    if (slip && pa) {
      await tx.policy.update({
        where: { id: policyId },
        data: { paBenefitLimits: effectivePaBenefitLimits(slip.paBenefitLimits) },
      })
    }
    const slipParticipants = pa
      ? await tx.slipParticipant.findMany({
          where: { slipId: input.placingSlipId },
          orderBy: { sortOrder: "asc" },
        })
      : []
    if (slipParticipants.length) {
      await tx.policyParticipant.createMany({
        data: slipParticipants.map((p, i) => ({
          policyId,
          name: p.name,
          idNumber: p.idNumber,
          birthDate: p.birthDate,
          gender: p.gender,
          position: p.position,
          level: p.level,
          workLocation: p.workLocation,
          sumInsured: p.sumInsured,
          beneficiary: p.beneficiary,
          sortOrder: i,
          startDate,
        })),
      })
    }
  }

  const changes = input.participantChanges
  if (input.type !== "Endorsement" || !input.parentPolicyId || !changes) return
  if (!changes.added.length && !changes.removedIds.length) return
  const ownerId = await rosterPolicyId(tx, input.parentPolicyId)
  if (changes.removedIds.length) {
    await assertNoLaterClaims(tx, { id: { in: changes.removedIds } }, startDate)
    const removed = await tx.policyParticipant.updateMany({
      where: {
        id: { in: changes.removedIds },
        policyId: ownerId,
        endDate: null,
        startDate: { lte: startDate },
      },
      data: { endDate: startDate, removedByPolicyId: policyId },
    })
    if (removed.count !== new Set(changes.removedIds).size) {
      throw new Error(
        "Sebagian peserta yang dikurangi tidak ditemukan, sudah berhenti, atau baru dijamin sesudah tanggal endorsement."
      )
    }
  }
  if (changes.added.length) {
    const last = await tx.policyParticipant.aggregate({
      where: { policyId: ownerId },
      _max: { sortOrder: true },
    })
    const base = (last._max.sortOrder ?? -1) + 1
    await tx.policyParticipant.createMany({
      data: changes.added.slice(0, PARTICIPANT_LIMITS.rows).map((p, i) => ({
        policyId: ownerId,
        name: p.name.trim().slice(0, PARTICIPANT_LIMITS.text),
        idNumber: participantText(p.idNumber),
        birthDate: p.birthDate ? new Date(`${p.birthDate}T00:00:00Z`) : null,
        gender: participantText(p.gender),
        position: participantText(p.position),
        level: participantText(p.level),
        workLocation: participantText(p.workLocation),
        sumInsured: new Prisma.Decimal(Math.max(0, p.sumInsured || 0)),
        beneficiary: participantText(p.beneficiary),
        sortOrder: base + i,
        startDate,
        addedByPolicyId: policyId,
      })),
    })
  }
}

/**
 * Tanggal peserta ikut tanggal mulai endorsement yang diedit; jenis dan polis induknya dikunci
 * karena pesertanya sudah tercatat di daftar polis induk itu.
 */
async function syncParticipantChanges(
  tx: Tx,
  policyId: string,
  before: PolicyRecord,
  input: PolicyInput
) {
  const changed = await tx.policyParticipant.count({
    where: { OR: [{ addedByPolicyId: policyId }, { removedByPolicyId: policyId }] },
  })
  if (!changed) return
  if (input.type !== "Endorsement" || input.parentPolicyId !== before.parentPolicyId) {
    throw new Error(
      "Endorsement ini sudah menambah atau mengurangi peserta, jadi jenis dan polis induknya tidak bisa diganti. Hapus lalu buat ulang endorsement-nya bila perlu."
    )
  }
  if (input.inceptionDate === before.inceptionDate) return
  const date = new Date(`${input.inceptionDate}T00:00:00Z`)
  const conflict = await tx.policyParticipant.count({
    where: {
      OR: [
        { removedByPolicyId: policyId, startDate: { gt: date } },
        { addedByPolicyId: policyId, endDate: { lt: date } },
      ],
    },
  })
  if (conflict) {
    throw new Error(
      "Tanggal mulai baru tidak cocok dengan peserta yang diubah endorsement ini: ada peserta yang dikurangi sebelum mulai dijamin, atau peserta tambahan yang sudah berhenti sebelum tanggal itu."
    )
  }
  await assertNoLaterClaims(tx, { removedByPolicyId: policyId }, date)
  const earlyClaim = await tx.claim.findFirst({
    where: { participant: { addedByPolicyId: policyId }, lossDate: { lt: date } },
    select: { claimNo: true, participant: { select: { name: true } } },
  })
  if (earlyClaim) {
    throw new Error(
      `${earlyClaim.participant?.name ?? "Peserta"} punya klaim ${earlyClaim.claimNo} dengan tanggal kejadian sebelum tanggal mulai baru.`
    )
  }
  await tx.policyParticipant.updateMany({
    where: { addedByPolicyId: policyId },
    data: { startDate: date },
  })
  await tx.policyParticipant.updateMany({
    where: { removedByPolicyId: policyId },
    data: { endDate: date },
  })
}

/** Daftar peserta dan limit manfaat polis pemilik daftar, untuk form klaim PA. */
export interface PolicyRoster {
  participants: PolicyParticipant[]
  benefitLimits: PaBenefitLimits
}

export async function getPolicyRoster(policyId: string): Promise<PolicyRoster> {
  if (!UUID_RE.test(policyId)) return { participants: [], benefitLimits: {} }
  const ownerId = await rosterPolicyId(prisma, policyId)
  const owner = await prisma.policy.findUnique({
    where: { id: ownerId },
    select: { paBenefitLimits: true },
  })
  return {
    participants: await listPolicyParticipants(ownerId),
    benefitLimits: effectivePaBenefitLimits(owner?.paBenefitLimits),
  }
}

/** Daftar peserta polis, dari polis pemilik daftarnya bila polis ini endorsement. */
export async function listPolicyParticipants(policyId: string): Promise<PolicyParticipant[]> {
  if (!UUID_RE.test(policyId)) return []
  const ownerId = await rosterPolicyId(prisma, policyId)
  const rows = await prisma.policyParticipant.findMany({
    where: { policyId: ownerId },
    orderBy: { sortOrder: "asc" },
    include: {
      addedBy: { select: { policyNo: true } },
      removedBy: { select: { policyNo: true } },
      claims: { select: { lossDate: true } },
    },
  })
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    idNumber: p.idNumber ?? undefined,
    birthDate: p.birthDate ? isoDate(p.birthDate) : null,
    gender: p.gender ?? undefined,
    position: p.position ?? undefined,
    level: p.level ?? undefined,
    workLocation: p.workLocation ?? undefined,
    sumInsured: Number(p.sumInsured),
    beneficiary: p.beneficiary ?? undefined,
    startDate: isoDate(p.startDate),
    endDate: p.endDate ? isoDate(p.endDate) : null,
    addedByPolicyNo: p.addedBy?.policyNo ?? null,
    removedByPolicyNo: p.removedBy?.policyNo ?? null,
    claimCount: p.claims.length,
    lastLossDate: p.claims.length
      ? isoDate(new Date(Math.max(...p.claims.map((c) => c.lossDate.getTime()))))
      : null,
  }))
}

/** Tanggal 1 bulan produksi "YYYY-MM" untuk kolom production_month. */
const monthDate = (month: string) => new Date(`${monthStartIso(month)}T00:00:00Z`)

/** Admin boleh merevisi dan mencatat produksi di bulan yang sudah ditutup (cut off tanggal 5). */
async function isAdminUser(tx: Tx, userId: string) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { roles: true, role: { select: { code: true } } },
  })
  const roles = user?.roles.length ? user.roles : user?.role ? [user.role.code] : []
  return roles.includes("admin")
}

/**
 * Bulan produksi polis baru (cut off tanggal 5, Harry dan Agus, 4 Desember 2026): otomatis dari
 * tanggal mulai, atau bulan dari kolom year's dan bulan prod LCH saat upload. Bulan yang sudah
 * ditutup hanya boleh dipilih Admin, misalnya untuk memasukkan data produksi lama.
 */
async function newProductionMonth(tx: Tx, input: PolicyInput, userId: string) {
  const today = todayIso()
  const month = input.productionMonth
  if (!month) return productionMonthFor(input.inceptionDate, today)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Bulan produksi tidak valid.")
  if (isMonthClosed(month, today) && !(await isAdminUser(tx, userId))) {
    throw new Error(
      `${closedMonthText(month)}. Kosongkan year's dan bulan prod LCH supaya masuk bulan produksi berjalan, atau minta Admin yang mengunggah.`
    )
  }
  return month
}

/**
 * Isian yang masih disimpan setelah bulan produksi polis ditutup (`AFTER_CUTOFF_FIELDS`):
 * administrasi dan klasifikasi report, bukan nilai produksi. Aturannya sama dengan `policyData`;
 * tipe polis tidak bisa diganti, jadi aturan per tipe memakai tipe tersimpan.
 */
async function afterCutoffData(tx: Tx, input: PolicyInput, before: PolicyRecord) {
  const policyNo = input.policyNo.trim()
  const duplicate = await tx.policy.findUnique({ where: { policyNo }, select: { id: true } })
  if (duplicate && duplicate.id !== before.id) throw new Error(`No. polis ${policyNo} sudah terdaftar.`)
  const efNotePolicyId = await findEfNotePolicyId(tx, input.efNotePolicyId)
  if (efNotePolicyId === before.id) {
    throw new Error("Polis nota EF MAG harus polis lain, bukan polis ini sendiri.")
  }
  const type = before.type
  return {
    policyNo,
    cobOjkClassId: await findCobOjkClassId(tx, input.cobOjkClassId),
    placementLocationId: await findPlacementLocationId(tx, input.placementLocationId),
    sourceId: await findSourceId(tx, input.sourceId),
    paymentModelId:
      type === "Baru" || type === "Renewal" ? await findPaymentModelId(tx, input.paymentModelId) : null,
    efNotePolicyId,
    groupingInsured: input.groupingInsured?.trim() || null,
    premiumPaidDate: input.premiumPaidDate ? new Date(input.premiumPaidDate) : null,
    remarks:
      type === "Endorsement" || type === "Cancellation" || type === "Deklarasi"
        ? input.remarks?.trim() || null
        : null,
    referralFeeRecipient: recipientData(input),
  } satisfies Prisma.PolicyUncheckedUpdateInput
}

/**
 * Nama penerima referral fee, isian bebas (Agus, 4 Desember 2026). Undefined membiarkan nilai
 * tersimpan, untuk pemanggil yang tidak mengirimnya.
 */
function recipientData(input: Pick<PolicyInput, "referralFeeRecipient">) {
  if (input.referralFeeRecipient === undefined) return undefined
  return input.referralFeeRecipient?.trim() || null
}

async function createPolicyIn(tx: Tx, input: PolicyInput, userId: string): Promise<PolicyRecord> {
  const { id } = await tx.policy.create({
    data: {
      ...(await checkedPolicyData(tx, input)),
      productionMonth: monthDate(await newProductionMonth(tx, input, userId)),
    },
    select: { id: true },
  })
  await writeInsurers(tx, id, input)
  await writeParticipants(tx, id, input)
  const record = await readPolicy(tx, id)
  await recordAudit(tx, {
    userId,
    entity: "policies",
    entityId: id,
    action: "Create",
    before: null,
    after: auditSnapshot(record),
  })
  return record
}

export async function createPolicy(input: PolicyInput, userId: string): Promise<PolicyRecord> {
  return prisma.$transaction((tx) => createPolicyIn(tx, input, userId))
}

/**
 * Banyak polis sekaligus, misalnya deklarasi MOP dari Excel: satu transaksi, jadi satu baris
 * gagal berarti tidak ada yang tersimpan dan file bisa diperbaiki lalu diunggah ulang.
 */
export async function createPolicies(
  inputs: PolicyInput[],
  userId: string
): Promise<PolicyRecord[]> {
  return prisma.$transaction(
    async (tx) => {
      const records: PolicyRecord[] = []
      for (const input of inputs) {
        try {
          records.push(await createPolicyIn(tx, input, userId))
        } catch (err) {
          // Bentrok unique key dijelaskan oleh pemanggil; pesan validasi diberi nomor sertifikatnya.
          if (err instanceof Prisma.PrismaClientKnownRequestError || !(err instanceof Error)) throw err
          throw new Error(`${input.policyNo}: ${err.message}`)
        }
      }
      return records
    },
    // Ratusan baris butuh lebih lama dari batas bawaan 5 detik.
    { maxWait: 10_000, timeout: 120_000 }
  )
}

export async function updatePolicy(
  id: string,
  input: PolicyInput,
  userId: string
): Promise<PolicyRecord> {
  return prisma.$transaction(async (tx) => {
    const before = await readPolicy(tx, id)
    const today = todayIso()
    const month = before.productionMonth ?? monthOf(before.inceptionDate)
    if (isMonthClosed(month, today) && !(await isAdminUser(tx, userId))) {
      // Bulan produksi sudah ditutup (cut off tanggal 5): nilai produksi tidak diubah, hanya isian
      // administrasi yang disimpan. Form polis juga mengunci isian nilai.
      await tx.policy.update({ where: { id }, data: await afterCutoffData(tx, input, before) })
    } else {
      // Tanggal mulai pindah ke bulan lain: bulan produksi dihitung ulang.
      const productionMonth =
        monthOf(input.inceptionDate) === monthOf(before.inceptionDate)
          ? month
          : productionMonthFor(input.inceptionDate, today)
      await tx.policy.update({
        where: { id },
        data: {
          ...(await checkedPolicyData(tx, input, id)),
          productionMonth: monthDate(productionMonth),
          // Kurs upload hanya berlaku untuk mata uang di file.
          ...(input.currency !== before.currency ? { exchangeRate: null } : {}),
        },
      })
      await writeInsurers(tx, id, input)
      await syncParticipantChanges(tx, id, before, input)
    }
    const record = await readPolicy(tx, id)
    await recordAudit(tx, {
      userId,
      entity: "policies",
      entityId: id,
      action: "Update",
      before: auditSnapshot(before),
      after: auditSnapshot(record),
    })
    return record
  })
}

export async function deletePolicy(id: string, userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.policy.findUnique({
      where: { id },
      include: {
        ...policyInclude,
        _count: {
          select: {
            claims: true,
            debitNotes: true,
            childPolicies: true,
            participants: { where: { endDate: null } },
          },
        },
      },
    })
    if (!existing) throw new Error("Polis tidak ditemukan.")
    const month = monthOf(isoDate(existing.productionMonth))
    if (isMonthClosed(month, todayIso()) && !(await isAdminUser(tx, userId))) {
      throw new Error(
        `${closedMonthText(month)}, jadi polis ini tidak dapat dihapus. Koreksi lewat endorsement atau pembatalan, atau minta Admin.`
      )
    }
    const { claims, debitNotes, childPolicies } = existing._count
    if (claims > 0) throw new Error("Polis sudah memiliki klaim dan tidak dapat dihapus.")
    if (debitNotes > 0) throw new Error("Polis sudah memiliki debit note dan tidak dapat dihapus.")
    if (childPolicies > 0) {
      throw new Error("Polis masih menjadi induk renewal, endorsement, atau pembatalan.")
    }

    // Peserta yang dikurangi endorsement ini aktif lagi; peserta tambahannya terhapus lewat foreign
    // key, kecuali sudah dikurangi endorsement lain supaya catatan pengurangannya tetap ada.
    const removedLater = await tx.policyParticipant.count({
      where: { addedByPolicyId: id, removedByPolicyId: { not: null } },
    })
    if (removedLater > 0) {
      throw new Error(
        "Peserta tambahan endorsement ini sudah dikurangi endorsement lain. Hapus endorsement pengurangan itu dulu."
      )
    }
    const addedClaims = await tx.claim.count({ where: { participant: { addedByPolicyId: id } } })
    if (addedClaims > 0) {
      throw new Error("Peserta tambahan endorsement ini sudah punya klaim, jadi endorsement tidak dapat dihapus.")
    }
    await tx.policyParticipant.updateMany({
      where: { removedByPolicyId: id },
      data: { endDate: null, removedByPolicyId: null },
    })
    await tx.policy.delete({ where: { id } })
    await deleteStoredFiles(tx, existing.files.map((f) => f.filePath))
    await recordAudit(tx, {
      userId,
      entity: "policies",
      entityId: id,
      action: "Delete",
      before: auditSnapshot(toPolicyRecord(existing, new Map())),
      after: null,
    })
  })
}

/**
 * Berkas baru selalu jadi versi berikutnya dari jenisnya (Polis, Premium
 * Note, atau Commission Note); versi lama tidak diganti.
 */
export async function addPolicyFile(
  policyId: string,
  fileId: string,
  userId: string,
  kind: PolicyFileKind = "Policy"
): Promise<PolicyRecord> {
  return prisma.$transaction(async (tx) => {
    await assertClaimableFile(tx, fileId, "policy_file", userId)
    const locked = await tx.$queryRaw<{ policy_no: string }[]>`
      SELECT policy_no FROM policies WHERE id = ${policyId}::uuid FOR UPDATE`
    if (locked.length === 0) throw new Error("Polis tidak ditemukan.")

    const last = await tx.policyFile.aggregate({
      where: { policyId, kind },
      _max: { version: true },
    })
    const previous = last._max.version
    const stored = await tx.storedFile.findUniqueOrThrow({
      where: { id: fileId },
      select: { fileName: true },
    })
    const created = await tx.policyFile.create({
      data: {
        policyId,
        kind,
        version: (previous ?? 0) + 1,
        fileName: stored.fileName,
        filePath: storedFilePath(fileId),
        uploadedBy: userId,
      },
    })
    // Jenis berkas tidak berubah, jadi dicatat lewat context; recordAudit
    // hanya menyimpan field before/after yang nilainya berubah.
    await recordAudit(tx, {
      userId,
      entity: "policies",
      entityId: policyId,
      action: "Update",
      before: { softcopyVersion: previous },
      after: { softcopyVersion: created.version, softcopyFile: created.fileName },
      context: { policyNo: locked[0].policy_no, policyFileKind: policyFileKindLabel(kind) },
    })
    return readPolicy(tx, policyId)
  })
}

export async function seedInitialPoliciesIfEmpty(): Promise<number> {
  if (!shouldSeedMockData()) return 0
  if ((await prisma.policy.count()) > 0) return 0
  await seedInitialClientsIfEmpty()

  // Parents first so endorsements can resolve parentPolicyId.
  const ordered = [...MOCK_POLICIES].sort(
    (a, b) => Number(a.parentPolicyId != null) - Number(b.parentPolicyId != null)
  )
  let created = 0
  for (const mock of ordered) {
    try {
      await prisma.$transaction(async (tx) => {
        const data = await policyData(tx, mock)
        const { id } = await tx.policy.create({
          data: {
            ...data,
            productionMonth: monthDate(monthOf(mock.inceptionDate)),
            endorsementSeq: await endorsementSeqFor(tx, mock.type, data.parentPolicyId),
          },
          select: { id: true },
        })
        await writeInsurers(tx, id, mock)
        // Softcopy contoh tidak dibuat: tanpa isi berkas, barisnya hanya
        // menampilkan versi yang tidak bisa dibuka. Softcopy diunggah user.
      })
      created++
    } catch (err) {
      console.error(`[seedInitialPoliciesIfEmpty] Failed seeding ${mock.policyNo}`, err)
    }
  }
  return created
}
