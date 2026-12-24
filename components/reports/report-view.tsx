"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Banknote, FileText, ShieldCheck, TriangleAlert } from "lucide-react"

import { listReportPolicyIdsAction, reportPolicyRowsAction } from "@/app/(app)/reports/actions"
import { useToday } from "@/components/layout/today-provider"
import { CobBar } from "@/components/reports/cob-bar"
import { ProductionTrend } from "@/components/reports/production-trend"
import { SectionCard } from "@/components/shared/section-card"
import { StatCard } from "@/components/shared/stat-card"
import { StatusBadge } from "@/components/shared/status-badge"
import { TableEmpty } from "@/components/shared/table-empty"
import { TablePagination, usePagination } from "@/components/shared/table-pagination"
import { ExportButtons } from "@/components/shared/table-toolbar"
import { Card } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toIdr } from "@/lib/calc"
import type { Claim, Production } from "@/lib/data"
import { loadInBatches, type ExportColumn } from "@/lib/export"
import {
  compactMoney,
  dateShort,
  money,
  num,
  rupiah,
} from "@/lib/format"
import {
  monthOptions,
  periodSlug,
  rangeDays,
  REPORT_PERIODS,
  reportFilterQuery,
  reportRange,
  type ReportFilter,
  type ReportPeriod,
  type ReportRange,
} from "@/lib/report-range"
import type { OperationalReport } from "@/lib/server/operational-report"
import { cn } from "@/lib/utils"

/** Jeda mengetik tanggal: mengetik tahun menghasilkan tanggal sementara seperti 0002-01-01. */
const DATE_DELAY_MS = 500

type BreakdownRow = Production & { name: string }

function breakdownColumns(label: string, width?: number): ExportColumn<BreakdownRow>[] {
  return [
    { header: label, value: (r) => r.name, width },
    { header: "Polis", value: (r) => r.policies, type: "number" },
    {
      header: "Total Sum Insured (IDR)",
      value: (r) => r.sumInsured,
      type: "money",
    },
    { header: "Gross Premium (IDR)", value: (r) => r.premium, type: "money" },
    { header: "Brokerage (IDR)", value: (r) => r.brokerage, type: "money" },
    { header: "Additional Fee (IDR)", value: (r) => r.fee, type: "money" },
    // Additional discount Quotation, beban LCH (Agus, 25 November 2026).
    {
      header: "Additional Discount (IDR)",
      value: (r) => r.additionalDiscount,
      type: "money",
    },
  ]
}

function BreakdownTable({ rows, label }: { rows: BreakdownRow[]; label: string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pl-5">{label}</TableHead>
          <TableHead className="text-right">Polis</TableHead>
          <TableHead className="text-right">Total Sum Insured</TableHead>
          <TableHead className="text-right">Gross Premium</TableHead>
          <TableHead className="text-right">Brokerage</TableHead>
          <TableHead className="text-right">Additional Fee</TableHead>
          <TableHead className="pr-5 text-right">Additional Discount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <TableEmpty
            colSpan={7}
            message="Tidak ada produksi pada periode ini"
          />
        ) : (
          rows.map((r) => (
            <TableRow key={r.name}>
              <TableCell className="max-w-70 truncate pl-5 font-medium">
                {r.name}
              </TableCell>
              <TableCell className="tabular text-right">{num(r.policies)}</TableCell>
              <TableCell className="tabular text-right">
                {rupiah(r.sumInsured)}
              </TableCell>
              <TableCell className="tabular text-right">
                {rupiah(r.premium)}
              </TableCell>
              <TableCell className="tabular text-right">
                {rupiah(r.brokerage)}
              </TableCell>
              <TableCell className="tabular text-right">
                {rupiah(r.fee)}
              </TableCell>
              <TableCell className="tabular pr-5 text-right">
                {rupiah(r.additionalDiscount)}
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  )
}

/** Semua polis periode di URL, diambil per kelompok. */
async function loadExportRows(query: string) {
  const res = await listReportPolicyIdsAction(query)
  if (!res.ok || !res.data) throw new Error(res.error)
  const { ids, duplicates } = res.data
  const rows = await loadInBatches(ids, reportPolicyRowsAction)
  return rows.map((r) => ({ ...r, duplicate: duplicates[r.id] ?? "" }))
}

export function ReportView({
  report,
  claims,
  filter,
  range,
}: {
  /** Produksi periode ini: polis yang mulai berlaku di `range`. */
  report: OperationalReport
  /** Klaim yang tanggal kejadiannya di `range`; null bila role ini tidak boleh melihatnya. */
  claims: Claim[] | null
  /** Periode dan halaman tabel Polis dari URL. */
  filter: ReportFilter
  range: ReportRange
}) {
  const router = useRouter()
  const today = useToday()
  const months = React.useMemo(() => monthOptions(today), [today])

  // Periode dihitung server. Pilihannya langsung tampil; angkanya menyusul begitu server menjawab.
  const [loading, startLoading] = React.useTransition()
  const [shown, setShown] = React.useOptimistic(filter)
  const [dates, setDates] = React.useState({ from: filter.from, to: filter.to })
  const dateTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  React.useEffect(() => () => clearTimeout(dateTimer.current), [])

  function show(patch: Partial<ReportFilter>) {
    clearTimeout(dateTimer.current)
    // Periode baru selalu mulai dari halaman pertama.
    const next = { ...shown, page: 1, ...patch }
    const query = reportFilterQuery(next, today)
    startLoading(() => {
      setShown(next)
      router.replace(query ? `/reports?${query}` : "/reports", { scroll: false })
    })
  }

  function changePeriod(period: ReportPeriod) {
    if (period !== "custom" || shown.period === "custom") return show({ period })
    // Isian rentang tanggal mulai dari periode yang sedang dilihat.
    const current = { from: range.start, to: range.end }
    setDates(current)
    show({ period, ...current })
  }

  function changeDates(patch: Partial<typeof dates>) {
    const next = { ...dates, ...patch }
    setDates(next)
    clearTimeout(dateTimer.current)
    dateTimer.current = setTimeout(() => show(next), DATE_DELAY_MS)
  }

  const {
    page: claimPage,
    pageSize: claimPageSize,
    totalItems: totalClaimItems,
    paginatedItems: paginatedClaims,
    setPage: setClaimPage,
    setPageSize: setClaimPageSize,
  } = usePagination(claims ?? [], 10)

  const { total, typeCounts, cob, insurers, rows: policies } = report
  const claimValue = (claims ?? []).reduce(
    (a, c) => a + toIdr(c.claimedAmount || c.estimatedLoss, c.currency),
    0
  )

  const summary: [string, string][] = [
    ["Polis diproduksi", num(total.policies)],
    ["Total Gross Premium", rupiah(total.premium)],
    ["Total Brokerage", rupiah(total.brokerage)],
    ["Total Additional Fee", rupiah(total.fee)],
    ["Pendapatan (Brokerage + Fee)", rupiah(total.brokerage + total.fee)],
    ["Total Additional Discount (beban LCH)", rupiah(total.additionalDiscount)],
    ["Total Sum Insured", rupiah(total.sumInsured)],
    ...(claims
      ? [
          ["Klaim dilaporkan", num(claims.length)] as [string, string],
          ["Nilai Klaim", rupiah(claimValue)] as [string, string],
        ]
      : []),
    ["Polis Baru", num(typeCounts.Baru)],
    ["Polis Renewal", num(typeCounts.Renewal)],
    ["Endorsement & Pembatalan", num(typeCounts.Endorsement + typeCounts.Cancellation)],
    ["Deklarasi MOP", num(typeCounts.Deklarasi)],
  ]

  // Keterangan di samping pilihan mengikuti pilihannya, tidak menunggu angka dari server.
  const picked = reportRange(shown, today)
  const slug = periodSlug(filter, range)
  // Angka periode sebelumnya diredupkan selama server menghitung.
  const dim = cn("transition-opacity", loading && "opacity-60")

  return (
    <div className="flex flex-col gap-5" aria-busy={loading}>
      <div className="no-print flex flex-wrap items-end gap-3">
        <Field className="w-41">
          <FieldLabel>Periode</FieldLabel>
          <Select
            items={REPORT_PERIODS}
            value={shown.period}
            onValueChange={(v) => changePeriod(v as ReportPeriod)}
          >
            <SelectTrigger size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {REPORT_PERIODS.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        {shown.period === "custom" ? (
          <>
            <Field className="w-41">
              <FieldLabel htmlFor="report-from">Dari tanggal</FieldLabel>
              <Input
                id="report-from"
                type="date"
                max={dates.to || undefined}
                value={dates.from}
                onChange={(e) => changeDates({ from: e.target.value })}
              />
            </Field>
            <Field className="w-41">
              <FieldLabel htmlFor="report-to">Sampai tanggal</FieldLabel>
              <Input
                id="report-to"
                type="date"
                min={dates.from || undefined}
                value={dates.to}
                onChange={(e) => changeDates({ to: e.target.value })}
              />
            </Field>
            {/* Tanggalnya sudah terlihat di isian dan kartu Polis Diproduksi. */}
            <p className="pb-2 text-sm text-muted-foreground">{num(rangeDays(picked))} hari</p>
          </>
        ) : (
          <>
            <Field className="w-45">
              <FieldLabel>Bulan acuan</FieldLabel>
              <Select
                items={months}
                value={shown.month}
                onValueChange={(v) => show({ month: v as string })}
              >
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {months.map((i) => (
                      <SelectItem key={i.value} value={i.value}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <p className="pb-2 text-sm text-muted-foreground">
              {picked.label} · {dateShort(picked.start)} s/d {dateShort(picked.end)}
            </p>
          </>
        )}
      </div>

      <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4", dim)}>
        <StatCard
          label="Polis Diproduksi"
          value={num(total.policies)}
          sub={range.label}
          icon={ShieldCheck}
        />
        <StatCard
          label="Total Gross Premium"
          value={`Rp ${compactMoney(total.premium)}`}
          icon={Banknote}
        />
        <StatCard
          label="Brokerage Income"
          value={`Rp ${compactMoney(total.brokerage)}`}
          sub={
            total.fee
              ? `+ Additional Fee Rp ${compactMoney(total.fee)}`
              : undefined
          }
          icon={FileText}
        />
        {claims ? (
          <StatCard
            label="Klaim Dilaporkan"
            value={num(claims.length)}
            sub={`Rp ${compactMoney(claimValue)}`}
            icon={TriangleAlert}
          />
        ) : null}
      </div>

      <div
        className={cn("grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]", dim)}
      >
        <SectionCard
          title="Premium per Class of Business"
          contentClassName="px-2"
        >
          {cob.length ? (
            <CobBar
              data={cob.map((c) => ({ cob: c.name, premium: c.premium }))}
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">
              Tidak ada produksi pada periode ini
            </p>
          )}
        </SectionCard>

        <SectionCard title="Ringkasan Periode" contentClassName="flex flex-col">
          {summary.map(([k, v]) => (
            <div
              key={k}
              className="flex items-center justify-between border-b py-2.5 text-sm last:border-0"
            >
              <span className="text-muted-foreground">{k}</span>
              <span className="tabular font-semibold">{v}</span>
            </div>
          ))}
        </SectionCard>
      </div>

      <Tabs defaultValue="production" className={cn("flex flex-col gap-4", dim)}>
        <TabsList className="no-print">
          <TabsTrigger value="production">Produksi Polis</TabsTrigger>
          <TabsTrigger value="policies">Polis ({num(total.policies)})</TabsTrigger>
          {claims ? (
            <TabsTrigger value="claims">Klaim ({num(claims.length)})</TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="production" className="flex flex-col gap-4">
          <SectionCard
            title={`Trend Produksi ${range.end.slice(0, 4)}`}
            description="Premium & brokerage per bulan mulai polis (juta IDR)"
            contentClassName="px-2"
          >
            <ProductionTrend data={report.trend} />
          </SectionCard>

          <SectionCard
            title="Produksi per Class of Business"
            action={
              <ExportButtons
                spec={{
                  filename: `produksi-cob-${slug}`,
                  sheet: "Per COB",
                  rows: cob,
                  columns: breakdownColumns("Class of Business"),
                }}
              />
            }
            contentClassName="px-0"
          >
            <BreakdownTable rows={cob} label="Class of Business" />
          </SectionCard>

          <SectionCard
            title="Produksi per Insurer"
            action={
              <ExportButtons
                spec={{
                  filename: `produksi-insurer-${slug}`,
                  sheet: "Per Insurer",
                  rows: insurers,
                  columns: breakdownColumns("Insurer", 40),
                }}
              />
            }
            contentClassName="px-0"
          >
            <BreakdownTable rows={insurers} label="Insurer" />
          </SectionCard>
        </TabsContent>

        <TabsContent value="policies" className="flex flex-col gap-3">
          <ExportButtons
            className="justify-end"
            spec={{
              filename: `polis-${slug}`,
              sheet: "Polis",
              rows: policies,
              loadRows: () => loadExportRows(reportFilterQuery(filter, today)),
              columns: [
                { header: "No. Polis", value: (p) => p.policyNo },
                {
                  header: "Tertanggung",
                  value: (p) => p.insuredName,
                  width: 36,
                },
                { header: "COB", value: (p) => p.cob },
                { header: "Tipe", value: (p) => p.type },
                {
                  header: "Mulai",
                  value: (p) => p.inceptionDate,
                  type: "date",
                },
                {
                  header: "Berakhir",
                  value: (p) => p.expiryDate,
                  type: "date",
                },
                { header: "Mata Uang", value: (p) => p.currency },
                { header: "Gross Premium", value: (p) => p.grossPremium, type: "money" },
                { header: "Diskon", value: (p) => p.discount, type: "money" },
                { header: "Brokerage (IDR)", value: (p) => p.brokerage, type: "money" },
                { header: "Additional Fee (IDR)", value: (p) => p.fee, type: "money" },
                // Additional discount Quotation, beban LCH (Agus, 25 November 2026).
                {
                  header: "Additional Discount (%)",
                  value: (p) => (p.additionalDiscountPct ? p.additionalDiscountPct / 100 : null),
                  type: "number",
                  numFmt: "0.00%",
                },
                {
                  header: "Additional Discount (IDR)",
                  value: (p) => p.additionalDiscount,
                  type: "money",
                },
                { header: "Status", value: (p) => p.status },
                { header: "Cek Dobel", value: (p) => p.duplicate, width: 50 },
              ],
            }}
          />
          {report.duplicateCount ? (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
              {`${num(report.duplicateCount)} polis kemungkinan tercatat dobel, ditandai "Dobel?". Datanya tetap tampil dan ikut dihitung; cek di Policy Database lalu hapus atau perbaiki yang dobel.`}
            </p>
          ) : null}
          <Card className="overflow-hidden py-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>No. Polis</TableHead>
                  <TableHead>Tertanggung</TableHead>
                  <TableHead>COB</TableHead>
                  <TableHead>Berakhir</TableHead>
                  <TableHead className="text-right">Gross Premium</TableHead>
                  <TableHead className="text-right">Brokerage</TableHead>
                  <TableHead className="text-right">Additional Fee</TableHead>
                  <TableHead className="text-right">Additional Discount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {policies.length === 0 ? (
                  <TableEmpty
                    colSpan={9}
                    message="Tidak ada polis pada periode ini"
                  />
                ) : (
                  policies.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="tabular font-medium">
                        {p.policyNo}
                        {p.duplicate ? (
                          <span
                            title={p.duplicate}
                            className="ml-1.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300"
                          >
                            Dobel?
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="max-w-52.5 truncate">
                        {p.insuredName}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {p.cob}
                      </TableCell>
                      <TableCell className="tabular whitespace-nowrap">
                        {dateShort(p.expiryDate)}
                      </TableCell>
                      <TableCell className="tabular text-right whitespace-nowrap">
                        {money(p.grossPremium, p.currency)}
                      </TableCell>
                      <TableCell className="tabular text-right whitespace-nowrap">
                        {rupiah(p.brokerage)}
                      </TableCell>
                      <TableCell className="tabular text-right whitespace-nowrap">
                        {rupiah(p.fee)}
                      </TableCell>
                      <TableCell className="tabular text-right whitespace-nowrap">
                        {p.additionalDiscountPct ? rupiah(p.additionalDiscount) : "—"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={p.status} />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
          <TablePagination
            page={loading ? shown.page : report.page}
            pageSize={shown.pageSize}
            totalItems={total.policies}
            onPageChange={(page) => show({ page })}
            onPageSizeChange={(pageSize) => show({ pageSize })}
            itemName="polis"
          />
        </TabsContent>

        {claims ? (
          <TabsContent value="claims" className="flex flex-col gap-3">
            <ExportButtons
              className="justify-end"
              spec={{
                filename: `klaim-${slug}`,
                sheet: "Klaim",
                rows: claims,
                columns: [
                  { header: "No. Klaim", value: (c: Claim) => c.claimNo },
                  { header: "No. Polis", value: (c) => c.policyNo },
                  {
                    header: "Tertanggung",
                    value: (c) => c.insuredName,
                    width: 36,
                  },
                  { header: "COB", value: (c) => c.cob },
                  {
                    header: "Tgl Kejadian",
                    value: (c) => c.lossDate,
                    type: "date",
                  },
                  { header: "Mata Uang", value: (c) => c.currency },
                  {
                    header: "Estimasi",
                    value: (c) => c.estimatedLoss,
                    type: "money",
                  },
                  {
                    header: "Dibayar",
                    value: (c) => c.paidAmount,
                    type: "money",
                  },
                  { header: "Status", value: (c) => c.status },
                ],
              }}
            />
            <Card className="overflow-hidden py-0">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>No. Klaim</TableHead>
                    <TableHead>Tertanggung</TableHead>
                    <TableHead>COB</TableHead>
                    <TableHead>Tgl Kejadian</TableHead>
                    <TableHead className="text-right">Estimasi</TableHead>
                    <TableHead className="text-right">Dibayar</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {claims.length === 0 ? (
                    <TableEmpty
                      colSpan={7}
                      message="Tidak ada klaim pada periode ini"
                    />
                  ) : (
                    paginatedClaims.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="tabular font-medium">
                          {c.claimNo}
                        </TableCell>
                        <TableCell className="max-w-52.5 truncate">
                          {c.insuredName}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {c.cob}
                        </TableCell>
                        <TableCell className="tabular whitespace-nowrap">
                          {dateShort(c.lossDate)}
                        </TableCell>
                        <TableCell className="tabular text-right whitespace-nowrap">
                          {rupiah(toIdr(c.estimatedLoss, c.currency))}
                        </TableCell>
                        <TableCell className="tabular text-right whitespace-nowrap">
                          {rupiah(toIdr(c.paidAmount, c.currency))}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={c.status} />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </Card>
            <TablePagination
              page={claimPage}
              pageSize={claimPageSize}
              totalItems={totalClaimItems}
              onPageChange={setClaimPage}
              onPageSizeChange={setClaimPageSize}
              itemName="klaim"
            />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  )
}
