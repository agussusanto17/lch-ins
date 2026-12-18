import type { Metadata } from "next"

import { PageHeader, PageShell } from "@/components/layout/page-header"
import { ReportCatalog } from "@/components/reports/report-catalog"
import { requireAccess } from "@/lib/server/session"

export const metadata: Metadata = { title: "Report Finance — LCH Insurance Brokers" }

export default async function FinanceReportsPage() {
  await requireAccess("/finance/reports")
  return (
    <PageShell>
      <PageHeader
        title="Report Finance"
        description="Pilih report finance, isi periodenya, lalu file Excel langsung terunduh."
      />
      <ReportCatalog menu="/finance/reports" />
    </PageShell>
  )
}
