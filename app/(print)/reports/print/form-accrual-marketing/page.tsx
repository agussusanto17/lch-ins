import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { DocumentShell } from "@/components/documents/document-shell"
import { MarketingAccrualForms } from "@/components/reports/marketing-accrual-form"
import { MarketingAccrualWordButton } from "@/components/reports/marketing-accrual-word-button"
import { todayIso } from "@/lib/date"
import { LETTERHEAD_COMPANY } from "@/lib/document-dates"
import { dateShort } from "@/lib/format"
import { accrualFileName, type AccrualFormMeta } from "@/lib/marketing-accrual"
import { REPORTS, reportPeriodError } from "@/lib/report-catalog"
import { listMarketingAccrualForms } from "@/lib/server/marketing-accrual"
import { requireAccess } from "@/lib/server/session"

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>

const REPORT = REPORTS.find((r) => r.id === "form-accrual-marketing")

async function readPeriod(searchParams: SearchParams) {
  const sp = await searchParams
  const start = typeof sp.start === "string" ? sp.start : ""
  const end = typeof sp.end === "string" ? sp.end : ""
  return { start, end, problem: reportPeriodError(start, end) }
}

/** Judul tab jadi nama file default "Save as PDF", sama dengan nama file Word-nya. */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams
}): Promise<Metadata> {
  const { start, end, problem } = await readPeriod(searchParams)
  return {
    title: problem ? "Form Accrual Marketing Expense — LCH Insurance Brokers" : accrualFileName(start, end),
  }
}

/**
 * Form Pengajuan Accrual Cashback / Referral Fee untuk additional discount beban LCH (Harry dan
 * Agus, 22 Desember 2026), dibuka dari dialog Report. Pengaju dan tanggal pengajuan diisi user yang
 * membuka dan hari ini; nomor form tersimpan saat form pertama dibuka
 * (lib/server/marketing-accrual.ts).
 */
export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  if (!REPORT) notFound()
  const user = await requireAccess(REPORT.access)
  const { start, end, problem } = await readPeriod(searchParams)
  const forms = problem ? [] : await listMarketingAccrualForms(start, end, user.id)
  const meta: AccrualFormMeta = {
    company: LETTERHEAD_COMPANY.lch,
    submittedOn: todayIso(),
    submitter: { name: user.name, jobTitle: user.jobTitle ?? null, email: user.email },
  }
  return (
    <DocumentShell
      plain
      backHref="/report-excel"
      actions={
        problem ? null : (
          <MarketingAccrualWordButton forms={forms} meta={meta} fileName={accrualFileName(start, end)} />
        )
      }
      notice={
        problem ? null : (
          <>
            <span className="font-medium">
              {forms.length} form · bulan produksi {dateShort(start)} s/d {dateShort(end)}
            </span>
            . Nomor form tetap saat dicetak ulang. Pengaju dan tanggal pengajuan diisi dengan user
            yang membuka halaman ini dan tanggal hari ini; isian bergaris dilengkapi di Word atau
            setelah dicetak.
          </>
        )
      }
    >
      {problem ? (
        <p role="alert" className="py-8 text-center text-sm text-destructive">
          {problem}
        </p>
      ) : forms.length ? (
        <MarketingAccrualForms forms={forms} meta={meta} />
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Tidak ada additional discount di bulan produksi periode ini.
        </p>
      )}
    </DocumentShell>
  )
}
