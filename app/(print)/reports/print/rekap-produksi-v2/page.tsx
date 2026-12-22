import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { DocumentShell } from "@/components/documents/document-shell"
import { ProductionRecapPdf } from "@/components/reports/production-recap-pdf"
import { FX } from "@/lib/calc"
import { todayIso } from "@/lib/date"
import { recapRows } from "@/lib/production-recap"
import { recapPdfReport } from "@/lib/production-recap-pdf"
import { REPORTS, reportPeriodError } from "@/lib/report-catalog"
import { listProductionRecap } from "@/lib/server/production-recap"
import { requireAccess } from "@/lib/server/session"

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>

const REPORT = REPORTS.find((r) => r.id === "rekap-produksi-v2")

async function readPeriod(searchParams: SearchParams) {
  const sp = await searchParams
  const start = typeof sp.start === "string" ? sp.start : ""
  const end = typeof sp.end === "string" ? sp.end : ""
  return { start, end, problem: reportPeriodError(start, end) }
}

/** Judul tab jadi nama file default "Save as PDF": sama dengan nama file Excel-nya. */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams
}): Promise<Metadata> {
  const { start, end, problem } = await readPeriod(searchParams)
  return {
    title: problem
      ? "Rekap Produksi Versi 2 — LCH Insurance Brokers"
      : `rekap-produksi-v2-${start}-sd-${end}`,
  }
}

/**
 * PDF Rekap Produksi Versi 2 (Harry dan Agus, 22 Desember 2026), dibuka dari dialog Report dengan
 * format PDF. Hak aksesnya sama dengan unduhan Excel (`productionRecapAction`), dan angkanya dari
 * baris Excel versi 2 yang sama.
 */
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  if (!REPORT) notFound()
  await requireAccess(REPORT.access)
  const { start, end, problem } = await readPeriod(searchParams)
  return (
    <DocumentShell plain wide backHref="/report-excel">
      {problem ? (
        <p role="alert" className="py-8 text-center text-sm text-destructive">
          {problem}
        </p>
      ) : (
        <ProductionRecapPdf
          report={recapPdfReport(recapRows(await listProductionRecap(start, end), FX, 2))}
          period={{ start, end }}
          dateBasis={REPORT.dateBasis}
          printedOn={todayIso()}
        />
      )}
    </DocumentShell>
  )
}
