import "server-only"

import { MAG_FEE_SUB_ACCOUNT } from "@/lib/calc"
import type { Policy, SlipPart } from "@/lib/data/types"
import { POLICY_TYPE_CODES, systemValueFromRow } from "@/lib/form-options"
import { normalizeCob } from "@/lib/format"
import type { Prisma } from "@/lib/generated/prisma/client"
import { usesOpenCover } from "@/lib/open-cover"
import { escapeLike, splitPolicyLabel } from "@/lib/policy-filter"
import type { ExistingDeclarations, ExistingPolicy } from "@/lib/policy-import"
import { parseSlipPart } from "@/lib/policy-parts"
import { prisma } from "@/lib/prisma"
import { loadCancelledPolicies } from "@/lib/server/cancelled-policies"
import { getPolicyById, rosterPolicyId } from "@/lib/server/policies"

/**
 * Data polis untuk form dan dialog upload, dimuat saat dibutuhkan (23 Desember 2026): daftar polis
 * lengkap tidak lagi ikut dikirim bersama halaman.
 */

const isoDate = (d: Date) => d.toISOString().slice(0, 10)

/** Pilihan yang tampil sekaligus di pencarian polis. */
export const POLICY_OPTION_LIMIT = 30

/** Tingkat turunan yang ditelusuri, sama dengan `rosterPolicyId`. */
const MAX_DEPTH = 20

export interface PolicyOption {
  id: string
  policyNo: string
  insuredName: string
}

export interface PolicyOptions {
  options: PolicyOption[]
  /** Masih ada polis cocok yang tidak dikirim. */
  more: boolean
}

/** Cocokkan no. polis atau tertanggung; teks pilihan yang disunting dicocokkan per kolom. */
export function policyTextWhere(query: string): Prisma.PolicyWhereInput {
  const contains = (text: string) => ({ contains: escapeLike(text), mode: "insensitive" as const })
  const { policyNo, insuredName } = splitPolicyLabel(query)
  return insuredName === null
    ? { OR: [{ policyNo: contains(policyNo) }, { insuredName: contains(policyNo) }] }
    : { policyNo: contains(policyNo), insuredName: contains(insuredName) }
}

/** Kegunaan pilihan polis di form polis. */
export type PolicyOptionUse =
  /** Polis induk renewal, endorsement, dan pembatalan. */
  | "parent"
  /** Polis MOP untuk deklarasi. */
  | "declaration"
  /** Polis nota EF MAG: polis Baru atau Renewal yang memakai MAG. */
  | "efNote"

/**
 * Polis induk MOP: polis Baru atau Renewal dari slip open cover yang Quoted atau Closed, sama dengan
 * slip yang ikut dimuat halaman Policy Database.
 */
async function openCoverMasters() {
  const rows = await prisma.policy.findMany({
    where: {
      policyType: { code: { in: [POLICY_TYPE_CODES.Baru, POLICY_TYPE_CODES.Renewal] } },
      placingSlip: { openCover: true, kind: "Placing", status: { in: ["Quoted", "Closed"] } },
    },
    select: { id: true, policyNo: true, placingSlip: { select: { cob: { select: { name: true } } } } },
  })
  return rows.filter((r) =>
    usesOpenCover({ cob: normalizeCob(r.placingSlip?.cob.name), openCover: true })
  )
}

/**
 * Pilihan polis untuk form polis, berakhir paling akhir lebih dulu. `keepId` adalah polis yang sudah
 * tersimpan di isian itu: tetap ada walau sekarang tidak memenuhi syarat, misalnya sudah dibatalkan.
 */
export async function searchPolicyOptions({
  use,
  query,
  excludeId,
  keepId,
}: {
  use: PolicyOptionUse
  query: string
  /** Polis yang sedang diedit. */
  excludeId: string | null
  keepId: string | null
}): Promise<PolicyOptions> {
  const allowed: Prisma.PolicyWhereInput[] = []
  if (use === "efNote") {
    allowed.push(
      { policyType: { code: { in: [POLICY_TYPE_CODES.Baru, POLICY_TYPE_CODES.Renewal] } } },
      { insurers: { some: { insurer: { feeSubAccount: { code: MAG_FEE_SUB_ACCOUNT } } } } }
    )
  } else {
    // Polis yang sudah dibatalkan tidak bisa dipilih lagi.
    allowed.push({ id: { notIn: [...(await loadCancelledPolicies()).keys()] } })
    allowed.push(
      use === "declaration"
        ? { id: { in: (await openCoverMasters()).map((p) => p.id) } }
        : {
            // Deklarasi tidak menjadi induk polis lain.
            policyType: {
              code: { notIn: [POLICY_TYPE_CODES.Cancellation, POLICY_TYPE_CODES.Deklarasi] },
            },
          }
    )
  }
  const rows = await prisma.policy.findMany({
    where: {
      AND: [
        excludeId ? { id: { not: excludeId } } : {},
        keepId ? { OR: [{ AND: allowed }, { id: keepId }] } : { AND: allowed },
        query.trim() ? policyTextWhere(query) : {},
      ],
    },
    select: { id: true, policyNo: true, insuredName: true },
    orderBy: [{ expiryDate: "desc" }, { policyNo: "asc" }],
    take: POLICY_OPTION_LIMIT + 1,
  })
  return { options: rows.slice(0, POLICY_OPTION_LIMIT), more: rows.length > POLICY_OPTION_LIMIT }
}

/** Endorsement dan pembatalan di bawah polis-polis ini, termasuk yang induknya endorsement. */
export async function listPolicyChanges(rootIds: string[]) {
  const load = (ids: string[]) =>
    prisma.policy.findMany({
      where: {
        parentPolicyId: { in: ids },
        policyType: { code: { in: [POLICY_TYPE_CODES.Endorsement, POLICY_TYPE_CODES.Cancellation] } },
      },
      select: {
        id: true,
        parentPolicyId: true,
        premium: true,
        sumInsured: true,
        policyType: { select: { code: true, name: true } },
      },
    })
  const rows: Awaited<ReturnType<typeof load>> = []
  let ids = rootIds
  for (let depth = 0; ids.length && depth < MAX_DEPTH; depth++) {
    const level = await load(ids)
    rows.push(...level)
    ids = level.map((r) => r.id)
  }
  return rows.map((r) => ({
    id: r.id,
    parentPolicyId: r.parentPolicyId,
    type: systemValueFromRow(POLICY_TYPE_CODES, r.policyType, "Baru"),
    premium: Number(r.premium),
    sumInsured: Number(r.sumInsured),
  }))
}

/** Polis induk yang dipilih di form polis beserta keluarganya. */
export interface PolicyFamily {
  parent: Policy
  /** Polis asal, pemilik daftar peserta dan rate, walau induknya endorsement lain. */
  roster: Policy
  /** Endorsement polis asal, dasar usulan pengembalian premi pembatalan. */
  endorsements: { id: string; premium: number; sumInsured: number }[]
}

export async function getPolicyFamily(parentId: string): Promise<PolicyFamily | null> {
  const parent = await getPolicyById(parentId)
  if (!parent) return null
  const rosterId = await rosterPolicyId(prisma, parentId)
  const [roster, changes] = await Promise.all([
    rosterId === parentId ? parent : getPolicyById(rosterId),
    listPolicyChanges([rosterId]),
  ])
  return {
    parent,
    roster: roster ?? parent,
    endorsements: changes
      .filter((c) => c.type === "Endorsement")
      .map(({ id, premium, sumInsured }) => ({ id, premium, sumInsured })),
  }
}

/** Polis yang memakai placing slip, supaya slip yang sudah jadi polis tidak ditawarkan lagi. */
export interface SlipUse {
  id: string
  placingSlipId: string
  slipPart: SlipPart | null
}

/** Deklarasi tidak ikut: slip open cover tidak dipilih di form, dan deklarasinya ribuan. */
export async function listSlipUses(): Promise<SlipUse[]> {
  const rows = await prisma.policy.findMany({
    where: {
      placingSlipId: { not: null },
      NOT: { policyType: { code: POLICY_TYPE_CODES.Deklarasi } },
    },
    select: { id: true, placingSlipId: true, slipPart: true },
  })
  return rows.flatMap((r) =>
    r.placingSlipId
      ? [{ id: r.id, placingSlipId: r.placingSlipId, slipPart: parseSlipPart(r.slipPart) }]
      : []
  )
}

/** Polis yang sudah ada, pembanding file di dialog Upload Excel. */
export interface PolicyImportExisting {
  /** Semua polis selain deklarasi. */
  policies: ExistingPolicy[]
  declarations: ExistingDeclarations[]
  mopPolicyNos: string[]
}

export async function listImportExisting(): Promise<PolicyImportExisting> {
  const declaration = { policyType: { code: POLICY_TYPE_CODES.Deklarasi } }
  const [rows, declarations, masters] = await Promise.all([
    prisma.policy.findMany({
      where: { NOT: declaration },
      select: {
        id: true,
        policyNo: true,
        insuredName: true,
        inceptionDate: true,
        expiryDate: true,
        currencyCode: true,
        premium: true,
        slipPart: true,
        parentPolicyId: true,
        previousPolicyNo: true,
        placingSlipId: true,
        policyType: { select: { code: true, name: true } },
        cob: { select: { name: true } },
        insurers: {
          select: { insurer: { select: { name: true } } },
          where: { position: { code: "leader" } },
        },
      },
      // Urutan nomor di keterangan polis yang isinya sama.
      orderBy: { policyNo: "asc" },
    }),
    prisma.policy.findMany({
      where: declaration,
      select: { policyNo: true, parentPolicyId: true, previousPolicyNo: true },
    }),
    openCoverMasters(),
  ])
  const byParent = new Map<string, ExistingDeclarations>()
  for (const { policyNo, ...parent } of declarations) {
    const key = parent.parentPolicyId ?? `no:${parent.previousPolicyNo ?? ""}`
    const group = byParent.get(key)
    if (group) group.policyNos.push(policyNo)
    else byParent.set(key, { ...parent, policyNos: [policyNo] })
  }
  return {
    policies: rows.map((r) => ({
      id: r.id,
      policyNo: r.policyNo,
      type: systemValueFromRow(POLICY_TYPE_CODES, r.policyType, "Baru"),
      insuredName: r.insuredName,
      cob: normalizeCob(r.cob.name),
      insurer: r.insurers[0]?.insurer.name ?? "",
      inceptionDate: isoDate(r.inceptionDate),
      expiryDate: isoDate(r.expiryDate),
      currency: r.currencyCode,
      premium: Number(r.premium),
      slipPart: parseSlipPart(r.slipPart),
      parentPolicyId: r.parentPolicyId,
      previousPolicyNo: r.previousPolicyNo,
      placingSlipId: r.placingSlipId,
    })),
    declarations: [...byParent.values()],
    mopPolicyNos: masters.map((m) => m.policyNo),
  }
}

/** No. polis di Policy Database, pembanding file di dialog Upload deklarasi satu polis MOP. */
export interface PolicyNumbers {
  all: string[]
  /** Deklarasi yang sudah tercatat di polis MOP itu. */
  declarations: string[]
}

export async function listPolicyNumbers(masterId: string): Promise<PolicyNumbers> {
  const rows = await prisma.policy.findMany({
    select: { policyNo: true, parentPolicyId: true, policyType: { select: { code: true } } },
  })
  return {
    all: rows.map((r) => r.policyNo),
    declarations: rows
      .filter((r) => r.parentPolicyId === masterId && r.policyType.code === POLICY_TYPE_CODES.Deklarasi)
      .map((r) => r.policyNo),
  }
}

/** No. polis ini sudah dipakai polis lain, tanpa membedakan huruf besar dan kecil. */
export async function isPolicyNoTaken(policyNo: string, selfId: string | null): Promise<boolean> {
  const row = await prisma.policy.findFirst({
    where: {
      policyNo: { equals: escapeLike(policyNo.trim()), mode: "insensitive" },
      ...(selfId ? { id: { not: selfId } } : {}),
    },
    select: { id: true },
  })
  return row !== null
}
