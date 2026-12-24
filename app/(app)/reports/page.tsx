import type { Metadata } from "next"

import { PageHeader, PageShell } from "@/components/layout/page-header"
import { ExportButtons } from "@/components/shared/table-toolbar"
import { ReportView } from "@/components/reports/report-view"
import { canSeeReportClaims } from "@/lib/access"
import { todayIso } from "@/lib/date"
import { parseReportFilter, reportRange } from "@/lib/report-range"
import { listClaims } from "@/lib/server/claims"
import { getOperationalReport } from "@/lib/server/operational-report"
import { requireAccess } from "@/lib/server/session"

export const metadata: Metadata = { title: "Report Operational — LCH Insurance Brokers" }

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireAccess("/reports")
  const today = todayIso()
  const filter = parseReportFilter(await searchParams, today)
  const range = reportRange(filter, today)
  // Data klaim tidak diambil untuk pengguna yang tidak boleh melihatnya.
  const [report, claims] = await Promise.all([
    getOperationalReport(range, filter, today),
    canSeeReportClaims(user.roles) ? listClaims({ lossDate: range }) : null,
  ])

  return (
    <PageShell>
      <PageHeader
        title="Report Operational"
        description="Laporan periodik produksi, polis, dan klaim"
        actions={<ExportButtons />}
      />
      <ReportView report={report} claims={claims} filter={filter} range={range} />
    </PageShell>
  )
}
