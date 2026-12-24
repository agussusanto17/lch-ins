import "server-only"

import { grossPremium, policyIdr } from "@/lib/calc"
import {
  ALL_CREATED,
  createdPeriodItems,
  createdRange,
  knownCreatedPeriod,
} from "@/lib/created-period"
import { EXPIRING_WINDOW_DAYS } from "@/lib/data/policy-status"
import { POLICY_TYPES } from "@/lib/data/reference"
import type { Policy, PolicyType } from "@/lib/data/types"
import { addDays } from "@/lib/date"
import { POLICY_TYPE_CODES, systemValueFromRow } from "@/lib/form-options"
import { normalizeCob } from "@/lib/format"
import type { Prisma } from "@/lib/generated/prisma/client"
import { escapeLike, type PolicyFilter } from "@/lib/policy-filter"
import { prisma } from "@/lib/prisma"
import { loadCancelledPolicies } from "@/lib/server/cancelled-policies"
import {
  UUID_RE,
  listPolicies,
  policyInclude,
  toPolicyRecord,
} from "@/lib/server/policies"
import type { Paging } from "@/lib/url-query"

/**
 * Daftar Policy Database per halaman (23 Desember 2026): filter, jumlah per tab, dan total premi
 * dihitung database, dan hanya baris yang tampil yang dikirim ke browser.
 */

/** Polis rujukan secukupnya untuk ditampilkan. */
export interface PolicyRef {
  policyNo: string
  insuredName: string
}

export interface PolicyListRow extends Policy {
  parentPolicy: PolicyRef | null
  efNotePolicy: PolicyRef | null
  /** Klaim dan polis turunan menahan tombol hapus. */
  claimCount: number
  childCount: number
  /** Hanya di baris export: model pembayaran premi, juga yang mengikuti polis induknya. */
  paymentModelName?: string
  /** Hanya di baris export: no. polis nota EF MAG, juga yang mengikuti polis induknya. */
  efNotePolicyNo?: string
}

export interface PolicyListPage {
  rows: PolicyListRow[]
  /** Halaman yang tampil; nomor di URL bisa melewati halaman terakhir. */
  page: number
  /** Jumlah polis di tab ini. */
  total: number
  /** Jumlah per tipe untuk label tab, sebelum disaring tipenya. */
  typeCounts: Record<PolicyType, number>
  /** Total Gross Premium tab ini, setara IDR. */
  premiumIdr: number
  /** Bulan yang ada polisnya, "YYYY-MM", untuk pilihan filter bulan dibuat. */
  createdMonths: string[]
}

const refSelect = { select: { policyNo: true, insuredName: true } } as const

const listInclude = {
  ...policyInclude,
  parentPolicy: refSelect,
  efNotePolicy: refSelect,
  _count: {
    select: {
      participants: { where: { endDate: null } },
      claims: true,
      childPolicies: true,
    },
  },
} satisfies Prisma.PolicyInclude

/** Urutan daftar polis: yang paling lama berlaku dulu. */
export const policyListOrder: Prisma.PolicyOrderByWithRelationInput[] = [
  { expiryDate: "desc" },
  { createdAt: "desc" },
  // Satu kelompok upload punya waktu dibuat yang sama; tanpa nomor, urutannya bisa berpindah halaman.
  { policyNo: "asc" },
]

function toListRow(
  row: Prisma.PolicyGetPayload<{ include: typeof listInclude }>,
  cancelled: ReadonlyMap<string, string>
): PolicyListRow {
  return {
    ...toPolicyRecord(row, cancelled),
    parentPolicy: row.parentPolicy,
    efNotePolicy: row.efNotePolicy,
    claimCount: row._count.claims,
    childCount: row._count.childPolicies,
  }
}

/** Aturan yang sama dengan `policyStatus`: batal lebih dulu, lalu sisa hari sampai berakhir. */
function statusWhere(
  status: PolicyFilter["status"],
  cancelled: ReadonlyMap<string, string>,
  today: string
): Prisma.PolicyWhereInput[] {
  if (status === "all") return []
  const cancelledIds = [...cancelled.keys()]
  if (status === "Cancelled") return [{ id: { in: cancelledIds } }]
  const start = new Date(today)
  const end = new Date(addDays(today, EXPIRING_WINDOW_DAYS))
  return [
    { id: { notIn: cancelledIds } },
    {
      expiryDate:
        status === "Expired" ? { lt: start } : status === "Expiring" ? { gte: start, lte: end } : { gt: end },
    },
  ]
}

/** No. polis sebelumnya atau no. polis induk yang belum ada di sistem ikut dicari. */
function searchWhere(search: string): Prisma.PolicyWhereInput[] {
  const q = search.trim()
  if (!q) return []
  const contains = { contains: escapeLike(q), mode: "insensitive" as const }
  return [
    {
      OR: [
        { policyNo: contains },
        { insuredName: contains },
        { riskLocation: contains },
        { previousPolicyNo: contains },
        // Asuransi yang tampil di tabel adalah leadernya.
        { insurers: { some: { position: { code: "leader" }, insurer: { name: contains } } } },
      ],
    },
  ]
}

async function cobWhere(cob: string): Promise<Prisma.PolicyWhereInput[]> {
  if (cob === "all") return []
  const rows = await prisma.classOfBusiness.findMany({ select: { id: true, name: true } })
  // Beberapa nama master bisa tampil sebagai satu COB, lihat `normalizeCob`.
  return [{ cobId: { in: rows.filter((r) => normalizeCob(r.name) === cob).map((r) => r.id) } }]
}

/** Tipe polis per id lookup; dicocokkan lewat kode, jadi nama yang diganti di Master Data aman. */
export async function policyTypeIds(): Promise<Map<string, PolicyType>> {
  const rows = await prisma.lookupValue.findMany({
    where: { lookupType: "policy_type" },
    select: { id: true, code: true, name: true },
  })
  return new Map(rows.map((r) => [r.id, systemValueFromRow(POLICY_TYPE_CODES, r, "Baru")]))
}

async function createdMonths(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ month: string }[]>`
    SELECT DISTINCT to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS month FROM policies`
  return rows.map((r) => r.month)
}

/** Syarat tabel: `base` untuk hitungan tab, `where` ditambah tipe tabnya. */
async function listScope(filter: PolicyFilter, today: string) {
  const [cancelled, types, months, cob] = await Promise.all([
    loadCancelledPolicies(),
    policyTypeIds(),
    createdMonths(),
    cobWhere(filter.cob),
  ])
  const created = knownCreatedPeriod(createdPeriodItems(months), filter.created)
  const base: Prisma.PolicyWhereInput = {
    AND: [
      ...cob,
      ...statusWhere(filter.status, cancelled, today),
      ...(filter.file === "all"
        ? []
        : [{ files: filter.file === "uploaded" ? { some: { kind: "Policy" as const } } : { none: { kind: "Policy" as const } } }]),
      ...(created === ALL_CREATED ? [] : [{ createdAt: createdRange(created) }]),
      ...searchWhere(filter.search),
    ],
  }
  const where: Prisma.PolicyWhereInput =
    filter.tab === "all"
      ? base
      : {
          AND: [
            base,
            { policyTypeId: { in: [...types].filter(([, type]) => type === filter.tab).map(([id]) => id) } },
          ],
        }
  return { cancelled, types, months, base, where }
}

export async function listPolicyPage(filter: PolicyFilter, today: string): Promise<PolicyListPage> {
  const { cancelled, types, months, base, where } = await listScope(filter, today)
  const [byType, byCurrency] = await Promise.all([
    prisma.policy.groupBy({ by: ["policyTypeId"], where: base, _count: { _all: true } }),
    prisma.policy.groupBy({
      by: ["currencyCode", "exchangeRate"],
      where,
      _count: { _all: true },
      _sum: { premium: true },
    }),
  ])

  const typeCounts = Object.fromEntries(POLICY_TYPES.map((t) => [t, 0])) as Record<PolicyType, number>
  for (const row of byType) typeCounts[types.get(row.policyTypeId) ?? "Baru"] += row._count._all

  const total = byCurrency.reduce((sum, row) => sum + row._count._all, 0)
  const page = Math.min(filter.page, Math.max(1, Math.ceil(total / filter.pageSize)))
  const rows = await prisma.policy.findMany({
    where,
    include: listInclude,
    orderBy: policyListOrder,
    skip: (page - 1) * filter.pageSize,
    take: filter.pageSize,
  })
  return {
    rows: rows.map((row) => toListRow(row, cancelled)),
    page,
    total,
    typeCounts,
    premiumIdr: byCurrency.reduce(
      (sum, row) =>
        sum +
        policyIdr(grossPremium({ premium: Number(row._sum.premium ?? 0) }), {
          currency: row.currencyCode,
          exchangeRate: row.exchangeRate == null ? null : Number(row.exchangeRate),
        }),
      0
    ),
    createdMonths: months,
  }
}

/** Satu polis dari tautan `/policies?policy=<id>`. */
export async function getPolicyListRow(id: string): Promise<PolicyListRow | null> {
  if (!UUID_RE.test(id)) return null
  const row = await prisma.policy.findUnique({ where: { id }, include: listInclude })
  return row ? toListRow(row, await loadCancelledPolicies()) : null
}

/** Baris tabel Polis di detail klien. */
export type ClientPolicyRow = Pick<
  Policy,
  "id" | "policyNo" | "type" | "expiryDate" | "premium" | "currency" | "cancelled"
>

export interface ClientPolicyPage {
  rows: ClientPolicyRow[]
  total: number
}

export async function listClientPolicies(
  clientId: string,
  { page, pageSize }: Paging
): Promise<ClientPolicyPage> {
  const where = { clientId }
  const [rows, total] = await Promise.all([
    listPolicies({
      where,
      orderBy: policyListOrder,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.policy.count({ where }),
  ])
  return {
    rows: rows.map(({ id, policyNo, type, expiryDate, premium, currency, cancelled }) => ({
      id,
      policyNo,
      type,
      expiryDate,
      premium,
      currency,
      cancelled,
    })),
    total,
  }
}

/** Id semua polis yang cocok dengan filter, urut seperti di tabel, untuk export per kelompok. */
export async function listPolicyIds(filter: PolicyFilter, today: string): Promise<string[]> {
  const { where } = await listScope(filter, today)
  const rows = await prisma.policy.findMany({ where, select: { id: true }, orderBy: policyListOrder })
  return rows.map((r) => r.id)
}

/** Isian yang mengikuti polis induk bila kosong di perubahan dan deklarasi. */
const inheritedSelect = {
  policyType: { select: { code: true, name: true } },
  paymentModel: { select: { name: true } },
  efNotePolicy: { select: { policyNo: true } },
} satisfies Prisma.PolicySelect

const exportInclude = {
  ...listInclude,
  paymentModel: { select: { name: true } },
  parentPolicy: {
    select: {
      ...refSelect.select,
      ...inheritedSelect,
      parentPolicy: { select: inheritedSelect },
    },
  },
} satisfies Prisma.PolicyInclude

/** Baris export untuk satu kelompok id, urutannya mengikuti `ids`. */
export async function listPolicyExportRows(ids: string[]): Promise<PolicyListRow[]> {
  const [rows, cancelled] = await Promise.all([
    prisma.policy.findMany({ where: { id: { in: ids } }, include: exportInclude }),
    loadCancelledPolicies(),
  ])
  const isMaster = (row: { policyType: { code: string | null; name: string } }) => {
    const type = systemValueFromRow(POLICY_TYPE_CODES, row.policyType, "Baru")
    return type === "Baru" || type === "Renewal"
  }
  const byId = new Map(
    rows.map((row) => {
      const { parentPolicy: parent } = row
      // Model pembayaran premi diisi di polis Baru dan Renewal; endorsement, pembatalan, dan
      // deklarasi mengikuti polis induknya (Harry, 4 Desember 2026).
      const payer = [row, parent, parent?.parentPolicy].find((p) => p && isMaster(p))
      const record: PolicyListRow = {
        ...toListRow(
          {
            ...row,
            parentPolicy: parent && { policyNo: parent.policyNo, insuredName: parent.insuredName },
          },
          cancelled
        ),
        paymentModelName: payer?.paymentModel?.name ?? "",
        efNotePolicyNo: (row.efNotePolicy ?? (isMaster(row) ? null : parent?.efNotePolicy))?.policyNo ?? "",
      }
      return [row.id, record]
    })
  )
  return ids.flatMap((id) => byId.get(id) ?? [])
}
