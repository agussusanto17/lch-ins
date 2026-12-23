import "server-only"

import { CLAIM_STATUS_CODES, POLICY_TYPE_CODES, systemValueFromRow } from "@/lib/form-options"
import {
  attachmentStart,
  type LossRatioReportData,
  type LrAttachment,
  type LrClaim,
  type LrPolicy,
} from "@/lib/loss-ratio-report"
import { prisma } from "@/lib/prisma"
import { claimStatistics } from "@/lib/server/claim-statistics"
import { recapPoliciesById } from "@/lib/server/production-recap"

const isoDate = (d: Date) => d.toISOString().slice(0, 10)

/**
 * Data report loss ratio: polis yang tahun polisnya (polis Baru/Renewal induk) mulai di periode,
 * beserta endorsement, pembatalan, dan deklarasinya, serta klaimnya. Klaim yang tercatat di polis
 * perubahan ikut ke polis induk tahun polisnya. `attachment` menambah data lampiran tahun terakhir
 * periode (sheet Data Produksi dan Klaim Loss Ratio per Asuransi).
 */
export async function listLossRatioReport(
  start: string,
  end: string,
  options: { attachment?: boolean } = {}
): Promise<LossRatioReportData> {
  const rows = await prisma.policy.findMany({
    select: {
      id: true,
      policyNo: true,
      parentPolicyId: true,
      inceptionDate: true,
      currencyCode: true,
      exchangeRate: true,
      premium: true,
      discountAmount: true,
      brokeragePct: true,
      includeVat: true,
      insuredName: true,
      groupingInsured: true,
      client: { select: { name: true, groupingInsured: { select: { name: true } } } },
      policyType: { select: { code: true, name: true } },
      cob: { select: { code: true, name: true } },
      insurers: {
        select: {
          sharePct: true,
          additionalFeePct: true,
          additionalFeeIncludeVat: true,
          insurer: { select: { name: true, feeSubAccount: { select: { code: true } } } },
        },
        orderBy: { sharePct: "desc" },
      },
    },
  })
  const byId = new Map(rows.map((r) => [r.id, r]))
  const typeOf = (r: (typeof rows)[number]) => systemValueFromRow(POLICY_TYPE_CODES, r.policyType, "Baru")
  // Endorsement, pembatalan, dan deklarasi ikut tahun polis induknya; Renewal membuka tahun baru.
  const rootOf = (id: string) => {
    let current = byId.get(id)
    for (let i = 0; current && i < 20; i++) {
      const type = typeOf(current)
      if (type === "Baru" || type === "Renewal" || !current.parentPolicyId) return current
      const parent = byId.get(current.parentPolicyId)
      if (!parent) return current
      current = parent
    }
    return current
  }

  const policies: LrPolicy[] = []
  for (const r of rows) {
    const root = rootOf(r.id)
    if (!root) continue
    const yearStart = isoDate(root.inceptionDate)
    if (yearStart < start || yearStart > end) continue
    policies.push({
      id: r.id,
      rootId: root.id,
      yearStart,
      policyNo: r.policyNo,
      type: typeOf(r),
      cobCode: r.cob.code,
      cob: r.cob.name.toUpperCase(),
      // Akun = grouping insured polis induk (Team LCH: "D BEST GROUP", "SPIL Warehouse"), lalu
      // Grouping Insured kliennya bila polis induk belum diisi (4 Desember 2026).
      account:
        root.groupingInsured?.trim() ||
        root.client?.groupingInsured?.name.trim() ||
        root.client?.name?.trim() ||
        root.insuredName.trim(),
      currency: r.currencyCode,
      exchangeRate: r.exchangeRate == null ? null : Number(r.exchangeRate),
      premium: Number(r.premium),
      discount: Number(r.discountAmount),
      brokeragePct: Number(r.brokeragePct),
      includeVat: r.includeVat,
      insurers: r.insurers.map((i) => ({
        insurer: i.insurer.name,
        share: Number(i.sharePct),
        additionalFeePct: Number(i.additionalFeePct),
        additionalFeeIncludeVat: i.additionalFeeIncludeVat,
        feeSubAccountCode: i.insurer.feeSubAccount?.code ?? null,
      })),
    })
  }

  const inRange = new Set(policies.map((p) => p.rootId))
  const claimRows = await prisma.claim.findMany({
    select: {
      id: true,
      claimNo: true,
      policyId: true,
      paidAmount: true,
      adjusterFeeAmount: true,
      salvageAmount: true,
      currencyCode: true,
      status: { select: { code: true, name: true } },
    },
  })
  const claims: LrClaim[] = []
  for (const c of claimRows) {
    if (!c.policyId) continue
    const root = rootOf(c.policyId)
    if (!root || !inRange.has(root.id)) continue
    claims.push({
      id: c.id,
      claimNo: c.claimNo,
      rootId: root.id,
      status: systemValueFromRow(CLAIM_STATUS_CODES, c.status, "Outstanding"),
      paidAmount: Number(c.paidAmount),
      adjusterFeeAmount: Number(c.adjusterFeeAmount),
      salvageAmount: Number(c.salvageAmount),
      currency: c.currencyCode,
    })
  }
  if (!options.attachment) return { policies, claims }
  return { policies, claims, attachment: await listAttachment(policies, claims, attachmentStart(start, end)) }
}

/**
 * Lampiran seperti Excel produksi MAG (Agus, 18 Desember 2026): data rekap polis dan register klaim
 * tahun polis lampiran, yaitu baris tahun terakhir (as at) di sheet COMPAR.
 */
async function listAttachment(
  policies: readonly LrPolicy[],
  claims: readonly LrClaim[],
  start: string
): Promise<LrAttachment> {
  const roots = new Set(policies.filter((p) => p.id === p.rootId && p.yearStart >= start).map((p) => p.id))
  const claimNos = claims.filter((c) => roots.has(c.rootId)).map((c) => c.claimNo)
  const [recap, register] = await Promise.all([
    recapPoliciesById(policies.filter((p) => p.yearStart >= start).map((p) => p.id)),
    claimStatistics({ claimNo: { in: claimNos } }),
  ])
  return { start, policies: recap, claims: register.claims, statusLabels: register.statusLabels }
}
