import * as React from "react"

import { LETTERHEAD_COMPANY } from "@/lib/document-dates"
import { dateShort, monthLabel, num } from "@/lib/format"
import type { RecapScope } from "@/lib/production-recap"
import {
  cssContent,
  RECAP_PDF_MEASURES,
  type RecapPdfAmount,
  type RecapPdfPolicy,
  type RecapPdfReport,
} from "@/lib/production-recap-pdf"
import { cn } from "@/lib/utils"

/** Lebar kolom rincian, dari contoh A4 landscape yang disetujui Agus (22 Desember 2026). */
const DETAIL_WIDTHS = ["2.5%", "21.7%", "20.2%", "18.8%", "4.3%", "9%", "8.3%", "7.6%", "7.6%"]
const DETAIL_COLUMNS = DETAIL_WIDTHS.length

const CELL = "px-[3px] py-[2.5px] align-top"
const HEAD = "px-[3px] py-[3px] align-bottom text-[9px] font-semibold border-b border-foreground"
const SUB = "block text-[8.8px] text-muted-foreground"
const LINE_END = "border-b border-border"
const BLOCK_END = "border-b border-neutral-400"

/** Label kolom CERTIFICATENO menurut tipe; deklarasi MOP bertipe NEW dengan nomor sertifikat. */
const CERTIFICATE_LABEL: Record<string, string> = {
  ENDORSE: "Endorsement",
  CANCEL: "Pembatalan",
}

/** Nilai satu kolom: IDR tanpa desimal, mata uang asing dua desimal, nol jadi tanda pisah. */
function amountText(value: number, currency: string) {
  const digits = currency === "IDR" ? 0 : 2
  return Math.abs(value) < (digits ? 0.005 : 0.5) ? "–" : num(value, digits)
}

function monthText(month: string) {
  const [year, m] = month.split("-").map(Number)
  return monthLabel(m - 1, year)
}

function installmentText({ installments }: RecapPdfPolicy) {
  if (!installments.count) return "Tanpa cicilan"
  return `${installments.count}× cicilan, ${dateShort(installments.firstDue)} s/d ${dateShort(installments.lastDue)}`
}

/** Kode mata uang asli di atas, IDR di bawah. Jumlah beberapa mata uang hanya ditulis dalam IDR. */
function CurrencyCell({
  amount,
  className,
  strong = false,
}: {
  amount: RecapPdfAmount
  className?: string
  strong?: boolean
}) {
  return (
    <td className={cn(CELL, "pl-[3mm] whitespace-nowrap", !strong && "text-muted-foreground", className)}>
      {amount.currency ? <span className="block">{amount.currency}</span> : null}
      <span className="block">IDR</span>
    </td>
  )
}

/** Nilai mata uang asli di atas, IDR di bawah, satu sel per kolom `RECAP_PDF_MEASURES`. */
function AmountCells({
  amount,
  className,
  strong = false,
}: {
  amount: RecapPdfAmount
  className?: string
  strong?: boolean
}) {
  return RECAP_PDF_MEASURES.map((measure, i) => (
    <td key={measure.key} className={cn(CELL, "text-right whitespace-nowrap tabular-nums", className)}>
      {amount.currency ? (
        <span className="block">{amountText(amount.oc[i], amount.currency)}</span>
      ) : null}
      <span className={cn("block", !strong && "text-muted-foreground")}>
        {amountText(amount.idr[i], "IDR")}
      </span>
    </td>
  ))
}

function TotalRow({
  label,
  amount,
  className,
  first,
}: {
  label: React.ReactNode
  amount: RecapPdfAmount
  className: string
  /** Isi kolom pertama, misalnya jumlah polis di tabel ringkasan. */
  first?: React.ReactNode
}) {
  return (
    <tr className="font-semibold">
      <td className={cn(CELL, "text-right", className)}>{first}</td>
      <td colSpan={3} className={cn(CELL, className)}>
        {label}
      </td>
      <CurrencyCell amount={amount} strong className={className} />
      <AmountCells amount={amount} strong className={className} />
    </tr>
  )
}

/**
 * Satu polis: identitas sekali di kiri, satu baris per asuransi atau sertifikat di kanan. Satu
 * tbody per polis supaya judul bulan, identitas, dan baris asuransinya pindah halaman bersama.
 */
function PolicyBlock({ policy, monthHeader }: { policy: RecapPdfPolicy; monthHeader?: React.ReactNode }) {
  const span = policy.lines.length
  const kurs = policy.currency === "IDR" ? "" : ` · Kurs ${policy.currency} ${num(policy.rate, 0, 4)}`
  return (
    <tbody className="break-inside-avoid">
      {monthHeader}
      {policy.lines.map((line, i) => {
        const end = i === span - 1 ? BLOCK_END : LINE_END
        return (
          <tr key={`${line.insurer}|${line.certificate}`}>
            {i === 0 ? (
              <>
                <td rowSpan={span} className={cn(CELL, BLOCK_END, "text-right text-muted-foreground")}>
                  {policy.no}
                </td>
                <td rowSpan={span} className={cn(CELL, BLOCK_END)}>
                  <span className="block font-semibold">{policy.policyNo}</span>
                  {policy.slipNo ? <span className={SUB}>Slip {policy.slipNo}</span> : null}
                  <span className="mt-px block">{policy.insured}</span>
                </td>
                <td rowSpan={span} className={cn(CELL, BLOCK_END)}>
                  {policy.cob}
                  <span className={SUB}>{policy.cover}</span>
                  <span className={SUB}>
                    {[policy.type, policy.source, policy.spil].filter(Boolean).join(" · ")}
                    {kurs}
                  </span>
                  <span className={SUB}>
                    Periode {dateShort(policy.periodStart)} s/d {dateShort(policy.periodEnd)}
                  </span>
                  <span className={SUB}>{installmentText(policy)}</span>
                </td>
              </>
            ) : null}
            <td className={cn(CELL, end)}>
              {line.insurer || "—"}
              {line.certificate ? (
                <span className={SUB}>
                  {CERTIFICATE_LABEL[policy.type] ?? "Sertifikat"} {line.certificate}
                </span>
              ) : null}
            </td>
            <CurrencyCell amount={line.amount} className={end} />
            <AmountCells amount={line.amount} className={end} />
          </tr>
        )
      })}
      {span > 1 ? (
        <TotalRow label={`Subtotal ${policy.policyNo}`} amount={policy.total} className={BLOCK_END} />
      ) : null}
    </tbody>
  )
}

function MeasureHeads() {
  return (
    <>
      <th className={cn(HEAD, "pl-[3mm] text-left")}>Mata uang</th>
      {RECAP_PDF_MEASURES.map((m) => (
        <th key={m.key} className={cn(HEAD, "text-right")}>
          {m.label}
        </th>
      ))}
    </>
  )
}

/**
 * Rekap Produksi Versi 2 untuk dicetak atau disimpan sebagai PDF, A4 landscape: ringkasan per bulan
 * produksi, lalu rincian per polis (lihat `recapPdfReport`). `title` mengikuti nama report di menu
 * user yang membuka. Rekap satu akun menulis nama akunnya di bawah judul dan di footer. Nomor
 * halaman lewat margin @page, yang hanya dicetak Chrome dan Edge.
 */
export function ProductionRecapPdf({
  title,
  report,
  scope,
  dateBasis,
  printedOn,
}: {
  title: string
  report: RecapPdfReport
  scope: RecapScope
  dateBasis: string
  printedOn: string
}) {
  const { account } = scope
  const range = `${dateShort(scope.start)} s/d ${dateShort(scope.end)}`
  const footer = cssContent([title, account, range].filter(Boolean).join(" · "))
  const pageStyle = `@page {
  size: A4 landscape;
  margin: 10mm 10mm 12mm;
  @bottom-left { content: "${footer}"; font: 7pt Arial, Helvetica, sans-serif; color: #666; }
  @bottom-right { content: "Halaman " counter(page) " dari " counter(pages); font: 7pt Arial, Helvetica, sans-serif; color: #666; }
}`
  return (
    <div className="text-[10px] leading-[1.32]">
      <style>{pageStyle}</style>
      <p className="text-[9.3px] tracking-[0.08em] text-muted-foreground uppercase">
        {LETTERHEAD_COMPANY.lch}
      </p>
      <h1 className="mt-0.5 text-[17px] font-bold">{title}</h1>
      {account ? <p className="mb-0.5 text-[12px] font-semibold">Akun {account}</p> : null}
      <p className="text-muted-foreground">
        Periode {range} menurut {dateBasis} · dicetak {dateShort(printedOn)}
      </p>
      <p className="mb-2 text-muted-foreground">
        Setiap nilai: baris atas mata uang asli polis (Original Currency), baris bawah IDR. Jumlah
        yang berisi beberapa mata uang hanya ditulis dalam IDR.
      </p>

      {report.months.length === 0 ? (
        <p className="py-8 text-center text-[12px] text-muted-foreground">
          Tidak ada polis{account ? ` akun ${account}` : ""} di periode ini.
        </p>
      ) : (
        <>
          <h2 className="mt-3 mb-1 text-[11.3px] font-bold">Ringkasan per bulan produksi</h2>
          <table className="w-[70%] table-fixed border-collapse">
            <colgroup>
              <col className="w-[16%]" />
              <col className="w-[7%]" />
              <col className="w-[9%]" />
              <col />
              <col />
              <col />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th className={cn(HEAD, "text-left")}>Bulan</th>
                <th className={cn(HEAD, "text-right")}>Polis</th>
                <MeasureHeads />
              </tr>
            </thead>
            <tbody>
              {report.months.map((month) => (
                <tr key={month.month}>
                  <td className={cn(CELL, LINE_END)}>{monthText(month.month)}</td>
                  <td className={cn(CELL, LINE_END, "text-right tabular-nums")}>{month.policyCount}</td>
                  <CurrencyCell amount={month.total} className={LINE_END} />
                  <AmountCells amount={month.total} className={LINE_END} />
                </tr>
              ))}
              <tr className="font-semibold">
                <td className={cn(CELL, "border-y-[1.5px] border-foreground")}>Total</td>
                <td className={cn(CELL, "border-y-[1.5px] border-foreground text-right tabular-nums")}>
                  {report.policyCount}
                </td>
                <CurrencyCell amount={report.total} strong className="border-y-[1.5px] border-foreground" />
                <AmountCells amount={report.total} strong className="border-y-[1.5px] border-foreground" />
              </tr>
            </tbody>
          </table>

          <h2 className="mt-4 mb-1 text-[11.3px] font-bold">Rincian per polis</h2>
          <table className="w-full table-fixed border-collapse">
            <colgroup>
              {DETAIL_WIDTHS.map((width, i) => (
                <col key={i} style={{ width }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th className={cn(HEAD, "text-right")}>No</th>
                <th className={cn(HEAD, "text-left")}>No. Polis / Tertanggung</th>
                <th className={cn(HEAD, "text-left")}>COB / Periode / Cicilan</th>
                <th className={cn(HEAD, "text-left")}>Asuransi</th>
                <MeasureHeads />
              </tr>
            </thead>
            {report.months.map((month) => (
              <React.Fragment key={month.month}>
                {month.policies.map((policy, i) => (
                  <PolicyBlock
                    key={policy.no}
                    policy={policy}
                    monthHeader={
                      // Judul bulan di tbody polis pertama supaya tidak tertinggal sendirian di bawah halaman.
                      i === 0 ? (
                        <tr>
                          <td colSpan={DETAIL_COLUMNS} className="bg-muted px-[3px] pt-[4px] pb-[2.5px] font-semibold">
                            {monthText(month.month)}
                            <span className="ml-1.5 font-normal text-muted-foreground">
                              {month.policyCount} polis
                            </span>
                          </td>
                        </tr>
                      ) : undefined
                    }
                  />
                ))}
                <tbody>
                  <TotalRow
                    label={`Subtotal ${monthText(month.month)}`}
                    amount={month.total}
                    className="border-y border-foreground"
                  />
                </tbody>
              </React.Fragment>
            ))}
            <tbody>
              <TotalRow
                label={`Total ${range} (${report.policyCount} polis)`}
                amount={report.total}
                className="border-y-[1.5px] border-foreground text-[10.7px]"
              />
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}
