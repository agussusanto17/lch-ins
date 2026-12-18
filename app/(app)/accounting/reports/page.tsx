import type { Metadata } from "next"

import { PageHeader, PageShell } from "@/components/layout/page-header"
import { ReportCatalog } from "@/components/reports/report-catalog"
import { requireAccess } from "@/lib/server/session"

export const metadata: Metadata = { title: "Report Akuntansi — LCH Insurance Brokers" }

export default async function AccountingReportsPage() {
  await requireAccess("/accounting/reports")
  return (
    <PageShell>
      <PageHeader
        title="Report Akuntansi"
        description="Pilih report akuntansi, isi periodenya, lalu file Excel langsung terunduh."
      />
      <ReportCatalog menu="/accounting/reports" />
    </PageShell>
  )
}
