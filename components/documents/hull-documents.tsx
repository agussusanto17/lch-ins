import { Fragment, type ReactNode } from "react"

import { HangingIndentText, PayableTable, clauseGroups } from "@/components/documents/doc-blocks"
import { SignatureSlot } from "@/components/documents/signature"
import { totalPremium } from "@/lib/calc"
import { wordingText, type ResolvedClause } from "@/lib/data"
import type { PlacingSlip } from "@/lib/data/types"
import { hangNumberedWording } from "@/lib/document-format"
import { moneyCents, num } from "@/lib/format"
import { clauseMasterId } from "@/lib/clause-groups"
import {
  HULL_LINE_LABELS,
  HULL_PRINT_TEXT,
  HULL_SLIP_SECTIONS,
  activeHullSections,
  hullCellValue,
  hullClauseSection,
  hullColumnTitle,
  hullMhlPart,
  hullPeriodPremiums,
  hullPolicyPeriods,
  hullPolicyYear,
  hullScheduleColumns,
  isVesselDetailLabel,
  mergeSectionWordings,
  mhlSectionsHeading,
  splitHullConditionsGroups,
  vesselNoteText,
  vesselSummaryText,
  type HullColumn,
  type HullMhlPart,
  type HullPolicyPeriod,
  type HullSchedule,
  type HullSection,
  type Vessel,
  usesHullCiLayout,
  usesHullMhlLayout,
} from "@/lib/marine-hull"
import { sanitizeHtml } from "@/lib/sanitize"
import { deductibleGroups } from "@/lib/slip-deductibles"
import { isExistingPolicyLabel, printedDetailRows } from "@/lib/slip-details"
import {
  DEFAULT_PERIOD_LABEL,
  isSingleDayPeriod,
  slipPeriodRow,
} from "@/components/underwriting/slip-model"
import { cn } from "@/lib/utils"

const countText = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "vessel" : "vessels"}`

/** Isi baris Detail Tambahan "Vessel(s)" yang dicetak di bawah teks VESSEL. */
function hullVesselNote(slip: PlacingSlip, schedule: HullSchedule) {
  const note = printedDetailRows(slip.detailRows).find((r) => isVesselDetailLabel(r.label))?.value
  return vesselNoteText(note, schedule)
}

/** Tanggal dd/mm/yyyy seperti judul Fleet Schedule contoh ("PERIOD - 29/06/2026 TO 28/06/2028"). */
function slashDate(value: string | null | undefined) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "")
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "—"
}

/** Periode di judul Fleet Schedule; periode teks bebas atau TBA ditulis apa adanya. */
function fleetPeriodText(slip: PlacingSlip) {
  if (slip.periodText?.trim() || slip.periodTba || !slip.inceptionDate)
    return slipPeriodRow(slip)[1].split("\n")[0].toUpperCase()
  return `${slashDate(slip.inceptionDate)} TO ${slashDate(slip.expiryDate)}`
}

/** Kolom yang dijumlah di baris total: nilai pertanggungan dan premi (bukan deductible atau AMD). */
const TOTAL_KEYS = new Set<HullColumn["key"]>([
  "hmValue",
  "hmPremium",
  "ivValue",
  "aoiValue",
  "ivPremium",
  "warValue",
  "warPremium",
])

function cellText(column: HullColumn, value: string | number | null) {
  if (value == null || value === "") return ""
  if (typeof value === "string") return value
  if (column.kind === "rate") return `${num(value, 0, 6)}%`
  if (column.kind === "no") return String(value)
  return num(value, 2)
}

function columnTotal(vessels: readonly Vessel[], column: HullColumn) {
  if (!TOTAL_KEYS.has(column.key)) return null
  const values = vessels.map((v, i) => hullCellValue(v, column, i))
  if (!values.some((x) => typeof x === "number")) return null
  return Math.round(values.reduce<number>((s, x) => s + (typeof x === "number" ? x : 0), 0) * 100) / 100
}

/**
 * Dokumen Jadwal Kapal (lampiran slip), landscape, kolomnya persis lampiran contoh:
 * - Patria (16 kolom) di A4;
 * - Fleet Schedule (judul tengah, section yang dipakai saja, total di bawah tabel) di A4;
 * - MHL (40 kolom, dengan nilai tahun lalu) juga di A4 landscape dengan huruf lebih kecil (Harry,
 *   1 Desember 2026: "kertas cetakan ukurannya A4 ya bro"), seperti lampiran signed slip contoh.
 */
export function VesselScheduleDocument({
  slip,
  schedule,
  clientName,
}: {
  slip: PlacingSlip
  schedule: HullSchedule
  /** Nama klien slip untuk judul jadwal; kosong memakai nama tertanggung. */
  clientName?: string | null
}) {
  const { format, vessels } = schedule
  const mhl = format === "mhl"
  const fleet = format === "fleet"
  const columns = hullScheduleColumns(schedule)
  const policyYear = hullPolicyYear(slip.inceptionDate)
  // Judul memakai nama klien, bukan teks ASSURED yang panjang (Harry, 1 Desember 2026: "nama
  // disini ambil dari kolom klien bro"), seperti "PT SALAM PACIFIC INDONESIA LINES VESSEL SCHEDULE
  // 2022" dan "PT PATRIA MARITIME" di lampiran contoh.
  const name = (clientName?.trim() || slip.insuredName.trim()).toUpperCase() || "—"
  const [periodLabel, periodText] = slipPeriodRow(slip)
  const currency = slip.currency || "IDR"
  // 12 + 12 bulan: premi di jadwal premi setahun, berlaku untuk tiap periode polis.
  const periods = hullPolicyPeriods(slip)
  const unit = (column: HullColumn) =>
    column.kind === "money" || column.kind === "premium" ? ` (${currency})` : ""
  // MHL 40 kolom di A4 landscape: jarak sel 1px supaya tabel muat selebar halaman.
  const th = cn("border py-1 text-center align-middle font-semibold", mhl ? "px-px" : "px-1")
  const td = cn("border py-0.5 align-top", mhl ? "px-px" : "px-1")
  const right = "text-right tabular whitespace-nowrap"
  const vesselCells = (v: Vessel, i: number) =>
    columns.map((c, j) => {
      const value = hullCellValue(v, c, i)
      const numeric = typeof value === "number" && c.kind !== "no"
      return (
        <td
          key={`${c.key}-${j}`}
          className={cn(td, "whitespace-pre-line", numeric ? right : c.kind === "no" ? "text-center" : undefined)}
        >
          {cellText(c, value)}
        </td>
      )
    })
  return (
    <div className="flex flex-col gap-3">
      <style>{`@page { size: A4 landscape; margin: 0; }`}</style>
      {fleet ? (
        // Judul seperti Fleet Schedule PT Trijaya Global Marindo: tertanggung, periode, judul.
        <div className="flex flex-col items-center gap-1 text-center text-[12px] font-bold underline">
          <p>{name}</p>
          <p>PERIOD - {fleetPeriodText(slip)}</p>
          <p>FLEET SCHEDULE</p>
        </div>
      ) : mhl ? (
        // Judul tengah bergaris bawah seperti lampiran signed slip MHL Salam Pacific 2022.
        <div className="flex flex-col items-center gap-1 text-center">
          <h1 className="text-[13px] font-bold underline">
            {name} VESSEL SCHEDULE {policyYear}
          </h1>
          <p className="text-[10px] text-muted-foreground">
            {slip.slipNo ? `${slip.slipNo} · ` : ""}
            {periodLabel}: {periodText.split("\n")[0]}
          </p>
        </div>
      ) : (
        <div>
          <h1 className="text-[15px] font-bold">{name}</h1>
          <p className="text-[11px] text-muted-foreground">
            {slip.slipNo ? `${slip.slipNo} · ` : ""}
            {periodLabel}: {periodText.split("\n")[0]}
          </p>
        </div>
      )}
      {periods.length > 1 ? (
        <p className={cn("text-[10px] font-bold", fleet && "text-center")}>
          PREMIUM PER 12 MONTHS POLICY PERIOD ({periods.length} POLICY PERIODS)
        </p>
      ) : null}
      {/* Fleet Schedule 8px: 10 kapal dengan mortgagees panjang muat satu halaman seperti contoh. */}
      <table
        className={cn(
          "w-full border-collapse leading-snug",
          mhl ? "text-[4.5px]" : fleet ? "text-[8px]" : "text-[9px]"
        )}
      >
        <thead className="bg-muted/60">
          <tr>
            {columns.map((c, i) => (
              <th key={`${c.key}-${i}`} className={th}>
                {hullColumnTitle(c, policyYear)}
                {unit(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {vessels.slice(0, -1).map((v, i) => (
            <tr key={v.id} className="avoid-break">
              {vesselCells(v, i)}
            </tr>
          ))}
        </tbody>
        {/* Kapal terakhir dan total tidak terpisah halaman. */}
        <tbody className="avoid-break">
          {vessels.length ? (
            <tr className="avoid-break">{vesselCells(vessels[vessels.length - 1], vessels.length - 1)}</tr>
          ) : null}
          {fleet ? (
            // Fleet Schedule: total di bawah tabel, di bawah kolom nilai dan premi, seperti contoh.
            <>
              <tr aria-hidden>
                <td colSpan={columns.length} className="h-3" />
              </tr>
              <tr className="avoid-break font-bold">
                {columns.map((c, j) => {
                  const total = columnTotal(vessels, c)
                  return (
                    <td
                      key={`${c.key}-${j}`}
                      className={cn("px-1 py-1", total != null && cn(right, "border-y border-foreground"))}
                    >
                      {total != null ? `${currency} ${num(total, 2)}` : ""}
                    </td>
                  )
                })}
              </tr>
            </>
          ) : (
            <tr className="bg-muted/60 font-semibold">
              {columns.map((c, j) => {
                const total = columnTotal(vessels, c)
                return (
                  <td key={`${c.key}-${j}`} className={cn(td, total != null && right)}>
                    {j === 1 ? `TOTAL ${countText(vessels.length).toUpperCase()}` : total != null ? num(total, 2) : ""}
                  </td>
                )
              })}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

const MONTHS_UPPER = [
  "JANUARY",
  "FEBRUARY",
  "MARCH",
  "APRIL",
  "MAY",
  "JUNE",
  "JULY",
  "AUGUST",
  "SEPTEMBER",
  "OCTOBER",
  "NOVEMBER",
  "DECEMBER",
]

/** Akhiran tanggal Inggris: 1ST, 2ND, 3RD, 4TH, 11TH, 21ST, 22ND. */
function ordinalSuffix(day: number) {
  const lastTwo = day % 100
  if (lastTwo >= 11 && lastTwo <= 13) return "TH"
  return ["TH", "ST", "ND", "RD"][day % 10] ?? "TH"
}

/**
 * Tanggal seperti CI Marine Hull LCH: 22ND DECEMBER 2025, akhiran hari ditulis kecil di atas
 * (superscript). Tanggal "YYYY-MM-DD"; selain itu tanda hubung.
 */
export function OrdinalDate({ value }: { value: string | null | undefined }) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "")
  if (!match) return <>—</>
  const day = Number(match[3])
  return (
    <>
      {day}
      <sup className="text-[0.6em]">{ordinalSuffix(day)}</sup> {MONTHS_UPPER[Number(match[2]) - 1]}{" "}
      {match[1]}
    </>
  )
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]

/** Romawi periode polis: I, II, …. */
export function periodRoman(no: number) {
  return ROMAN[no - 1] ?? String(no)
}

/** Lama periode polis seperti QS Patria 2026: "12 MONTHS", atau hari bila tidak bulat bulan. */
export function periodLengthText(period: HullPolicyPeriod) {
  return period.months != null ? `${period.months} MONTHS` : `${period.days} DAYS`
}

/** "1ST 12 MONTHS POLICY PERIOD" (12 + 12 bulan), akhiran urutan ditulis kecil di atas. */
function PolicyPeriodName({ period }: { period: HullPolicyPeriod }) {
  return (
    <>
      {period.no}
      <sup className="text-[0.6em]">{ordinalSuffix(period.no)}</sup> {periodLengthText(period)} POLICY
      PERIOD
    </>
  )
}

/** Keterangan periode setelah tanggal; diawali koma atau titik ditempel tanpa spasi. */
function periodNoteText(note: string | undefined) {
  if (!note) return null
  return /^[,.;]/.test(note) ? note : ` ${note}`
}

/** Baris "LABEL : isi" CI Marine Hull; satu baris bisa panjang dan terpotong halaman. */
interface CiRow {
  label: string
  value: React.ReactNode
}

function CiTable({ rows }: { rows: CiRow[] }) {
  return (
    <div className="flex flex-col gap-4 text-[12.5px] leading-snug">
      {rows.map((row) => (
        <div key={row.label} className="flex">
          <div className="w-[150px] shrink-0 uppercase">{row.label}</div>
          <div className="w-4 shrink-0">:</div>
          <div className="min-w-0 flex-1 text-justify">{row.value}</div>
        </div>
      ))}
    </div>
  )
}

/**
 * Isi baris Detail Tambahan seperti CI: baris "APPLICABLE TO SECTION …" (Trading Limits) dicetak
 * tebal bergaris bawah, baris lain apa adanya.
 */
function CiText({ text, plain = false }: { text: string; plain?: boolean }) {
  const lines = text.split("\n")
  return (
    <div className="flex flex-col">
      {lines.map((line, i) => {
        const t = line.trim()
        if (!t) return <div key={i} className="h-2" />
        // Signed slip MHL: judul "APPLICABLE TO …" bergaris bawah tanpa huruf tebal.
        if (/^APPLICABLE TO\b/i.test(t))
          return (
            <p key={i} className={cn("break-after-avoid underline", !plain && "font-bold", i > 0 && "mt-3")}>
              {t}
            </p>
          )
        return <HangingIndentText key={i} text={line} />
      })}
    </div>
  )
}

/** Paragraf terpisah per baris, seperti syarat di akhir CONDITIONS CI. */
function CiParagraphs({ text }: { text: string }) {
  return (
    <>
      {text
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, i) => (
          <HangingIndentText key={i} text={line} />
        ))}
    </>
  )
}

/** Klausula di CONDITIONS: judul tebal bergaris bawah lalu wording; tanpa wording cukup judulnya. */
function CiClause({ clause }: { clause: ResolvedClause }) {
  if (!wordingText(clause.wording)) return <p className="text-justify">{clause.title}</p>
  return (
    <div>
      <p className="break-after-avoid font-bold underline">{clause.title}</p>
      {/* Spasi baris dan rata kiri-kanan sama dengan teks CI lainnya. */}
      <div
        className="rte-prose text-[12.5px] leading-snug [&_li]:text-justify [&_p]:text-justify"
        dangerouslySetInnerHTML={{ __html: hangNumberedWording(sanitizeHtml(clause.wording)) }}
      />
    </div>
  )
}

/**
 * CONDITIONS CI: klausula Section (A) sampai Institute Time Clauses, lalu deductible (Clause 12),
 * sisa klausula Section (A), SECTION (B)/(C)/GENERAL CONDITIONS, dan special conditions di akhir.
 */
function HullConditions({ slip }: { slip: PlacingSlip }) {
  const intro = slip.deductibleIntro?.trim()
  const deductibles = deductibleGroups(slip)
  const { beforeDeductible, afterDeductible, remainingGroups } = splitHullConditionsGroups(
    conditionGroups(slip)
  )
  const special = slip.specialConditions?.trim()
  return (
    <div className="flex flex-col gap-3">
      {beforeDeductible.map((c) => (
        <CiClause key={c.id} clause={c} />
      ))}
      {intro ? <p className="whitespace-pre-line">{intro}</p> : null}
      {deductibles.map((g, i) => {
        const heading = [g.unit, g.heading].filter(Boolean).join(" – ")
        return (
          <div key={i} className="flex flex-col gap-1">
            {heading ? <p className="break-after-avoid font-bold">{heading}</p> : null}
            {g.texts.map((text) => (
              <p key={text} className="whitespace-pre-line">
                {text}
              </p>
            ))}
          </div>
        )
      })}
      {afterDeductible.map((c) => (
        <CiClause key={c.id} clause={c} />
      ))}
      {remainingGroups.map((g, gi) => (
        <Fragment key={gi}>
          {g.heading ? (
            <p
              className={cn(
                "break-after-avoid font-bold underline",
                (gi > 0 || beforeDeductible.length > 0) && "mt-2"
              )}
            >
              {g.heading}
            </p>
          ) : null}
          {g.clauses.map((c) => (
            <CiClause key={c.id} clause={c} />
          ))}
        </Fragment>
      ))}
      {special ? <CiParagraphs text={special} /> : null}
    </div>
  )
}

/** Kelompok klausula CONDITIONS: tanpa klausula lampiran, yang dicetak setelah tanda tangan. */
function conditionGroups(slip: PlacingSlip) {
  return clauseGroups(slip).filter((g) => !g.attached)
}

function hasHullConditions(slip: PlacingSlip) {
  return Boolean(
    slip.deductibleIntro?.trim() ||
      deductibleGroups(slip).length ||
      conditionGroups(slip).length ||
      slip.specialConditions?.trim()
  )
}

/**
 * Klausula lampiran (AS ATTACHED) di halaman baru setelah tanda tangan, seperti halaman 7 QS Patria
 * 2026 (Break and Review Clause, Continuity Bonus Clause; Harry, 1 Desember 2026): judul tebal
 * bergaris bawah lalu wording lengkap, selebar halaman.
 */
export function HullAttachedClauses({ slip }: { slip: PlacingSlip }) {
  if (!usesHullCiLayout(slip)) return null
  const clauses = clauseGroups(slip)
    .filter((g) => g.attached)
    .flatMap((g) => g.clauses)
  if (!clauses.length) return null
  return (
    <section className="print-break flex flex-col gap-5 pt-2 text-[12.5px] leading-snug">
      {clauses.map((c) => (
        <CiClause key={c.id} clause={c} />
      ))}
    </section>
  )
}

/** PERIOD seperti CI: 22ND DECEMBER 2025 TO 21ST DECEMBER 2026 BOTH DAYS INCLUSIVE, …. */
function hullPeriodRow(slip: PlacingSlip): CiRow {
  const custom = slip.periodLabel?.trim()
  const label = custom && custom !== DEFAULT_PERIOD_LABEL ? custom : "Period"
  // Periode teks bebas, TBA, atau berakhir dengan kalimat: sama dengan cetak slip lain.
  if (slip.periodText?.trim() || slip.periodTba || slip.periodEndText?.trim() || !slip.inceptionDate)
    return { label, value: <p className="whitespace-pre-line">{slipPeriodRow(slip)[1]}</p> }
  const note = slip.periodNote?.trim()
  // Lebih dari 12 bulan: per periode polis seperti QS Patria 2026, I) … (1ST 12 MONTHS POLICY
  // PERIOD), II) … (2ND 12 MONTHS POLICY PERIOD).
  const periods = hullPolicyPeriods(slip)
  if (periods.length)
    return {
      label,
      value: (
        <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          {periods.map((p) => (
            <Fragment key={p.no}>
              <span>{periodRoman(p.no)})</span>
              <span>:</span>
              <p>
                <OrdinalDate value={p.start} />
                {" TO "}
                <OrdinalDate value={p.end} />
                {periodNoteText(note)} (<PolicyPeriodName period={p} />)
              </p>
            </Fragment>
          ))}
        </div>
      ),
    }
  return {
    label,
    value: (
      <p>
        <OrdinalDate value={slip.inceptionDate} />
        {isSingleDayPeriod(slip) ? null : (
          <>
            {" TO "}
            <OrdinalDate value={slip.expiryDate} />
          </>
        )}
        {periodNoteText(note)}
      </p>
    ),
  }
}

/** Panel asuransi seperti CI: PT ASURANSI ASTRA BUANA – 100% SHARE. */
function hullSecurityLines(slip: PlacingSlip) {
  const panel = (slip.securityPanel ?? []).filter((p) => p.insurer)
  const shared = panel.length > 1
  return panel.map(
    (p) =>
      `${p.insurer.toUpperCase()} – ${num(p.share, 0, 2)}% SHARE${shared && p.role ? ` (${p.role.toUpperCase()})` : ""}`
  )
}

/** Premi per section dan total bayar, untuk Quotation Slip dan Cover Note ke tertanggung. */
function HullPremiumLines({ slip, schedule, internal }: { slip: PlacingSlip; schedule: HullSchedule; internal: boolean }) {
  // 12 + 12 bulan: premi per section tiap periode polis, lalu total semua periode.
  const periods = hullPeriodPremiums(slip, schedule)
  const currency = slip.currency || "IDR"
  return (
    <div className="max-w-[460px]">
      <table className="w-full">
        <tbody>
          {periods.map(({ period, premium }) => (
            <Fragment key={period?.no ?? 0}>
              {period ? (
                <tr>
                  <td colSpan={2} className={cn("pb-0.5 font-bold", period.no > 1 && "pt-1.5")}>
                    {periodRoman(period.no)}) <PolicyPeriodName period={period} />
                  </td>
                </tr>
              ) : null}
              {activeHullSections(schedule).map((s) => (
                <tr key={s.key}>
                  <td className={cn("py-0.5 pr-3", period && "pl-4")}>SECTION {s.code}</td>
                  <td className="tabular py-0.5 text-right whitespace-nowrap">
                    {moneyCents(premium[s.key], currency)}
                  </td>
                </tr>
              ))}
            </Fragment>
          ))}
          <tr className="font-bold">
            <td className="py-0.5 pr-3">TOTAL PREMIUM</td>
            <td className="tabular py-0.5 text-right whitespace-nowrap">{moneyCents(totalPremium(slip), currency)}</td>
          </tr>
        </tbody>
      </table>
      <PayableTable slip={slip} internal={internal} />
    </div>
  )
}

export type HullCiDocument = "placing" | "quotation" | "coverNote" | "closing"

/**
 * Badan dokumen slip Marine Hull jadwal kapal format Patria, seperti CI PT Patria Maritime Lines
 * (Harry, 30 November 2026). Placing Slip dan CI ke asuransi persis contoh (tanpa tabel premi,
 * RATE "AS PER SCHEDULE ATTACHED", BROKERAGE); Quotation Slip dan Cover Note ke tertanggung
 * mencetak premi per section dan total bayar. Type of Cover dan alamat tidak dicetak, seperti
 * contoh. Rincian kapal dan premi per kapal di dokumen Jadwal Kapal.
 */
export function HullCiBody({
  slip,
  doc,
  internal = false,
}: {
  slip: PlacingSlip
  doc: HullCiDocument
  /** Quotation Slip Internal LCH: premi dengan additional discount (MoM poin 7). */
  internal?: boolean
}) {
  const schedule = slip.hullSchedule
  if (!schedule) return null
  const text = HULL_PRINT_TEXT[schedule.format]
  const details = printedDetailRows(slip.detailRows)
  const existing = details.find((r) => isExistingPolicyLabel(r.label))
  // Teks kapal Patria: "(AS PER SCHEDULE ATTACHED)" di baris sendiri seperti CI.
  const vessel = (vesselSummaryText(schedule.vessels, schedule.format) || "—").replace(
    " (AS PER SCHEDULE ATTACHED)",
    "\n(AS PER SCHEDULE ATTACHED)"
  )
  const note = hullVesselNote(slip, schedule)
  const toInsurer = doc === "placing" || doc === "closing"
  const security = doc === "placing" ? [] : hullSecurityLines(slip)
  const wordingForms = slip.wordingForms.filter(Boolean)

  const rows: CiRow[] = [
    {
      label: "Assured",
      value: (
        <p className="whitespace-pre-line">
          {[slip.insuredName.trim() || "—", slip.insuredDescription?.trim()].filter(Boolean).join("\n")}
        </p>
      ),
    },
    hullPeriodRow(slip),
    {
      label: text.interest,
      value: (
        <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          {activeHullSections(schedule).map((s) => (
            <Fragment key={s.key}>
              <span className="font-bold whitespace-nowrap">SECTION {s.code}</span>
              <span>:</span>
              <span className="whitespace-pre-line">{s.wording}</span>
            </Fragment>
          ))}
        </div>
      ),
    },
    {
      label: text.vessel,
      value: (
        <div className="flex flex-col gap-3">
          <p className="font-bold whitespace-pre-line">{vessel}</p>
          {note ? <HangingIndentText text={note} /> : null}
        </div>
      ),
    },
    { label: "Insured Value", value: <p className="font-bold">{text.insuredValue}</p> },
    ...(wordingForms.length
      ? [{ label: "Wording", value: <CiText text={wordingForms.join("\n")} /> }]
      : []),
    // Detail Tambahan selain Vessel(s), misalnya TRADING LIMITS, sesuai urutan di form.
    ...details
      .filter((r) => r !== existing && !isVesselDetailLabel(r.label))
      .map((r): CiRow => ({ label: r.label || "—", value: <CiText text={r.value} /> })),
  ]
  if (hasHullConditions(slip)) rows.push({ label: "Conditions", value: <HullConditions slip={slip} /> })
  if (slip.exclusions?.trim())
    rows.push({ label: "Exclusions", value: <CiText text={slip.exclusions} /> })
  rows.push({ label: "Rate", value: <p className="font-bold whitespace-pre-line">{text.rate}</p> })
  if (!toInsurer)
    rows.push({
      label: "Premium",
      value: <HullPremiumLines slip={slip} schedule={schedule} internal={internal} />,
    })
  if (toInsurer)
    rows.push({
      label: "Brokerage",
      value: (
        <p className="font-bold">
          {num(slip.brokeragePct, 0, 2)}% ({slip.includeVat ? "INCL. VAT" : "EXCL. VAT"})
        </p>
      ),
    })
  if (doc !== "placing" && slip.subjectivity?.trim())
    rows.push({ label: "Subjectivity", value: <CiText text={slip.subjectivity} /> })
  if (security.length)
    rows.push({
      label: "Security",
      value: (
        <div className="flex flex-col gap-1 font-bold">
          {security.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ),
    })
  if (doc === "closing" && slip.closingInstruction?.trim())
    rows.push({ label: "Instruction", value: <CiText text={slip.closingInstruction} /> })
  if (doc === "coverNote" && slip.coverNoteRemarks?.trim())
    rows.push({ label: "Remarks", value: <CiText text={slip.coverNoteRemarks} /> })

  return (
    <>
      {existing ? (
        <p className="-mt-2 mb-5 text-right text-[12.5px] font-bold whitespace-pre-line">
          {existing.label.toUpperCase()}: {existing.value}
        </p>
      ) : null}
      <CiTable rows={rows} />
    </>
  )
}

const ITC_TITLE = /\binstitute\s+time\s+clauses\b/i

/** Satu baris daftar klausula signed slip MHL; "APPLICABLE TO …" menjadi sub judul bergaris bawah. */
function MhlLine({ text, first }: { text: string; first: boolean }) {
  if (/^APPLICABLE TO\b/i.test(text.trim()))
    return <p className={cn("break-after-avoid underline", !first && "mt-3")}>{text}</p>
  return <p className="text-justify">{text}</p>
}

/** Sub judul SECTION di MAIN/ADDITIONAL CONDITIONS dan CLAUSE WORDINGS signed slip MHL. */
function MhlSectionHeading({ children, first }: { children: ReactNode; first: boolean }) {
  return <p className={cn("break-after-avoid underline", !first && "mt-3")}>{children}</p>
}

/** Deductible per cover satu section (baris rate H&M, IV, atau War), tanpa yang dobel. */
function sectionDeductibles(slip: PlacingSlip, key: HullSection) {
  const line = slip.rateLines.find((l) => l.label === HULL_LINE_LABELS[key])
  return [...new Set((line?.deductibles ?? []).map((t) => t.trim()).filter(Boolean))]
}

/**
 * Baris GENERAL CONDITIONS, MAIN CONDITIONS, ADDITIONAL CONDITIONS, dan WARRANTIES signed slip MHL.
 * Daftar berisi judul klausula; wording-nya di CLAUSE WORDINGS. Deductible per cover dicetak di
 * MAIN CONDITIONS section-nya setelah Institute Time Clauses terakhir, seperti Clause 12 di contoh;
 * special conditions di akhir GENERAL CONDITIONS.
 */
function mhlConditionRows(slip: PlacingSlip, schedule: HullSchedule): CiRow[] {
  const groups = clauseGroups(slip)
  const part = (name: HullMhlPart) => groups.filter((g) => hullMhlPart(g.hullGroup ?? null) === name)
  const inSection = (name: "main" | "additional", key: HullSection) =>
    part(name)
      .filter((g) => hullClauseSection(g.hullGroup ?? null) === key)
      .flatMap((g) => g.clauses)
  const lines = (clauses: readonly ResolvedClause[]) =>
    clauses.map((c, i) => <MhlLine key={c.id} text={c.title} first={i === 0} />)
  const sections = activeHullSections(schedule)
  const rows: CiRow[] = []

  const general = part("general").flatMap((g) => g.clauses)
  const special = (slip.specialConditions ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
  if (general.length || special.length)
    rows.push({
      label: "General Conditions",
      value: (
        <div className="flex flex-col">
          {lines(general)}
          {special.map((l, i) => (
            <MhlLine key={`special-${i}`} text={l} first={false} />
          ))}
        </div>
      ),
    })

  const intro = slip.deductibleIntro?.trim()
  let introShown = false
  const main = sections.flatMap((s) => {
    const clauses = inSection("main", s.key)
    const deductibles = sectionDeductibles(slip, s.key)
    if (!clauses.length && !deductibles.length) return []
    const lastItc = clauses.map((c) => ITC_TITLE.test(c.title)).lastIndexOf(true)
    const at = lastItc >= 0 ? lastItc + 1 : clauses.length
    const showIntro = Boolean(intro) && deductibles.length > 0 && !introShown
    if (showIntro) introShown = true
    return [{ section: s, before: clauses.slice(0, at), after: clauses.slice(at), deductibles, showIntro }]
  })
  if (main.length)
    rows.push({
      label: "Main Conditions",
      value: (
        <div className="flex flex-col">
          {main.map((b, bi) => (
            <Fragment key={b.section.key}>
              <MhlSectionHeading first={bi === 0}>SECTION {b.section.code}</MhlSectionHeading>
              {lines(b.before)}
              {b.showIntro ? <p className="whitespace-pre-line">{intro}</p> : null}
              {b.deductibles.map((text) => (
                <p key={text} className="text-justify whitespace-pre-line">
                  {text}
                </p>
              ))}
              {b.after.map((c) => (
                <MhlLine key={c.id} text={c.title} first={false} />
              ))}
            </Fragment>
          ))}
        </div>
      ),
    })

  const additional = sections.flatMap((s) => {
    const clauses = inSection("additional", s.key)
    return clauses.length ? [{ section: s, clauses }] : []
  })
  if (additional.length)
    rows.push({
      label: "Additional Conditions",
      value: (
        <div className="flex flex-col">
          {additional.map((b, bi) => (
            <Fragment key={b.section.key}>
              <MhlSectionHeading first={bi === 0}>SECTION {b.section.code}</MhlSectionHeading>
              {lines(b.clauses)}
            </Fragment>
          ))}
        </div>
      ),
    })

  const warranties = part("warranty").flatMap((g) => g.clauses)
  if (warranties.length)
    rows.push({ label: "Warranties", value: <div className="flex flex-col">{lines(warranties)}</div> })
  // Judul kelompok bebas dari sebelum jadwal kapal: baris sendiri dengan judulnya.
  for (const g of part("other"))
    rows.push({ label: g.heading || "Clauses", value: <div className="flex flex-col">{lines(g.clauses)}</div> })
  return rows
}

/**
 * Badan signed slip MHL (LCH Singapore), seperti contoh PT Salam Pacific Indonesia Lines 2022:
 * ASSURED, PERIOD, INTERESTS, VESSELS, INSURED VALUE, Detail Tambahan (TRADING LIMITS), GENERAL/
 * MAIN/ADDITIONAL CONDITIONS, WARRANTIES, SHARE; lalu halaman RATE / DEDUCTIONS AND ADDRESS
 * SECTION (RATE, premi untuk QS dan CN, BROKERAGE untuk PS dan CI, ASSURED'S ADDRESS). Tanda tangan
 * dokumen menyusul di halaman itu, dan wording klausula di CLAUSE WORDINGS setelahnya.
 */
export function HullMhlBody({
  slip,
  doc,
  internal = false,
}: {
  slip: PlacingSlip
  doc: HullCiDocument
  /** Quotation Slip Internal LCH: premi dengan additional discount (MoM poin 7). */
  internal?: boolean
}) {
  const schedule = slip.hullSchedule
  if (!schedule) return null
  const text = HULL_PRINT_TEXT.mhl
  const details = printedDetailRows(slip.detailRows)
  const existing = details.find((r) => isExistingPolicyLabel(r.label))
  const vessel = vesselSummaryText(schedule.vessels, schedule.format) || "—"
  const note = hullVesselNote(slip, schedule)
  const toInsurer = doc === "placing" || doc === "closing"
  const security = doc === "placing" ? [] : hullSecurityLines(slip)
  const share = (slip.securityPanel ?? [])
    .filter((p) => p.insurer)
    .reduce((sum, p) => sum + (p.share || 0), 0)
  const wordingForms = slip.wordingForms.filter(Boolean)
  const address = slip.correspondenceAddress?.trim()

  const rows: CiRow[] = [
    {
      label: "Assured",
      value: (
        <p className="whitespace-pre-line">
          {[slip.insuredName.trim() || "—", slip.insuredDescription?.trim()].filter(Boolean).join("\n")}
        </p>
      ),
    },
    hullPeriodRow(slip),
    {
      label: text.interest,
      value: (
        <div className="flex flex-col gap-3">
          {activeHullSections(schedule).map((s) => (
            <div key={s.key}>
              <p className="break-after-avoid underline">SECTION {s.code}</p>
              <HangingIndentText text={s.wording} className="gap-0" />
            </div>
          ))}
        </div>
      ),
    },
    {
      label: text.vessel,
      value: (
        <div className="flex flex-col">
          <p className="whitespace-pre-line">{vessel}</p>
          {note ? <HangingIndentText text={note} className="gap-0" /> : null}
        </div>
      ),
    },
    { label: "Insured Value", value: <p>{text.insuredValue}</p> },
    ...(wordingForms.length
      ? [{ label: "Wording", value: <CiText text={wordingForms.join("\n")} plain /> }]
      : []),
    // Detail Tambahan selain Vessel(s), misalnya TRADING LIMITS, sesuai urutan di form.
    ...details
      .filter((r) => r !== existing && !isVesselDetailLabel(r.label))
      .map((r): CiRow => ({ label: r.label || "—", value: <CiText text={r.value} plain /> })),
    ...mhlConditionRows(slip, schedule),
  ]
  if (slip.exclusions?.trim())
    rows.push({ label: "Exclusions", value: <CiText text={slip.exclusions} plain /> })
  if (share > 0)
    rows.push({
      label: "Share",
      value: <p>{num(share, 0, 2)}% OF 100% SHARE ACROSS ALL INTERESTS.</p>,
    })

  const rateRows: CiRow[] = [
    {
      label: "Rate",
      value: (
        <div className="flex flex-col gap-3">
          {text.rate.split("\n").map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ),
    },
  ]
  if (!toInsurer)
    rateRows.push({
      label: "Premium",
      value: <HullPremiumLines slip={slip} schedule={schedule} internal={internal} />,
    })
  if (toInsurer)
    rateRows.push({
      label: "Brokerage",
      value: (
        <p>
          {slip.brokeragePct > 0
            ? `${num(slip.brokeragePct, 0, 2)}% (${slip.includeVat ? "INCL. VAT" : "EXCL. VAT"}).`
            : "NIL."}
        </p>
      ),
    })
  if (address)
    rateRows.push({ label: "Assured’s Address", value: <p className="whitespace-pre-line">{address}</p> })
  if (doc !== "placing" && slip.subjectivity?.trim())
    rateRows.push({ label: "Subjectivity", value: <CiText text={slip.subjectivity} plain /> })
  if (security.length)
    rateRows.push({
      label: "Security",
      value: (
        <div className="flex flex-col gap-1">
          {security.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ),
    })
  if (doc === "closing" && slip.closingInstruction?.trim())
    rateRows.push({ label: "Instruction", value: <CiText text={slip.closingInstruction} plain /> })
  if (doc === "coverNote" && slip.coverNoteRemarks?.trim())
    rateRows.push({ label: "Remarks", value: <CiText text={slip.coverNoteRemarks} plain /> })

  return (
    <>
      {existing ? (
        <p className="-mt-2 mb-5 text-right text-[12.5px] font-bold whitespace-pre-line">
          {existing.label.toUpperCase()}: {existing.value}
        </p>
      ) : null}
      <CiTable rows={rows} />
      <section className="print-break pt-2">
        <p className="mt-8 mb-5 text-center text-[12.5px] underline print:mt-0">
          RATE / DEDUCTIONS AND ADDRESS SECTION
        </p>
        <CiTable rows={rateRows} />
      </section>
    </>
  )
}

/** Wording klausula signed slip MHL: judul bergaris bawah lalu wording, tanpa nomor. */
function MhlWordings({ clauses }: { clauses: readonly ResolvedClause[] }) {
  return (
    <div className="flex flex-col gap-4">
      {clauses.map((c) => (
        <div key={c.id}>
          <p className="break-after-avoid underline">{c.title}</p>
          <div
            className="rte-prose text-[12.5px] leading-snug [&_li]:text-justify [&_p]:text-justify"
            dangerouslySetInnerHTML={{ __html: hangNumberedWording(sanitizeHtml(c.wording)) }}
          />
        </div>
      ))}
    </div>
  )
}

/**
 * CLAUSE WORDINGS signed slip MHL di halaman baru setelah tanda tangan: wording klausula per
 * GENERAL/MAIN/ADDITIONAL CONDITIONS dan WARRANTIES. Klausula tanpa wording tidak diulang. Klausula
 * yang sama di beberapa section dicetak sekali, misalnya "SECTIONS 1 AND 3".
 */
export function HullMhlClauseWordings({ slip }: { slip: PlacingSlip }) {
  if (!usesHullMhlLayout(slip)) return null
  const schedule = slip.hullSchedule
  const groups = clauseGroups(slip)
  const worded = (c: ResolvedClause) => Boolean(wordingText(c.wording))
  const part = (name: HullMhlPart) => groups.filter((g) => hullMhlPart(g.hullGroup ?? null) === name)
  const order = activeHullSections(schedule).map((s) => s.key)
  const code = (key: HullSection) => HULL_SLIP_SECTIONS.mhl.find((s) => s.key === key)?.code ?? ""
  const bySection = (name: "main" | "additional") =>
    mergeSectionWordings(
      part(name).flatMap((g) => {
        const section = hullClauseSection(g.hullGroup ?? null)
        return section ? g.clauses.filter(worded).map((clause) => ({ section, clause })) : []
      }),
      (c) => `${clauseMasterId(c.id)}\n${c.title}\n${c.wording}`,
      order
    )
  const rows: CiRow[] = []
  const general = part("general").flatMap((g) => g.clauses).filter(worded)
  if (general.length) rows.push({ label: "General Conditions", value: <MhlWordings clauses={general} /> })
  for (const [name, label] of [
    ["main", "Main Conditions"],
    ["additional", "Additional Conditions"],
  ] as const) {
    const blocks = bySection(name)
    if (!blocks.length) continue
    rows.push({
      label,
      value: (
        <div className="flex flex-col">
          {blocks.map((b, i) => (
            <Fragment key={b.sections.join("+")}>
              <MhlSectionHeading first={i === 0}>{mhlSectionsHeading(b.sections.map(code))}</MhlSectionHeading>
              <MhlWordings clauses={b.clauses} />
            </Fragment>
          ))}
        </div>
      ),
    })
  }
  const warranties = part("warranty").flatMap((g) => g.clauses).filter(worded)
  if (warranties.length) rows.push({ label: "Warranties", value: <MhlWordings clauses={warranties} /> })
  for (const g of part("other")) {
    const clauses = g.clauses.filter(worded)
    if (clauses.length) rows.push({ label: g.heading || "Clauses", value: <MhlWordings clauses={clauses} /> })
  }
  if (!rows.length) return null
  return (
    <section className="print-break pt-2">
      <p className="mt-8 mb-5 text-center text-[12.5px] underline print:mt-0">CLAUSE WORDINGS</p>
      <CiTable rows={rows} />
    </section>
  )
}

/**
 * Tanda tangan CI Marine Hull seperti contoh: nama broker di atas tanda tangan, dan CONFIRM &
 * ACCEPTANCE untuk asuransi.
 */
export function HullCiSignature({ date, company }: { date: string; company: string }) {
  return (
    <div className="avoid-break mt-10 text-[12.5px]">
      <p className="mb-5">
        JAKARTA, <OrdinalDate value={date} />
      </p>
      <div className="grid grid-cols-2 gap-8">
        <div>
          <p className="font-bold">{company}</p>
          <SignatureSlot />
          <p>( …………………………………… )</p>
        </div>
        <div>
          <p className="font-bold">CONFIRM &amp; ACCEPTANCE:</p>
          <div className="h-14" />
          <p>( …………………………………… )</p>
        </div>
      </div>
    </div>
  )
}
