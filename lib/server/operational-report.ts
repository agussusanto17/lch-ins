import "server-only"

import { grossPremium } from "@/lib/calc"
import {
  additionalDiscountIdr,
  brokerageIdr,
  feeIdr,
  monthlyProduction,
  productionBy,
  productionTotal,
  type MonthlyProductionRow,
  type Production,
} from "@/lib/data/analytics"
import { policyStatus } from "@/lib/data/policy-status"
import { POLICY_TYPES } from "@/lib/data/reference"
import type { PolicyStatus, PolicyType } from "@/lib/data/types"
import { POLICY_TYPE_CODES } from "@/lib/form-options"
import { prisma } from "@/lib/prisma"
import { unlinkedParentNo } from "@/lib/policy-parent"
import { duplicateFlags } from "@/lib/production-duplicates"
import { listPolicies, type PolicyRecord } from "@/lib/server/policies"
import { policyListOrder } from "@/lib/server/policy-list"
import {
  inceptionSql,
  inceptionWhere,
  productionExtras,
  productionSums,
  type ProductionRange,
} from "@/lib/server/production-summary"
import type { Paging } from "@/lib/url-query"

/** Satu baris tabel dan export Polis di Report Operational. */
export interface ReportPolicyRow {
  id: string
  policyNo: string
  insuredName: string
  cob: string
  type: PolicyType
  inceptionDate: string
  expiryDate: string
  currency: string
  /** Mata uang polis. */
  grossPremium: number
  discount: number
  /** IDR sebelum PPN. */
  brokerage: number
  fee: number
  additionalDiscountPct: number
  additionalDiscount: number
  status: PolicyStatus
  /** Tanda polis yang kemungkinan tercatat dua kali; kosong bila tidak. */
  duplicate: string
}

/** Produksi satu periode: polis yang mulai berlaku di periode itu. */
export interface OperationalReport {
  total: Production
  typeCounts: Record<PolicyType, number>
  cob: (Production & { name: string })[]
  insurers: (Production & { name: string })[]
  /** Produksi per bulan untuk tahun akhir periode. */
  trend: MonthlyProductionRow[]
  duplicateCount: number
  rows: ReportPolicyRow[]
  /** Halaman yang tampil; nomor di URL bisa melewati halaman terakhir. */
  page: number
}

function toReportRow(p: PolicyRecord, today: string, duplicates: ReadonlyMap<string, string>): ReportPolicyRow {
  return {
    id: p.id,
    policyNo: p.policyNo,
    insuredName: p.insuredName,
    cob: p.cob,
    type: p.type,
    inceptionDate: p.inceptionDate,
    expiryDate: p.expiryDate,
    currency: p.currency,
    grossPremium: grossPremium(p),
    discount: p.discountAmount ?? 0,
    brokerage: brokerageIdr(p),
    fee: feeIdr(p),
    additionalDiscountPct: p.additionalDiscountPct ?? 0,
    additionalDiscount: additionalDiscountIdr(p),
    status: policyStatus(p, today),
    duplicate: duplicates.get(p.id) ?? "",
  }
}

/**
 * Tanda dobel per id polis (Agus, 22 November 2026); datanya tetap tampil dan dihitung. Aturannya di
 * `duplicateFlags`. Database hanya memilih calonnya, yaitu nomor yang sama tanpa tanda baca, atau
 * tanggal, mata uang, dan premi yang sama. Deklarasi cukup dicek nomornya, karena no. sertifikat bagian
 * dari isinya.
 */
async function duplicateNotes(range: ProductionRange): Promise<Map<string, string>> {
  const candidates = await prisma.$queryRaw<{ id: string }[]>`
    WITH scope AS MATERIALIZED (
      SELECT p.id, p.inception_date, p.expiry_date, p.currency_code, p.premium,
        upper(regexp_replace(p.policy_no, '[^[:alnum:]]+', '', 'g')) AS number,
        t.code <> ${POLICY_TYPE_CODES.Deklarasi} AND p.premium <> 0 AS by_content
      FROM policies p
      JOIN lookup_values t ON t.id = p.policy_type_id
      WHERE ${inceptionSql(range)}
    )
    SELECT id FROM scope
    WHERE number IN (SELECT number FROM scope GROUP BY number HAVING count(*) > 1)
      OR (by_content AND (inception_date, expiry_date, currency_code, premium) IN (
        SELECT inception_date, expiry_date, currency_code, premium
        FROM scope
        WHERE by_content
        GROUP BY 1, 2, 3, 4
        HAVING count(*) > 1
      ))`
  if (!candidates.length) return new Map()
  const policies = await listPolicies({
    where: { id: { in: candidates.map((c) => c.id) } },
    orderBy: policyListOrder,
  })
  const flags = duplicateFlags(
    policies.map((p) => ({ ...p, parent: p.parentPolicyId ?? unlinkedParentNo(p) }))
  )
  return new Map(policies.flatMap((p, i) => (flags[i] ? [[p.id, flags[i]] as const] : [])))
}

export async function getOperationalReport(
  range: ProductionRange,
  paging: Paging,
  today: string
): Promise<OperationalReport> {
  const trendYear = Number(range.end.slice(0, 4))
  const [sums, yearSums, extras, duplicates] = await Promise.all([
    productionSums(inceptionSql(range)),
    productionSums(inceptionSql({ start: `${trendYear}-01-01`, end: `${trendYear}-12-31` })),
    productionExtras(range),
    duplicateNotes(range),
  ])
  const total = productionTotal(sums, extras)
  const page = Math.min(paging.page, Math.max(1, Math.ceil(total.policies / paging.pageSize)))
  const rows = await listPolicies({
    where: inceptionWhere(range),
    orderBy: policyListOrder,
    skip: (page - 1) * paging.pageSize,
    take: paging.pageSize,
  })
  return {
    total,
    typeCounts: Object.fromEntries(
      POLICY_TYPES.map((type) => [
        type,
        sums.reduce((count, s) => count + (s.type === type ? s.policies : 0), 0),
      ])
    ) as Record<PolicyType, number>,
    cob: productionBy("cob", sums, extras),
    insurers: productionBy("insurer", sums, extras),
    trend: monthlyProduction(yearSums, trendYear),
    duplicateCount: duplicates.size,
    rows: rows.map((p) => toReportRow(p, today, duplicates)),
    page,
  }
}

/** Export tab Polis: id sesuai urutan tabel dan tanda dobelnya, barisnya diambil per kelompok. */
export async function listReportPolicyIds(
  range: ProductionRange
): Promise<{ ids: string[]; duplicates: Record<string, string> }> {
  const [rows, duplicates] = await Promise.all([
    prisma.policy.findMany({
      where: inceptionWhere(range),
      select: { id: true },
      orderBy: policyListOrder,
    }),
    duplicateNotes(range),
  ])
  return { ids: rows.map((r) => r.id), duplicates: Object.fromEntries(duplicates) }
}

/** Baris export satu kelompok id, urutannya mengikuti `ids`; tanda dobelnya diisi pemanggil. */
export async function listReportPolicyRows(ids: string[], today: string): Promise<ReportPolicyRow[]> {
  const policies = await listPolicies({ where: { id: { in: ids } } })
  const byId = new Map(policies.map((p) => [p.id, toReportRow(p, today, new Map())]))
  return ids.flatMap((id) => byId.get(id) ?? [])
}
