import "server-only"

import type { ClientBranch } from "@/lib/data/types"
import type { Prisma } from "@/lib/generated/prisma/client"
import { wibDate } from "@/lib/date"
import {
  BRANCH_SOURCE_CODES,
  CLIENT_BRANCH_CODES,
  POLICY_TYPE_CODES,
  systemValueFromRow,
} from "@/lib/form-options"
import { prisma } from "@/lib/prisma"
import { unlinkedParentNo } from "@/lib/policy-parent"
import { cleanInstallments } from "@/lib/premium-installments"
import { monthOf, monthStartIso } from "@/lib/production-cutoff"
import { recapAccount, recapObject, type RecapPolicy } from "@/lib/production-recap"

const isoDate = (d: Date) => d.toISOString().slice(0, 10)

const recapInclude = {
  client: {
    select: {
      name: true,
      spilProgram: true,
      groupingInsured: { select: { name: true } },
      clientType: { select: { name: true } },
      branch: { select: { code: true } },
      insurerCodes: { select: { code: true, insurer: { select: { name: true } } } },
    },
  },
  cob: { select: { code: true, name: true } },
  coverType: { select: { code: true, name: true } },
  policyType: { select: { code: true, name: true } },
  parentPolicy: {
    select: {
      policyNo: true,
      inceptionDate: true,
      expiryDate: true,
      groupingInsured: true,
      efNotePolicyId: true,
      cobOjkClass: { select: { name: true } },
      placementLocation: { select: { name: true } },
      source: { select: { code: true, name: true } },
      paymentModel: { select: { name: true } },
      policyType: { select: { code: true, name: true } },
      parentPolicy: {
        select: {
          groupingInsured: true,
          cobOjkClass: { select: { name: true } },
          placementLocation: { select: { name: true } },
          source: { select: { code: true, name: true } },
          paymentModel: { select: { name: true } },
        },
      },
    },
  },
  placingSlip: {
    select: {
      slipNo: true,
      openCover: true,
      source: { select: { code: true, name: true } },
      // Objek pertanggungan untuk kolom Object; Section 2 (TPL) dan limit bukan objek.
      items: {
        where: { kind: "Interest", isLimitOnly: false, OR: [{ sectionNo: null }, { sectionNo: 1 }] },
        select: { description: true },
        orderBy: { sortOrder: "asc" },
      },
    },
  },
  cobOjkClass: { select: { name: true } },
  placementLocation: { select: { name: true } },
  source: { select: { code: true, name: true } },
  paymentModel: { select: { name: true } },
  insurers: {
    select: {
      sharePct: true,
      additionalFeePct: true,
      additionalFeeIncludeVat: true,
      insurer: { select: { name: true, feeSubAccount: { select: { name: true, code: true } } } },
      position: { select: { code: true } },
    },
    orderBy: { sharePct: "desc" },
  },
} satisfies Prisma.PolicyInclude

type RecapPolicyRow = Prisma.PolicyGetPayload<{ include: typeof recapInclude }>

/** Polis nota EF MAG: isian polis, atau polis induk untuk endorsement, pembatalan, dan deklarasi. */
function efNotePolicyIdOf(row: RecapPolicyRow) {
  const type = systemValueFromRow(POLICY_TYPE_CODES, row.policyType, "Baru")
  if (row.efNotePolicyId || type === "Baru" || type === "Renewal") return row.efNotePolicyId
  return row.parentPolicy?.efNotePolicyId ?? null
}

/**
 * Polis yang bulan produksinya di periode, dengan data yang dibutuhkan rekap produksi format LCH
 * (lihat `lib/production-recap.ts`). Bulan produksi memakai cut off tanggal 5
 * (lib/production-cutoff.ts); periode dibulatkan ke bulan penuh. Dipakai juga Reserve Basis dan
 * Laporan MOM.
 */
export async function listProductionRecap(start: string, end: string): Promise<RecapPolicy[]> {
  const branchSource = await branchSourceLookup()
  const rows = await prisma.policy.findMany({
    where: {
      productionMonth: { gte: new Date(monthStartIso(monthOf(start))), lte: new Date(end) },
    },
    include: recapInclude,
    orderBy: [{ productionMonth: "asc" }, { inceptionDate: "asc" }, { policyNo: "asc" }],
  })
  // Polis nota EF MAG untuk Rekap Produksi versi 2; bisa di luar periode (4 Desember 2026).
  const noteIds = [...new Set(rows.map(efNotePolicyIdOf).filter((id): id is string => Boolean(id)))]
  const notes = noteIds.length
    ? await prisma.policy.findMany({ where: { id: { in: noteIds } }, include: recapInclude })
    : []
  const noteById = new Map(notes.map((n) => [n.id, toRecapPolicy(n, branchSource)]))
  return rows.map((row) => {
    const noteId = efNotePolicyIdOf(row)
    return { ...toRecapPolicy(row, branchSource), efNote: noteId ? (noteById.get(noteId) ?? null) : null }
  })
}

/**
 * Data rekap polis per id, untuk sheet Data Produksi Loss Ratio per Asuransi (Agus, 18 Desember
 * 2026). Polis nota EF MAG tidak dimuat karena hanya dipakai Rekap Produksi versi 2.
 */
export async function recapPoliciesById(ids: readonly string[]): Promise<Record<string, RecapPolicy>> {
  if (!ids.length) return {}
  const branchSource = await branchSourceLookup()
  const rows = await prisma.policy.findMany({ where: { id: { in: [...ids] } }, include: recapInclude })
  return Object.fromEntries(rows.map((row) => [row.id, toRecapPolicy(row, branchSource)]))
}

/**
 * Semua akun (kolom Grouping Insured rekap) yang punya polis, untuk pilihan Akun di dialog Rekap
 * Produksi (Agus, 23 Desember 2026).
 */
export async function listRecapAccounts(): Promise<string[]> {
  const rows = await prisma.policy.findMany({
    select: {
      insuredName: true,
      groupingInsured: true,
      client: { select: { name: true, groupingInsured: { select: { name: true } } } },
      parentPolicy: {
        select: { groupingInsured: true, parentPolicy: { select: { groupingInsured: true } } },
      },
    },
  })
  const accounts = rows.map((row) =>
    recapAccount({
      groupingInsured: groupingInsuredOf(row),
      clientName: row.client?.name ?? null,
      insuredName: row.insuredName,
    })
  )
  return [...new Set(accounts)].sort((a, b) => a.localeCompare(b, "id"))
}

/**
 * Grouping Insured polis. Endorsement, pembatalan, dan deklarasi yang kosong memakai grouping polis
 * induknya; polis yang tetap kosong memakai Grouping Insured klien di Database Klien (4 Desember
 * 2026).
 */
function groupingInsuredOf(row: {
  groupingInsured: string | null
  parentPolicy: {
    groupingInsured: string | null
    parentPolicy: { groupingInsured: string | null } | null
  } | null
  client: { groupingInsured: { name: string } | null } | null
}): string | null {
  return (
    row.groupingInsured?.trim() ||
    row.parentPolicy?.groupingInsured?.trim() ||
    row.parentPolicy?.parentPolicy?.groupingInsured?.trim() ||
    row.client?.groupingInsured?.name.trim() ||
    null
  )
}

/** Source per cabang klien, untuk slip yang Source-nya kosong (MoM review Phase 1, 17 November 2026). */
async function branchSourceLookup() {
  const sources = await prisma.source.findMany({ select: { code: true, name: true } })
  return (branchCode: string | null | undefined) => {
    const branch =
      (Object.keys(CLIENT_BRANCH_CODES) as ClientBranch[]).find(
        (b) => CLIENT_BRANCH_CODES[b] === branchCode
      ) ?? "Jakarta"
    return sources.find((s) => s.code === BRANCH_SOURCE_CODES[branch]) ?? null
  }
}

function toRecapPolicy(
  row: RecapPolicyRow,
  branchSource: (branchCode: string | null | undefined) => { code: string | null; name: string } | null
): RecapPolicy {
  const parent = row.parentPolicy
  const type = systemValueFromRow(POLICY_TYPE_CODES, row.policyType, "Baru")
  const parentType = parent ? systemValueFromRow(POLICY_TYPE_CODES, parent.policyType, "Baru") : null
  // Source slip, lalu isian polis dari upload atau form (tim finance LCH, 23 Desember 2026) atau polis
  // induknya. Selain itu Source cabang kliennya.
  const source =
    row.placingSlip?.source ??
    row.source ??
    parent?.source ??
    parent?.parentPolicy?.source ??
    branchSource(row.client?.branch?.code)
  return {
    policyNo: row.policyNo,
    // Polis induk yang belum ada di sistem tetap ditulis dari nomornya di file upload.
    parentPolicyNo: parent?.policyNo ?? unlinkedParentNo({ ...row, type }),
    openCoverMaster:
      Boolean(row.placingSlip?.openCover) && (type === "Baru" || type === "Renewal"),
    slipNo: row.placingSlip?.slipNo ?? null,
    type,
    endorsementSeq: row.endorsementSeq,
    insuredName: row.insuredName,
    clientName: row.client?.name ?? null,
    clientId: row.clientId,
    clientType: row.client?.clientType.name ?? null,
    clientCodes: Object.fromEntries(
      (row.client?.insurerCodes ?? []).map((c) => [c.insurer.name, c.code])
    ),
    sourceCode: source?.code ?? null,
    sourceName: source?.name ?? null,
    cobCode: row.cob.code,
    cobName: row.cob.name,
    coverCode: row.coverType?.code ?? null,
    coverName: row.coverType?.name ?? row.typeOfCover ?? null,
    // Endorsement, pembatalan, dan deklarasi ditulis dengan periode polis induknya.
    periodStart: isoDate(parent?.inceptionDate ?? row.inceptionDate),
    periodEnd: isoDate(parent?.expiryDate ?? row.expiryDate),
    productionDate: isoDate(row.inceptionDate),
    productionMonth: monthOf(isoDate(row.productionMonth)),
    recordedDate: wibDate(row.createdAt),
    paidDate: row.premiumPaidDate ? isoDate(row.premiumPaidDate) : null,
    currency: row.currencyCode,
    exchangeRate: row.exchangeRate == null ? null : Number(row.exchangeRate),
    premium: Number(row.premium),
    discount: Number(row.discountAmount),
    additionalDiscountPct: Number(row.additionalDiscountPct),
    adminCost: Number(row.adminCost),
    stampDuty: Number(row.stampDuty),
    premiumInstallments: cleanInstallments(row.premiumInstallments),
    clientPremium: row.clientPremium == null ? null : Number(row.clientPremium),
    sumInsured: Number(row.sumInsured),
    // Diisi di polis Baru dan Renewal; endorsement, pembatalan, dan deklarasi mengikuti polis
    // induknya (Harry, 4 Desember 2026).
    paymentModel:
      type === "Baru" || type === "Renewal"
        ? (row.paymentModel?.name ?? null)
        : parentType === "Baru" || parentType === "Renewal"
          ? (parent?.paymentModel?.name ?? null)
          : (parent?.parentPolicy?.paymentModel?.name ?? null),
    brokeragePct: Number(row.brokeragePct),
    remarks: row.remarks,
    groupingInsured: groupingInsuredOf(row),
    object: recapObject(
      (row.placingSlip?.items ?? []).map((i) => i.description),
      row.riskLocation
    ),
    // Endorsement, pembatalan, dan deklarasi yang belum diisi memakai isian polis induknya.
    cobOjkClass:
      row.cobOjkClass?.name ??
      parent?.cobOjkClass?.name ??
      parent?.parentPolicy?.cobOjkClass?.name ??
      null,
    placementLocation:
      row.placementLocation?.name ??
      parent?.placementLocation?.name ??
      parent?.parentPolicy?.placementLocation?.name ??
      null,
    spilProgram: row.client?.spilProgram ?? false,
    slipPart: row.slipPart,
    commissionShareSgPct: Number(row.commissionShareSgPct),
    referralFeePct: Number(row.referralFeePct),
    referralFeeRecipient: row.referralFeeRecipient,
    includeVat: row.includeVat,
    // Pendapatan dan beban lain dari upload Per Polis (2 Desember 2026).
    other: {
      sponsorship: Number(row.sponsorshipAmount),
      cashback: Number(row.cashbackAmount),
      commissionExpense: Number(row.commissionExpenseAmount),
      referralFee: Number(row.referralFeeAmount),
      lchPremiumExpense: Number(row.lchPremiumExpenseAmount),
    },
    insurers: row.insurers.map((i) => ({
      insurer: i.insurer.name,
      share: Number(i.sharePct),
      additionalFeePct: Number(i.additionalFeePct),
      additionalFeeIncludeVat: i.additionalFeeIncludeVat,
      feeSubAccount: i.insurer.feeSubAccount?.name ?? null,
      feeSubAccountCode: i.insurer.feeSubAccount?.code ?? null,
      leader: i.position.code === "leader",
    })),
  }
}
