import "server-only"

import {
  additionalDiscountIdr,
  feeIdr,
  type ProductionExtra,
  type ProductionSum,
} from "@/lib/data/analytics"
import { normalizeCob } from "@/lib/format"
import { Prisma } from "@/lib/generated/prisma/client"
import { prisma } from "@/lib/prisma"
import { listPolicies } from "@/lib/server/policies"
import { policyTypeIds } from "@/lib/server/policy-list"

/**
 * Produksi yang dijumlah database untuk Dashboard dan Report Operational (23 Desember 2026). Rupiah,
 * PPN, dan fee tetap dihitung lib/data/analytics, jadi rumusnya satu untuk angka per polis dan totalnya.
 */

/** Tanggal mulai polis, tanggal awal dan akhir ikut dihitung. */
export interface ProductionRange {
  start: string
  end: string
}

export const inceptionWhere = (range: ProductionRange): Prisma.PolicyWhereInput => ({
  inceptionDate: { gte: new Date(range.start), lte: new Date(range.end) },
})

/** Syarat SQL untuk `productionSums`; tabel polisnya bernama `p`. */
export const inceptionSql = (range: ProductionRange) =>
  Prisma.sql`p.inception_date BETWEEN ${range.start}::date AND ${range.end}::date`

/** Polis yang masih berjalan pada `today`: belum berakhir dan tidak dibatalkan. */
export const inForceSql = (today: string, cancelled: ReadonlyMap<string, string>) =>
  Prisma.sql`p.expiry_date >= ${today}::date AND NOT p.id = ANY(${[...cancelled.keys()]}::uuid[])`

export async function productionSums(where: Prisma.Sql): Promise<ProductionSum[]> {
  const [types, rows] = await Promise.all([
    policyTypeIds(),
    prisma.$queryRaw<
      {
        month: string
        cob: string
        insurer: string | null
        typeId: string
        currency: string
        exchangeRate: Prisma.Decimal | null
        includeVat: boolean
        policies: number
        premium: Prisma.Decimal
        brokerage: Prisma.Decimal
        sumInsured: Prisma.Decimal
      }[]
    >`
      SELECT to_char(p.inception_date, 'YYYY-MM') AS month,
        c.name AS cob,
        leader.name AS insurer,
        p.policy_type_id AS "typeId",
        p.currency_code AS currency,
        p.exchange_rate AS "exchangeRate",
        p.include_vat AS "includeVat",
        count(*)::int AS policies,
        sum(p.premium) AS premium,
        sum(p.premium * p.brokerage_pct / 100) AS brokerage,
        sum(p.sum_insured) AS "sumInsured"
      FROM policies p
      JOIN classes_of_business c ON c.id = p.cob_id
      -- Leader semua polis diambil sekaligus: mencarinya per polis sepuluh kali lebih lambat.
      LEFT JOIN (
        SELECT DISTINCT ON (pi.policy_id) pi.policy_id, i.name
        FROM policy_insurers pi
        JOIN insurers i ON i.id = pi.insurer_id
        JOIN lookup_values role ON role.id = pi.position_id
        ORDER BY pi.policy_id, (role.code = 'leader') DESC, pi.share_pct DESC
      ) leader ON leader.policy_id = p.id
      WHERE ${where}
      GROUP BY 1, 2, 3, 4, 5, 6, 7`,
  ])
  return rows.map((r) => ({
    month: r.month,
    cob: normalizeCob(r.cob),
    insurer: r.insurer ?? "",
    type: types.get(r.typeId) ?? "Baru",
    currency: r.currency,
    exchangeRate: r.exchangeRate == null ? null : Number(r.exchangeRate),
    includeVat: r.includeVat,
    policies: r.policies,
    premium: Number(r.premium),
    brokerage: Number(r.brokerage),
    sumInsured: Number(r.sumInsured),
  }))
}

/**
 * Additional fee dan additional discount dihitung per polis, karena PPN-nya dibulatkan per asuransi. Yang
 * dimuat hanya polis yang punya salah satunya.
 */
export async function productionExtras(range: ProductionRange): Promise<ProductionExtra[]> {
  const policies = await listPolicies({
    where: {
      ...inceptionWhere(range),
      OR: [
        { additionalFee: { not: 0 } },
        { additionalDiscountPct: { not: 0 } },
        { insurers: { some: { additionalFeePct: { not: 0 } } } },
      ],
    },
  })
  return policies.map((p) => ({
    cob: p.cob,
    insurer: p.insurer,
    fee: feeIdr(p),
    additionalDiscount: additionalDiscountIdr(p),
  }))
}
