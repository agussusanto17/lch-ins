import "server-only"

import { toIdr } from "@/lib/calc"
import {
  isOpenClaim,
  monthlyProduction,
  premiumIdr,
  productionBy,
  productionTotal,
  type MonthlyProductionRow,
} from "@/lib/data/analytics"
import { yearMonth } from "@/lib/date"
import { CLAIM_STATUS_CODES, systemValueFromRow } from "@/lib/form-options"
import { prisma } from "@/lib/prisma"
import { DASHBOARD_RENEWAL_PERIOD } from "@/lib/renewal"
import { loadCancelledPolicies } from "@/lib/server/cancelled-policies"
import { listPolicies, renewalWhere } from "@/lib/server/policies"
import { inForceSql, inceptionSql, productionSums } from "@/lib/server/production-summary"

/** Selebihnya dibuka di Renewal Notice lewat "Lihat semua". */
const RENEWAL_LIMIT = 10

export interface DashboardRenewal {
  id: string
  policyNo: string
  insuredName: string
  cob: string
  expiryDate: string
  /** Gross Premium dalam IDR. */
  premium: number
}

/** Angka Dashboard. Daftar polis dan kliennya tidak dikirim ke browser. */
export interface DashboardSummary {
  clients: number
  activeClients: number
  newClients: number
  draftSlips: number
  openClaims: number
  claimOutstanding: number
  activePolicies: number
  /** Polis Baru yang mulai berlaku tahun ini. */
  newPoliciesYtd: number
  /** Gross Premium dan brokerage polis yang masih berjalan, dalam IDR. */
  premium: number
  brokerage: number
  monthly: MonthlyProductionRow[]
  cob: { cob: string; premium: number }[]
  renewals: DashboardRenewal[]
  renewalCount: number
}

export async function getDashboardSummary(
  today: string,
  { allRenewals = false }: { allRenewals?: boolean } = {}
): Promise<DashboardSummary> {
  const { year } = yearMonth(today)
  const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00+07:00`)
  const cancelled = await loadCancelledPolicies()
  const renewal = renewalWhere(today, Number(DASHBOARD_RENEWAL_PERIOD), cancelled)
  const [
    clients,
    activeClients,
    newClients,
    draftSlips,
    claims,
    inForce,
    thisYear,
    renewals,
    renewalCount,
  ] = await Promise.all([
    prisma.client.count(),
    prisma.client.count({ where: { status: { name: "Active" } } }),
    prisma.client.count({ where: { createdAt: { gte: monthStart } } }),
    prisma.placingSlip.count({ where: { status: "Draft" } }),
    prisma.claim.findMany({
      select: {
        status: { select: { code: true, name: true } },
        claimedAmount: true,
        estimatedLoss: true,
        currencyCode: true,
      },
    }),
    productionSums(inForceSql(today, cancelled)),
    productionSums(inceptionSql({ start: `${year}-01-01`, end: `${year}-12-31` })),
    listPolicies(
      {
        where: renewal,
        orderBy: [{ expiryDate: "asc" }, { policyNo: "asc" }],
        take: allRenewals ? undefined : RENEWAL_LIMIT,
      },
      cancelled
    ),
    prisma.policy.count({ where: renewal }),
  ])

  const openClaims = claims.filter((c) =>
    isOpenClaim({ status: systemValueFromRow(CLAIM_STATUS_CODES, c.status, "Outstanding") })
  )
  const active = productionTotal(inForce)
  return {
    clients,
    activeClients,
    newClients,
    draftSlips,
    openClaims: openClaims.length,
    claimOutstanding: openClaims.reduce(
      (sum, c) => sum + toIdr(Number(c.claimedAmount) || Number(c.estimatedLoss), c.currencyCode),
      0
    ),
    activePolicies: active.policies,
    newPoliciesYtd: productionTotal(thisYear.filter((s) => s.type === "Baru")).policies,
    premium: active.premium,
    brokerage: active.brokerage,
    monthly: monthlyProduction(thisYear, year),
    cob: productionBy("cob", inForce).map((c) => ({ cob: c.name, premium: c.premium })),
    renewals: renewals.map((p) => ({
      id: p.id,
      policyNo: p.policyNo,
      insuredName: p.insuredName,
      cob: p.cob,
      expiryDate: p.expiryDate,
      premium: premiumIdr(p),
    })),
    renewalCount,
  }
}
