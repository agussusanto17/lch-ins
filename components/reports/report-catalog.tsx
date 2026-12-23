"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react"
import { toast } from "sonner"

import {
  claimStatisticsAction,
  lossRatioAccountsAction,
  lossRatioReportAction,
  productionRecapAction,
  recapAccountsAction,
} from "@/app/(app)/reports/actions"
import { usePermission } from "@/components/auth/permission-provider"
import { useFormOptions } from "@/components/shared/form-options-provider"
import { SearchSelect } from "@/components/shared/form-fields"
import { useToday } from "@/components/layout/today-provider"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { fillClaimStatistics } from "@/lib/claim-statistics"
import {
  accountLossRatio,
  fillAccountLossRatio,
  fillInsurerCobLossRatio,
  insurerCobLossRatio,
  magAttachment,
} from "@/lib/loss-ratio-report"
import { fillOjkProduction } from "@/lib/ojk-production"
import { downloadWorkbook } from "@/lib/export"
import { dateShort } from "@/lib/format"
import { fillProductionRecap, type RecapVersion } from "@/lib/production-recap"
import { fillMomReport, momReport, previousYearDate } from "@/lib/mom-report"
import { fillReserveBasis, reserveBasis } from "@/lib/reserve-basis"
import {
  defaultReportPeriod,
  fileSlug,
  recapFileName,
  reportPdfHref,
  reportPeriodError,
  visibleReports,
  type ReportDefinition,
  type ReportId,
  type ReportParam,
} from "@/lib/report-catalog"

/** Format file report: Excel untuk semua report, PDF untuk report yang punya `pdfPath`. */
type ReportFormat = "excel" | "pdf"

/** Report dengan unduhan Excel; Form Accrual hanya dibuka di halaman cetak. */
type ExcelReportId = Exclude<ReportId, "form-accrual-marketing">

/** Jumlah data yang masuk file, beserta satuannya untuk toast. */
interface ReportResult {
  count: number
  unit: string
}

/** Pilihan dialog selain periode: asuransi kosong berarti semua, akun null berarti semua akun. */
interface ReportParams {
  insurer: string | null
  account: string | null
}

type ReportGenerator = (
  start: string,
  end: string,
  today: string,
  params: ReportParams
) => Promise<ReportResult>

type AccountParam = Exclude<ReportParam, "insurer">

/** Sumber daftar akun per jenis pilihan; loss ratio hanya untuk role yang melihat data klaim. */
const ACCOUNT_LISTS = { account: lossRatioAccountsAction, recapAccount: recapAccountsAction }

const accountParamOf = (report: ReportDefinition | null) =>
  report?.params?.find((p): p is AccountParam => p !== "insurer") ?? null

async function newWorkbook() {
  const { default: ExcelJS } = await import("exceljs")
  const wb = new ExcelJS.Workbook()
  wb.creator = "PT. LCH Insurance Brokers"
  wb.created = new Date()
  return wb
}

/** Excel Rekap Produksi untuk semua akun, atau satu akun bila dipilih. */
const productionRecap =
  (id: "rekap-produksi" | "rekap-produksi-v2", version: RecapVersion): ReportGenerator =>
  async (start, end, today, { account }) => {
    const res = await productionRecapAction(start, end, id)
    if (!res.ok || !res.data) throw new Error(res.error ?? "Gagal mengambil rekap produksi.")
    const scope = { start, end, account }
    const wb = await newWorkbook()
    const count = fillProductionRecap(wb, res.data, scope, today, undefined, version)
    if (count) await downloadWorkbook(wb, recapFileName(id, scope))
    return { count, unit: "polis" }
  }

/** Pembuat file Excel per report untuk periode yang dipilih; `today` dicetak sebagai tanggal buat. */
const GENERATORS: Record<ExcelReportId, ReportGenerator> = {
  "rekap-produksi": productionRecap("rekap-produksi", 1),
  // EF MAG jadi komisi atas nama polis nota, EF lain O/I-SPONSORSHIP (Harry, 4 Desember 2026).
  "rekap-produksi-v2": productionRecap("rekap-produksi-v2", 2),
  "statistik-klaim": async (start, end, today) => {
    const res = await claimStatisticsAction(start, end)
    if (!res.ok || !res.data) throw new Error(res.error ?? "Gagal mengambil data klaim.")
    if (res.data.claims.length) {
      const { default: ExcelJS } = await import("exceljs")
      const wb = new ExcelJS.Workbook()
      wb.creator = "PT. LCH Insurance Brokers"
      wb.created = new Date()
      fillClaimStatistics(wb, res.data, { start, end }, today)
      await downloadWorkbook(wb, `statistik-klaim-${start}-sd-${end}`)
    }
    return { count: res.data.claims.length, unit: "klaim" }
  },
  // Template report Team LCH (20 November 2026).
  "produksi-ojk": async (start, end, today) => {
    const res = await productionRecapAction(start, end, "produksi-ojk")
    if (!res.ok || !res.data) throw new Error(res.error ?? "Gagal mengambil data produksi.")
    if (res.data.length) {
      const wb = await newWorkbook()
      fillOjkProduction(wb, res.data, { start, end }, today)
      await downloadWorkbook(wb, `produksi-ojk-${start}-sd-${end}`)
    }
    return { count: res.data.length, unit: "polis" }
  },
  // Seperti Excel produksi MAG: lampiran tahun terakhir lalu COMPAR (Agus, 18 Desember 2026).
  "loss-ratio-asuransi": async (start, end, today, params) => {
    const res = await lossRatioReportAction(start, end, true)
    if (!res.ok || !res.data) throw new Error(res.error ?? "Gagal mengambil data loss ratio.")
    const results = insurerCobLossRatio(res.data, params.insurer)
    if (results.length) {
      const wb = await newWorkbook()
      fillInsurerCobLossRatio(wb, results, { start, end }, today, magAttachment(res.data, params.insurer))
      const name = params.insurer ? fileSlug(params.insurer) : "semua-asuransi"
      await downloadWorkbook(wb, `loss-ratio-${name}-${start}-sd-${end}`)
    }
    return { count: results.length, unit: "asuransi" }
  },
  "reserve-basis": async (start, end, today) => {
    const res = await productionRecapAction(start, end, "reserve-basis")
    if (!res.ok || !res.data) throw new Error(res.error ?? "Gagal mengambil data produksi.")
    const months = reserveBasis(res.data)
    if (months.length) {
      const wb = await newWorkbook()
      fillReserveBasis(wb, months, today)
      await downloadWorkbook(wb, `reserve-basis-${start}-sd-${end}`)
    }
    return { count: months.reduce((n, m) => n + m.rows.length, 0), unit: "akun" }
  },
  // Periode laporan dan tanggal yang sama tahun sebelumnya.
  "laporan-mom": async (start, end, today) => {
    const [current, previous] = await Promise.all([
      productionRecapAction(start, end, "laporan-mom"),
      productionRecapAction(previousYearDate(start), previousYearDate(end), "laporan-mom"),
    ])
    if (!current.ok || !current.data || !previous.ok || !previous.data) {
      throw new Error(current.error ?? previous.error ?? "Gagal mengambil data produksi.")
    }
    const count = current.data.length + previous.data.length
    if (count) {
      const wb = await newWorkbook()
      fillMomReport(wb, momReport(current.data, previous.data, { start, end }), { start, end }, today)
      await downloadWorkbook(wb, `laporan-mom-${start}-sd-${end}`)
    }
    return { count, unit: "polis" }
  },
  "loss-ratio-akun": async (start, end, today, params) => {
    if (!params.account) throw new Error("Pilih akun.")
    const res = await lossRatioReportAction(start, end)
    if (!res.ok || !res.data) throw new Error(res.error ?? "Gagal mengambil data loss ratio.")
    const result = accountLossRatio(res.data, params.account)
    if (result.years.length) {
      const wb = await newWorkbook()
      fillAccountLossRatio(wb, result, { start, end }, today)
      await downloadWorkbook(wb, `loss-ratio-${fileSlug(params.account)}-${start}-sd-${end}`)
    }
    return { count: result.years.length, unit: "tahun polis" }
  },
}

function InsurerField({
  value,
  onChange,
}: {
  value: string | null
  onChange: (value: string | null) => void
}) {
  const masterOptions = useFormOptions()
  return (
    // "Semua asuransi" berupa placeholder, bukan pilihan, supaya nama asuransi bisa langsung diketik.
    <SearchSelect
      label="Asuransi"
      placeholder="Semua asuransi"
      items={masterOptions.insurers.map((i) => ({ label: i.name, value: i.name }))}
      value={value}
      onValueChange={onChange}
      description="Kosong berarti semua asuransi: lampiran digabung, lalu satu sheet COMPAR per asuransi."
    />
  )
}

export function ReportCatalog() {
  const router = useRouter()
  const permission = usePermission()
  const today = useToday()
  const groups = visibleReports(permission.canAccess, permission.roles)
  const [active, setActive] = React.useState<ReportDefinition | null>(null)
  const [period, setPeriod] = React.useState(() => defaultReportPeriod(today))
  const [error, setError] = React.useState<string | null>(null)
  const [accountError, setAccountError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [params, setParams] = React.useState<ReportParams>({ insurer: null, account: null })
  const [accounts, setAccounts] = React.useState<Partial<Record<AccountParam, string[]>>>({})
  const [oneAccount, setOneAccount] = React.useState(false)
  const [format, setFormat] = React.useState<ReportFormat>("excel")
  // Halaman PDF dibuat di server; dialog menunggu sampai halamannya siap.
  const [opening, startOpening] = React.useTransition()
  const working = busy || opening
  // Report tanpa Excel selalu dibuka di halaman cetaknya.
  const printOnly = Boolean(active?.printOnly && active.pdfPath)
  const pdf = printOnly || (format === "pdf" && Boolean(active?.pdfPath))
  const accountParam = accountParamOf(active)
  const accountList = accountParam ? accounts[accountParam] : undefined
  // Semua akun atau satu akun dipilih lewat tombol. Kolom akun yang boleh kosong membuat nama yang
  // diketik tanpa dipilih dari daftar diam-diam menghasilkan rekap semua akun.
  const needsAccount = accountParam === "account" || (accountParam === "recapAccount" && oneAccount)

  function openReport(report: ReportDefinition) {
    setActive(report)
    setError(null)
    setAccountError(null)
    setPeriod(defaultReportPeriod(today, report.defaultPeriod))
    setParams({ insurer: null, account: null })
    setOneAccount(false)
    setFormat("excel")
    // Daftar akun dimuat saat dialog report yang memakainya dibuka.
    const param = accountParamOf(report)
    if (param && !accounts[param]) {
      ACCOUNT_LISTS[param]().then((res) => {
        if (res.ok && res.data) setAccounts((lists) => ({ ...lists, [param]: res.data }))
        else toast.error("Gagal memuat daftar akun", { description: res.error })
      })
    }
  }

  function setDate(key: "start" | "end", value: string) {
    setPeriod((p) => ({ ...p, [key]: value }))
    setError(null)
  }

  async function download(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!active) return
    const problem = reportPeriodError(period.start, period.end, { sameYear: active.sameYear })
    const accountProblem = needsAccount && !params.account ? "Pilih akun." : null
    setError(problem)
    setAccountError(accountProblem)
    if (problem || accountProblem) return
    const href = pdf ? reportPdfHref(active, period.start, period.end, params.account) : null
    if (href) {
      startOpening(() => router.push(href))
      return
    }
    const range = `${dateShort(period.start)} s/d ${dateShort(period.end)}`
    const scope = params.account ? `${params.account} · ${range}` : range
    setBusy(true)
    try {
      // Report printOnly sudah dibuka di halaman cetak di atas.
      const generate = GENERATORS[active.id as ExcelReportId]
      const result = await generate(period.start, period.end, today, params)
      if (!result.count) {
        toast.info(`Tidak ada ${result.unit} di periode ini`, { description: scope })
        return
      }
      toast.success(`${active.title} terunduh`, {
        description: `${result.count} ${result.unit} · ${scope}`,
      })
      setActive(null)
    } catch (err) {
      toast.error(`Gagal membuat ${active.title}`, {
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {groups.length === 0 ? (
        <Card className="items-center px-5 text-center text-muted-foreground">
          Belum ada report yang bisa diunduh dengan role Anda.
        </Card>
      ) : (
        groups.map((group) => (
          <section key={group.division} className="flex flex-col gap-3">
            <h2 className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
              {group.division}
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {group.reports.map((report) => (
                <button
                  key={report.id}
                  type="button"
                  onClick={() => openReport(report)}
                  className="flex items-start gap-3 rounded-xl border border-border bg-card p-5 text-left text-sm transition-colors hover:border-primary/40 hover:bg-primary/4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/8 text-primary">
                    {report.printOnly ? (
                      <FileText className="size-4.5" aria-hidden />
                    ) : (
                      <FileSpreadsheet className="size-4.5" aria-hidden />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-base font-semibold">{report.title}</span>
                    <span className="text-muted-foreground">{report.description}</span>
                    <span className="mt-1 inline-flex items-center gap-1.5 font-medium text-primary">
                      <Download className="size-3.5" aria-hidden />
                      {report.printOnly
                        ? report.word
                          ? "Buka PDF atau Word"
                          : "Buka PDF"
                        : report.pdfPath
                          ? "Unduh Excel atau PDF"
                          : "Unduh Excel"}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))
      )}

      <Dialog
        open={active !== null}
        onOpenChange={(open) => {
          if (!open && !working) setActive(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          {/* Validasi periode memakai pesan aplikasi, bukan bubble bawaan browser dari min/max. */}
          <form noValidate onSubmit={download} className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{active?.title}</DialogTitle>
              <DialogDescription>
                Periode berdasarkan {active?.dateBasis}.{" "}
                {active?.word
                  ? "Form dibuka di halaman cetak: simpan lewat Print / Save PDF, atau Save Word untuk melengkapi isian manual."
                  : pdf
                    ? "PDF dibuka di halaman cetak, lalu simpan lewat Print / Save PDF."
                    : "File Excel langsung terunduh."}
              </DialogDescription>
            </DialogHeader>
            {active?.pdfPath && !printOnly ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Format</p>
                <ToggleGroup
                  value={[format]}
                  disabled={working}
                  aria-label="Format file"
                  onValueChange={(v) => {
                    const next = (v as string[])[0] as ReportFormat | undefined
                    if (next) setFormat(next)
                  }}
                >
                  <ToggleGroupItem value="excel">Excel</ToggleGroupItem>
                  <ToggleGroupItem value="pdf">PDF</ToggleGroupItem>
                </ToggleGroup>
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field data-invalid={error ? true : undefined}>
                <FieldLabel htmlFor="report-start">Tanggal mulai</FieldLabel>
                <Input
                  id="report-start"
                  type="date"
                  value={period.start}
                  max={period.end || undefined}
                  onChange={(e) => setDate("start", e.target.value)}
                />
              </Field>
              <Field data-invalid={error ? true : undefined}>
                <FieldLabel htmlFor="report-end">Tanggal akhir</FieldLabel>
                <Input
                  id="report-end"
                  type="date"
                  value={period.end}
                  min={period.start || undefined}
                  onChange={(e) => setDate("end", e.target.value)}
                />
              </Field>
            </div>
            {active?.params?.includes("insurer") ? (
              <InsurerField
                value={params.insurer}
                onChange={(v) => setParams((p) => ({ ...p, insurer: v }))}
              />
            ) : null}
            {accountParam === "recapAccount" ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Akun</p>
                <ToggleGroup
                  value={[oneAccount ? "one" : "all"]}
                  disabled={working}
                  aria-label="Akun yang ditarik"
                  onValueChange={(v) => {
                    const next = (v as string[])[0]
                    if (!next) return
                    setOneAccount(next === "one")
                    setParams((p) => ({ ...p, account: null }))
                    setAccountError(null)
                  }}
                >
                  <ToggleGroupItem value="all">Semua akun</ToggleGroupItem>
                  <ToggleGroupItem value="one">Satu akun</ToggleGroupItem>
                </ToggleGroup>
              </div>
            ) : null}
            {needsAccount ? (
              <SearchSelect
                label={accountParam === "recapAccount" ? "Nama akun" : "Akun"}
                items={(accountList ?? []).map((a) => ({ label: a, value: a }))}
                value={params.account}
                onValueChange={(v) => {
                  setParams((p) => ({ ...p, account: v }))
                  setAccountError(null)
                }}
                error={accountError ?? undefined}
                placeholder={accountList ? "Ketik nama akun…" : "Memuat daftar akun…"}
                description={[
                  "Grouping Insured polis, lalu Grouping Insured klien, lalu nama klien.",
                  active?.accountNote,
                ]
                  .filter(Boolean)
                  .join(" ")}
              />
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={working}
                onClick={() => setActive(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={working}>
                {working ? (
                  <Loader2 data-icon="inline-start" className="animate-spin" />
                ) : pdf ? (
                  <FileText data-icon="inline-start" />
                ) : (
                  <Download data-icon="inline-start" />
                )}
                {working
                  ? pdf
                    ? "Membuka…"
                    : "Menyiapkan…"
                  : active?.word
                    ? "Buka form"
                    : pdf
                      ? "Buka PDF"
                      : "Unduh Excel"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
