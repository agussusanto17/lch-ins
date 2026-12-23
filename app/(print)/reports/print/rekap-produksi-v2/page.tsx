import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { DocumentShell } from "@/components/documents/document-shell"
import { ProductionRecapPdf } from "@/components/reports/production-recap-pdf"
import { canDownloadFullRecap } from "@/lib/access"
import { FX } from "@/lib/calc"
import { todayIso } from "@/lib/date"
import { recapAccountRows, recapRows } from "@/lib/production-recap"
import { recapPdfReport } from "@/lib/production-recap-pdf"
import { recapFileName, reportForRoles, REPORTS, reportPeriodError } from "@/lib/report-catalog"
import { listProductionRecap } from "@/lib/server/production-recap"
import { currentUser, requireAccess } from "@/lib/server/session"

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>

const REPORT = REPORTS.find((r) => r.id === "rekap-produksi-v2")

/** Periode dan akun dari alamat halaman; akun kosong berarti semua akun. */
async function readScope(searchParams: SearchParams) {
  const sp = await searchParams
  const text = (value: string | string[] | undefined) => (typeof value === "string" ? value : "")
  const scope = { start: text(sp.start), end: text(sp.end), account: text(sp.account).trim() || null }
  return { scope, problem: reportPeriodError(scope.start, scope.end) }
}

/**
 * Judul tab jadi nama file default "Save as PDF". Role dengan Excel lengkap memakai nama file Excel
 * versi 2, supaya tidak tertukar dengan Excel Rekap Produksi yang angkanya berbeda.
 */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams
}): Promise<Metadata> {
  const { scope, problem } = await readScope(searchParams)
  if (problem) return { title: "Rekap Produksi — LCH Insurance Brokers" }
  const user = await currentUser()
  const name = canDownloadFullRecap(user?.roles) ? "rekap-produksi-v2" : "rekap-produksi"
  return { title: recapFileName(name, scope) }
}

/**
 * PDF Rekap Produksi Versi 2 (Harry dan Agus, 22 Desember 2026), dibuka dari dialog Report. Terbuka
 * untuk semua role yang melihat menu Report; Excel-nya hanya untuk role Report Lengkap
 * (`productionRecapAction`). Angkanya dari baris Excel versi 2 yang sama.
 */
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  if (!REPORT) notFound()
  const user = await requireAccess(REPORT.access)
  const report = reportForRoles(REPORT, user.roles)
  if (!report) notFound()
  const { scope, problem } = await readScope(searchParams)
  const rows = problem ? [] : recapRows(await listProductionRecap(scope.start, scope.end), FX, 2)
  return (
    <DocumentShell plain wide backHref="/report-excel">
      {problem ? (
        <p role="alert" className="py-8 text-center text-sm text-destructive">
          {problem}
        </p>
      ) : (
        <ProductionRecapPdf
          title={report.title}
          report={recapPdfReport(recapAccountRows(rows, scope.account))}
          scope={scope}
          dateBasis={report.dateBasis}
          printedOn={todayIso()}
        />
      )}
    </DocumentShell>
  )
}
