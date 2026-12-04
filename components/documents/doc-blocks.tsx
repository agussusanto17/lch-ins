import { Fragment } from "react"

import { SignatureSlot } from "@/components/documents/signature"
import {
  hullClauseBlocks,
  isVesselDetailLabel,
  usesHullSchedule,
  type HullClauseGroup,
} from "@/lib/marine-hull"
import {
  coverLabel,
  exclusionItems,
  slipOccupationText,
  slipPeriodRow,
  slipSectionTitles,
  usesPropertyBlocks,
} from "@/components/underwriting/slip-model"
import {
  BI_RATE_LABELS,
  additionalDiscountFor,
  biRateBasis,
  brokerageAmount,
  calculateParEqvet,
  discountAmount,
  internalTotalPayable,
  parEqvetGroupPaidByLch,
  slipChargesPaidByLch,
  isParEqvetSlip,
  ratePermilText,
  roundCents,
  sumItems,
  sumPercent,
  totalPayable,
  totalPremium,
  totalSumInsured,
  type ParEqvetGroup,
  type ParEqvetLine,
} from "@/lib/calc"

export { isParEqvetSlip } from "@/lib/calc"
import { sanitizeHtml } from "@/lib/sanitize"
import { deductibleGroups, deductiblesByUnit } from "@/lib/slip-deductibles"
import {
  clauseTitleCase,
  constructionClassLabel,
  parseVehicleDescription,
  resolveSlipClauses,
  type ClauseOverride,
  type LineItem,
  type PlacingSlip,
  type RateLine,
  type ResolvedClause,
  type SecurityPanelRow,
  wordingText,
  type SlipParticipant,
} from "@/lib/data"
import { CURRENCY_SYMBOL, dateShort, money, moneyCents, num } from "@/lib/format"
import { depreciationPct, isMultiYearMotor } from "@/lib/multi-year"
import { multiYearSchedule } from "@/lib/multi-year-schedule"
import {
  addressLines,
  isFloatingSumInsured,
  isMultiLocation,
  locationGroups,
  locationInsuredName,
  locationsShareRates,
  riskLocationItemsText,
  slipLocations,
  type LocationGroup,
} from "@/lib/slip-locations"
import {
  isBusinessLabel,
  isExistingPolicyLabel,
  printedDetailRows,
} from "@/lib/slip-details"
import { clauseGroupBlocks } from "@/lib/clause-groups"
import { isBenefitHeading, usesBenefitSchedule } from "@/lib/benefit-schedule"
import {
  healthParticipantCount,
  healthProductTotals,
  healthRowPremium,
  healthTotalPremium,
  loadedUnitPremium,
  usesHealthPremium,
} from "@/lib/health-premium"
import {
  participantAge,
  participantDateText,
  healthParticipantsText,
  participantMode,
  participantPidText,
  participantsPerPlan,
  participantsTotal,
  requiresSumInsured,
  travelInsuredText,
  usesParticipants,
} from "@/lib/slip-participants"
import { openCoverRateText, usesOpenCover } from "@/lib/open-cover"
import {
  isFlatLine,
  isLimitOnlyItem,
  isMultiItem,
  itemSection,
  itemGroups,
  type ItemGroup,
} from "@/lib/slip-items"
import {
  AS_ATTACHED,
  extensionShort,
  sameOrAttached,
  vehicleSchedule,
} from "@/lib/slip-schedule"
import { isMultiVehicle, vehicleTitle } from "@/lib/slip-vehicles"
import {
  groupNumberedItems,
  hangNumberedWording,
  parseBulletLine,
} from "@/lib/document-format"
import { cn } from "@/lib/utils"

export function DocTitle({
  title,
  number,
  muted,
}: {
  title: string
  number?: string
  muted?: boolean
}) {
  return (
    <div className="mb-8 text-center">
      <h1 className="text-[17px] font-bold tracking-[0.18em]">{title}</h1>
      {number ? (
        <p
          className={cn(
            "mt-1 text-sm font-semibold",
            muted ? "font-normal text-muted-foreground" : "text-primary"
          )}
        >
          {number}
        </p>
      ) : null}
    </div>
  )
}

export function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="avoid-break mt-8 mb-3 border-b border-primary pb-1.5 text-[13px] font-bold tracking-wide text-primary first:mt-0">
      {children}
    </h2>
  )
}

export function DetailTable({ slip }: { slip: PlacingSlip }) {
  // Label dan isi periode, misalnya "Estimated Time of Departure (ETD)" atau
  // satu tanggal turnamen; keterangan periode di baris berikutnya.
  const period = slipPeriodRow(slip)

  // Slip PAR + EQVET dicetak seperti CI LCH: satu baris per type of cover, diawali tanda hubung.
  // Nama di dokumen yang diisi di slip menggantikan nama master.
  const covers = [
    slip.typeOfCover && (slip.typeOfCoverLabel?.trim() || slip.typeOfCover),
    slip.typeOfCover2 && (slip.typeOfCover2Label?.trim() || slip.typeOfCover2),
  ].filter(Boolean)
  const rows: InfoRow[] = [
    [
      "Type of Cover",
      covers.length > 1
        ? covers.map((c) => `- ${c}`).join("\n")
        : covers[0] || "—",
    ],
  ]
  // Wording form hanya dicetak di sini, tidak di CLAUSES (Harry, 5 November
  // 2026). Lebih dari satu dicetak satu baris per wording seperti CI LCH.
  const wordingForms = slip.wordingForms.filter(Boolean)
  if (wordingForms.length)
    rows.push([
      "Wording Form",
      wordingForms.length > 1
        ? wordingForms.map((w) => `- ${w}`).join("\n")
        : wordingForms[0],
    ])
  // Existing Policy No. dicetak di kanan atas tabel, bukan baris tabel (Harry, 6 November 2026).
  // The Business tepat di bawah Correspondence Address (LCH, 13 November 2026).
  const details = printedDetailRows(slip.detailRows)
  const existing = details.find((r) => isExistingPolicyLabel(r.label))
  const business = details.filter((r) => isBusinessLabel(r.label))
  rows.push(
    [
      "Insured Name",
      // Nama dan uraian tertanggung dicetak persis seperti isian user.
      [slip.insuredName.trim() || "—", slip.insuredDescription?.trim()]
        .filter(Boolean)
        .join("\n"),
    ],
    ["Correspondence Address", slip.correspondenceAddress || "—"],
    ...business.map((r): InfoRow => [r.label, r.value]),
    period
  )
  // PA dengan satu peserta dicetak di sini, bukan sebagai lampiran tabel,
  // seperti CI PA ekspatriat LCH (Harry, 7 November 2026).
  if (usesParticipants(slip.cob) && slip.participants?.length === 1)
    rows.push(["PID / Insured Name", participantPidText(slip.participants[0])])
  // Travel Insurance: tertanggung per orang; lebih dari satu di lampiran DAFTAR TERTANGGUNG.
  if (participantMode(slip) === "travel" && slip.participants?.length)
    rows.push([
      slip.participants.length === 1 ? "Insured Person" : "Insured Persons",
      travelInsuredText(slip.participants),
    ])
  // Health: nama peserta dan plannya di lampiran DAFTAR PESERTA (1 Desember 2026).
  if (participantMode(slip) === "health" && slip.participants?.length)
    rows.push(["Participants", healthParticipantsText(slip.participants)])
  if (isMultiLocation(slip)) {
    rows.push(...attachedLocationRows(slip))
  } else if (isFloatingSumInsured(slip) && locationGroups(slip).length > 1) {
    rows.push(...floatingLocationRows(slip))
  } else {
    const occupation = slipOccupationText(slip)
    if (occupation) rows.push(["Occupation", occupation])
    // Tertanggung lokasi yang berbeda dari slip dicetak di atas alamatnya (MoM poin 6).
    const insured =
      slip.cob === "Property"
        ? locationInsuredName(slipLocations(slip)[0], slip.insuredName)
        : ""
    const location = [insured, addressLines(slip.riskLocation ?? "")]
      .filter(Boolean)
      .join("\n")
    // Butir bernomor (tertanggung, nama lokasi, alamat) dicetak sejajar teks
    // setelah nomor dengan jarak antar butir (slip D'BEST, 12 November 2026).
    if (location) rows.push(["Risk Location", location, { numberedItems: true }])
    if (slip.cob === "Property" && slip.constructionClass)
      rows.push([
        "Construction Class",
        constructionClassLabel(slip.constructionClass),
      ])
  }
  if (slip.cob === "Property" && slip.indemnityPeriod)
    rows.push(["Indemnity Period", slip.indemnityPeriod])
  // Slip jadwal kapal: baris "Vessels" dicetak di bawah teks VESSEL pada blok Interest.
  const hull = usesHullSchedule(slip)
  for (const r of details)
    if (r !== existing && !business.includes(r) && !(hull && isVesselDetailLabel(r.label)))
      rows.push([r.label || "—", r.value])
  // Tabel manfaat Travel dicetak di lampiran SCHEDULE OF BENEFITS.
  if (usesBenefitSchedule(slip) && slip.benefitSchedule?.rows.length)
    rows.push(["Benefits", "As per Schedule of Benefits attached"])

  return (
    <>
      {existing ? (
        <p className="-mt-2 mb-3 text-right text-[13px] whitespace-pre-line">
          <span className="text-muted-foreground">{existing.label}</span>
          {" : "}
          <span className="font-medium">{existing.value}</span>
        </p>
      ) : null}
      <InfoTable rows={rows} />
    </>
  )
}

/**
 * Okupasi, lokasi, dan kelas Property multi lokasi: yang sama di semua lokasi dicetak sekali,
 * selebihnya "As Attached" dengan rincian di lampiran DAFTAR LOKASI (Agus, 9 November 2026).
 */
function attachedLocationRows(slip: PlacingSlip): [string, string][] {
  const groups = locationGroups(slip)
  const rows: [string, string][] = []
  const occupation = sameOrAttached(groups.map((g) => slipOccupationText(g.location)))
  if (occupation) rows.push(["Occupation", occupation])
  rows.push(["Risk(s) Location", `${AS_ATTACHED} (${groups.length} locations)`])
  const classes = sameOrAttached(
    groups.map((g) =>
      g.location.constructionClass ? constructionClassLabel(g.location.constructionClass) : ""
    )
  )
  if (classes) rows.push(["Construction Class", classes])
  return rows
}

/**
 * Okupasi, lokasi, dan kelas Property floating, seperti slip 015/LCH-PLCMT/PS-PAR/X/2026: semua
 * alamat bernomor di Risk Location. Okupasi dan kelas yang sama di semua lokasi dicetak sekali;
 * yang berbeda dicetak bernomor sesuai urutan lokasi.
 */
function floatingLocationRows(slip: PlacingSlip): InfoRow[] {
  const groups = locationGroups(slip)
  const sameOrNumbered = (values: string[]) => {
    const texts = values.map((v) => v.trim())
    if (texts.every((t) => !t)) return ""
    return new Set(texts).size === 1
      ? texts[0]
      : texts.map((t, i) => `${i + 1}. ${t || "—"}`).join("\n")
  }
  const rows: InfoRow[] = []
  const occupation = sameOrNumbered(groups.map((g) => slipOccupationText(g.location)))
  if (occupation) rows.push(["Occupation", occupation, { numberedItems: true }])
  rows.push([
    "Risk Location",
    riskLocationItemsText(
      groups.map((g) => g.location),
      slip.insuredName
    ),
    { numberedItems: true },
  ])
  const classes = sameOrNumbered(
    groups.map((g) =>
      g.location.constructionClass ? constructionClassLabel(g.location.constructionClass) : ""
    )
  )
  if (classes) rows.push(["Construction Class", classes, { numberedItems: true }])
  return rows
}

/**
 * Teks hanging indent: baris berawalan bullet (- • * – —) atau nomor (1. 1) a.) memisahkan
 * marker dari isi, supaya lipatan baris sejajar teks, bukan di bawah marker.
 */
export function HangingIndentText({
  text,
  className,
}: {
  text: string | string[] | null | undefined
  className?: string
}) {
  if (!text) return null

  const rawLines = Array.isArray(text)
    ? text.flatMap((t) => (typeof t === "string" ? t.split("\n") : []))
    : typeof text === "string"
      ? text.split("\n")
      : [String(text)]

  if (!rawLines.length) return null

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {rawLines.map((rawLine, idx) => {
        const trimmed = rawLine.trim()
        if (!trimmed) {
          return <div key={idx} className="h-1.5" />
        }

        const parsed = parseBulletLine(trimmed)
        if (parsed) {
          return (
            <div key={idx} className="flex gap-2 text-justify">
              <span className="shrink-0 select-none">{parsed.marker}</span>
              <span className="flex-1 min-w-0 text-justify">{parsed.content}</span>
            </div>
          )
        }

        return (
          <div key={idx} className="text-justify">
            {rawLine}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Daftar bernomor dengan butir beberapa baris (Risk Location: tertanggung, lokasi, alamat).
 * Teks tanpa nomor dicetak seperti HangingIndentText biasa.
 */
export function NumberedItemsText({ text }: { text: string }) {
  const items = groupNumberedItems(text)
  if (!items.some((item) => item.marker)) return <HangingIndentText text={text} />
  return (
    <div className="flex flex-col gap-3">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2">
          {item.marker ? <span className="shrink-0 select-none">{item.marker}</span> : null}
          <HangingIndentText text={item.lines} className="flex-1 min-w-0" />
        </div>
      ))}
    </div>
  )
}

/** Baris InfoTable: label, nilai, dan opsi tampilan nilai. */
export type InfoRow = [
  string,
  string | string[] | React.ReactNode,
  {
    /** Nilai berisi butir bernomor yang masing-masing beberapa baris. */
    numberedItems?: boolean
  }?,
]

export function InfoTable({
  rows,
  dense = false,
}: {
  /** Nilai berupa daftar dicetak bernomor, satu butir per baris. */
  rows: InfoRow[]
  /** Baris rapat untuk surat yang harus muat satu halaman. */
  dense?: boolean
}) {
  const cell = dense ? "py-0.5" : "py-1.5"
  return (
    <table className="mb-6 w-full text-[13px]">
      <tbody>
        {rows.map(([k, v, opts]) => (
          <tr key={k} className="align-top">
            <td className={cn("w-[190px] text-muted-foreground", cell)}>{k}</td>
            <td className={cn("w-3", cell)}>:</td>
            <td className={cn("text-justify", cell)}>
              {typeof v !== "string" && !Array.isArray(v) ? (
                v
              ) : opts?.numberedItems && typeof v === "string" ? (
                <NumberedItemsText text={v} />
              ) : Array.isArray(v) && v.length > 1 ? (
                v.some((item) => typeof item === "string" && parseBulletLine(item) !== null) ? (
                  <HangingIndentText text={v} />
                ) : (
                  <ol className="list-decimal pl-5">
                    {v.map((item, i) => (
                      <li key={i} className="text-justify">{item}</li>
                    ))}
                  </ol>
                )
              ) : (
                <HangingIndentText text={(Array.isArray(v) ? v[0] : v) || "—"} />
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function InterestBlock({ slip }: { slip: PlacingSlip }) {
  // Banyak kendaraan: rinciannya di lampiran DAFTAR UNIT KENDARAAN.
  if (isMultiVehicle(slip)) return <VehiclesAttachedInterest slip={slip} />
  const isProperty = slip.cob === "Property"
  const multi = isMultiLocation(slip)
  const floatingText = isFloatingSumInsured(slip)
    ? slip.floatingSumInsuredText?.trim()
    : ""
  // Travel Insurance tanpa nilai pertanggungan: limitnya di SCHEDULE OF BENEFITS, jadi nilai 0
  // dan Total Sum Insured tidak dicetak (Agus, 30 November 2026).
  const withoutSumInsured = !requiresSumInsured(slip) && totalSumInsured(slip) <= 0
  const sumInsuredRow = (i: LineItem) => (
    <li
      key={i.id}
      className="flex justify-between items-start gap-6 border-b border-dashed py-1"
    >
      <div className="flex-1 min-w-0 text-justify">
        <HangingIndentText text={i.description} />
      </div>
      <span className="tabular whitespace-nowrap shrink-0 self-start">
        {money(i.amount, slip.currency)}
      </span>
    </li>
  )
  // Slip multi lokasi menulis "As Attached"; objek per lokasi dicetak di
  // lampiran DAFTAR LOKASI (Agus, 9 November 2026).
  const sectionList = (section: "section1" | "section2") => {
    if (multi) return <p className="mt-2 font-medium">{AS_ATTACHED}</p>
    return (
      <ul className="mt-2 flex flex-col gap-1">
        {locationGroups(slip)
          .flatMap((g) => g[section])
          .map((i) => sumInsuredRow(i))}
      </ul>
    )
  }
  // Slip ber-section (CAR, EAR) mengelompokkan objek per section.
  const objectSections = isProperty ? null : slipSectionTitles(slip)

  /** Satu objek Interest COB selain Property dan kendaraan. */
  const objectRow = (i: LineItem, index: number) => {
    const vehicleLabel = [i.vehicleBrandName, i.vehicleTypeName]
      .filter(Boolean)
      .join(" ")
    const numPrefix = isMultiItem(slip) ? `${index + 1}. ` : ""
    const vPrefix = vehicleLabel ? `${vehicleLabel}${i.description ? " — " : ""}` : ""
    return (
      <li
        key={i.id}
        className="flex justify-between items-start gap-6 border-b border-dashed py-1"
      >
        <div className="flex-1 min-w-0 text-justify leading-relaxed">
          {numPrefix || vPrefix ? (
            <div className="flex gap-2 text-justify">
              {numPrefix ? (
                <span className="shrink-0 select-none font-semibold">
                  {numPrefix}
                </span>
              ) : null}
              <div className="flex-1 min-w-0 text-justify">
                {vPrefix ? (
                  <span className="font-semibold text-foreground mr-1.5">
                    {vPrefix}
                  </span>
                ) : null}
                <HangingIndentText text={i.description} />
              </div>
            </div>
          ) : (
            <HangingIndentText text={i.description} />
          )}
        </div>
        {withoutSumInsured ? null : (
          <span className="tabular whitespace-nowrap shrink-0 self-start">
            {/* Nilai "limit saja" tidak ikut Total Sum Insured di bawah. */}
            {isLimitOnlyItem(slip.cob, i) ? "Limit " : ""}
            {money(i.amount, slip.currency)}
          </span>
        )}
      </li>
    )
  }

  return (
    <>
      <SectionHeading>INTEREST INSURED</SectionHeading>
      {objectSections ? (
        <div className="flex flex-col gap-4 text-[13px]">
          {([1, 2] as const).map((section) => {
            const items = slip.interestItems.filter((i) => itemSection(i) === section)
            if (!items.length) return null
            return (
              <div key={section}>
                <p className="font-semibold">{objectSections[section - 1]}</p>
                <ul className="mt-1 flex flex-col gap-1">
                  {items.map((i) => objectRow(i, slip.interestItems.indexOf(i)))}
                </ul>
              </div>
            )
          })}
        </div>
      ) : isProperty ? (
        <div className="flex flex-col gap-4 text-[13px]">
          {/* Objek tetap dicetak walau teks Interest section kosong; release
              tidak mewajibkan teks itu (temuan SIT 8 November 2026). */}
          {slip.interestSection1 || slip.sumInsuredSection1.length ? (
            <div>
              <p className="font-semibold">Section 1 — Material Damage</p>
              {slip.interestSection1 ? (
                <HangingIndentText
                  text={slip.interestSection1}
                  className="mt-1 leading-relaxed text-justify"
                />
              ) : null}
              {sectionList("section1")}
              <p className="mt-1 flex justify-between text-xs font-medium">
                <span>Subtotal Section 1</span>
                <span className="tabular">
                  {money(sumItems(slip.sumInsuredSection1), slip.currency)}
                </span>
              </p>
            </div>
          ) : null}

          {slip.interestSection2 || slip.sumInsuredSection2.length ? (
            <div>
              <p className="font-semibold">Section 2 — Business Interruption</p>
              {slip.interestSection2 ? (
                <HangingIndentText
                  text={slip.interestSection2}
                  className="mt-1 leading-relaxed text-justify"
                />
              ) : null}
              {sectionList("section2")}
              <p className="mt-1 flex justify-between text-xs font-medium">
                <span>Subtotal Section 2</span>
                <span className="tabular">
                  {money(sumItems(slip.sumInsuredSection2), slip.currency)}
                </span>
              </p>
            </div>
          ) : null}
        </div>
      ) : (
        <ul className="flex flex-col gap-2 text-[13px]">
          {slip.interestItems.map((i, index) => {
            const isVehicle = slip.cob === "Motor Vehicle" || Boolean(i.vehicleBrandId || i.vehicleBrandName)
            if (isVehicle) {
              const parsed = !i.licensePlate && !i.chassisNumber && i.description
                ? parseVehicleDescription(i.description)
                : {}
              const brand = i.vehicleBrandName || ""
              const type = i.vehicleTypeName || ""
              const model = i.vehicleModel ?? parsed.vehicleModel ?? ""
              const year = i.year ?? parsed.year ?? ""
              const plate = i.licensePlate ?? parsed.licensePlate ?? ""
              const chassis = i.chassisNumber ?? parsed.chassisNumber ?? ""
              const engine = i.engineNumber ?? parsed.engineNumber ?? ""
              const color = i.color ?? parsed.color ?? ""

              const titleParts = [brand, type, model].filter(Boolean).join(" ")
              const fullTitle = titleParts || i.description || "Kendaraan Bermotor"

              return (
                <li
                  key={i.id}
                  className="flex justify-between items-start gap-6 border-b border-dashed py-1.5"
                >
                  <div className="flex flex-col gap-0.5">
                    <div className="font-semibold text-foreground">
                      {/* Nomor kendaraan dirujuk jadwal premi slip multi kendaraan. */}
                      {isMultiVehicle(slip) ? `${index + 1}. ` : ""}
                      {fullTitle}
                      {year ? ` (${year})` : ""}
                    </div>
                    <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5">
                      {plate ? (
                        <span>
                          Plat: <strong className="font-medium text-foreground">{plate}</strong>
                        </span>
                      ) : null}
                      {chassis ? (
                        <span>
                          No. Rangka: <span className="font-mono text-foreground">{chassis}</span>
                        </span>
                      ) : null}
                      {engine ? (
                        <span>
                          No. Mesin: <span className="font-mono text-foreground">{engine}</span>
                        </span>
                      ) : null}
                      {color ? (
                        <span>
                          Warna: <span className="text-foreground">{color}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className="tabular whitespace-nowrap font-medium text-foreground">
                    {money(i.amount, slip.currency)}
                  </span>
                </li>
              )
            }

            return objectRow(i, index)
          })}
        </ul>
      )}

      {/* Open cover tidak punya TSI; nilai per deklarasi dicatat di polis. */}
      {usesOpenCover(slip) || withoutSumInsured ? null : (
        <p className="mt-3 flex justify-between rounded bg-primary/8 px-3 py-2 text-[13px] font-semibold text-primary">
          {/* Nilai objek Liability adalah limit, seperti contoh slip LCH. */}
          <span>
            {slip.cob === "Liability" ? "Total Limit of Liability" : "Total Sum Insured"}
          </span>
          <span className="tabular">
            {/* Slip floating: "On Floating Stock – IDR …", seperti slip 015/LCH-PLCMT/PS-PAR/X/2026. */}
            {floatingText ? `${floatingText} – ` : ""}
            {money(totalSumInsured(slip), slip.currency)}
          </span>
        </p>
      )}
    </>
  )
}

/**
 * Rate slip open cover per kategori, tanpa tabel premi dan Total Payable,
 * seperti CI MOP Rukma Padaya Trans dan container open cover Salam Pacific.
 */
export function OpenCoverRateBlock({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  /** Quotation Slip Internal LCH: additional discount per deklarasi (Agus, 4 Desember 2026). */
  internal?: boolean
}) {
  const rates = (slip.openCoverRates ?? []).filter((r) => r.label.trim() || r.rate != null)
  const additionalPct = internal ? slip.additionalDiscountPct || 0 : 0
  const premiumRows: InfoRow[] = [["Premium", "As per declaration"]]
  if (additionalPct > 0) {
    premiumRows.push([
      "Additional Discount",
      `${num(additionalPct, 2)}% of premium per declaration`,
    ])
  }
  return (
    <>
      <SectionHeading>RATE</SectionHeading>
      <table className="w-full text-[12.5px]">
        <tbody>
          {rates.map((r) => (
            <tr key={r.id} className="align-top">
              <td className="py-0.5 pr-2">
                <div className="flex gap-2 text-justify">
                  <span className="shrink-0 select-none">-</span>
                  <span className="flex-1 min-w-0 text-justify">{r.label || "—"}</span>
                </div>
              </td>
              <td className="w-3 py-0.5">:</td>
              <td className="tabular py-0.5 font-medium whitespace-nowrap">
                {openCoverRateText(r, slip.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-6">
        <InfoTable rows={premiumRows} />
      </div>
    </>
  )
}

/**
 * Coverage dari Detail Coverage & Ketentuan, sebelum INTEREST INSURED (LCH, 12 November 2026).
 * Paragraf dan baris barunya dipertahankan. Motor Vehicle tidak punya isian ini.
 */
export function CoverageBlock({ slip }: { slip: PlacingSlip }) {
  const text = slip.coverage?.trim()
  if (!text || !usesPropertyBlocks(slip.cob)) return null
  return (
    <>
      <SectionHeading>COVERAGE</SectionHeading>
      <HangingIndentText
        text={text}
        className="text-[13px] leading-relaxed"
      />
    </>
  )
}

export function DeductibleBlock({ slip }: { slip: PlacingSlip }) {
  // Deductible texts already name their peril, so no cover column; covers sharing a text print it
  // once as a "-" bullet. Per-section grouping lives in lib/slip-deductibles, shared with claims.
  const groups = deductibleGroups(slip)
  // Kalimat pengantar diketik user, tidak lagi otomatis (permintaan LCH,
  // 6 November 2026).
  const intro = slip.deductibleIntro?.trim()
  if (!groups.length && !intro && !slip.specialConditions) return null

  return (
    <>
      <SectionHeading>DEDUCTIBLE &amp; CONDITIONS</SectionHeading>
      <div className="flex flex-col gap-3 text-[13px]">
        {intro ? <p className="whitespace-pre-line text-justify">{intro}</p> : null}
        {/*
         * Deductible yang berbeda per unit dicetak per judul "Location 1" dst.,
         * kelompoknya menjorok di bawahnya (Agus, 13 November 2026).
         */}
        {deductiblesByUnit(groups).map((block) => {
          const list = block.groups.map((g) => (
            <div key={g.heading ?? "deductible"}>
              {g.heading ? (
                <p className="mb-1.5 font-semibold">{g.heading}</p>
              ) : null}
              <ul className="flex flex-col gap-1.5 text-[12.5px]">
                {g.texts.map((text) => (
                  <li key={text} className="flex gap-2 text-justify">
                    <span className="shrink-0 select-none" aria-hidden>-</span>
                    <span className="flex-1 min-w-0 whitespace-pre-line text-justify">{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))
          return block.unit ? (
            <div key={block.unit} className="avoid-break flex flex-col gap-1.5">
              <p className="font-bold">{block.unit}</p>
              <div className="flex flex-col gap-2 pl-4">{list}</div>
            </div>
          ) : (
            list
          )
        })}
        {slip.specialConditions ? (
          <div>
            <p className="font-semibold">Special Conditions</p>
            <HangingIndentText
              text={slip.specialConditions}
              className="mt-1 leading-relaxed text-[12.5px]"
            />
          </div>
        ) : null}
      </div>
    </>
  )
}

/**
 * Clause slip dicetak dari salinannya di slip_clauses; id master tidak ada di data contoh,
 * jadi tanpa salinan, clause yang tidak diedit hilang dari dokumen.
 */
function resolveClauses(
  clauseIds: string[],
  clauseOverrides: Record<string, ClauseOverride> | undefined,
  clauseCopies: Record<string, ClauseOverride> | undefined
) {
  const copies = Object.entries(clauseCopies ?? {}).map(([id, c]) => ({
    id,
    ...c,
  }))
  return resolveSlipClauses({ clauseIds, clauseOverrides }, copies)
}

export interface ClauseGroup {
  heading: string | null
  clauses: ResolvedClause[]
  /**
   * Klausula lampiran Marine Hull (AS ATTACHED): CI mencetaknya setelah tanda tangan, bukan di
   * CONDITIONS; daftar CLAUSES lain mencetaknya sebagai kelompok terakhir.
   */
  attached?: boolean
  /** Kelompok klausula slip jadwal kapal Marine Hull; null untuk judul bebas lama. */
  hullGroup?: HullClauseGroup | "" | null
}

/**
 * Property: klausula tanpa section dulu tanpa judul, lalu per section seperti INTEREST INSURED.
 * COB lain satu daftar atau kelompok berjudul; nomor ulang dari 1 per kelompok (Agus, 5 November 2026).
 */
export function clauseGroups(slip: PlacingSlip): ClauseGroup[] {
  const section1 = resolveClauses(
    slip.clauseIds,
    slip.clauseOverrides,
    slip.clauseCopies
  )
  const titles = slipSectionTitles(slip)
  const groups = titles
    ? [
        {
          heading: null,
          clauses: resolveClauses(
            slip.clauseIdsGeneral ?? [],
            slip.clauseOverridesGeneral,
            slip.clauseCopiesGeneral
          ),
        },
        { heading: titles[0], clauses: section1 },
        {
          heading: titles[1],
          clauses: resolveClauses(
            slip.clauseIdsSection2 ?? [],
            slip.clauseOverridesSection2,
            slip.clauseCopiesSection2
          ),
        },
      ]
    : usesHullSchedule(slip)
      ? // Marine Hull jadwal kapal: per section seperti CONDITIONS slip contoh (Harry, 30 November 2026).
        hullClauseBlocks(slip.clauseIds, slip.clauseGroups, slip.hullSchedule).map((b) => ({
          heading: b.heading,
          clauses: resolveClauses(b.ids, slip.clauseOverrides, slip.clauseCopies),
          hullGroup: b.group,
          ...(b.group === "attached" ? { attached: true } : {}),
        }))
      : clauseGroupBlocks(slip.clauseIds, slip.clauseGroups).map((b) => ({
          heading: b.title || null,
          clauses: resolveClauses(b.ids, slip.clauseOverrides, slip.clauseCopies),
        }))

  return groups.filter((g) => g.clauses.length > 0)
}

/** Judul section ikut di butir klausula pertamanya supaya tidak tertinggal di bawah halaman. */
function ClauseGroupHeading({
  children,
  first,
}: {
  children: string
  first: boolean
}) {
  return (
    <p className={cn("mb-1.5 text-[13px] font-semibold", !first && "mt-2")}>
      {children}
    </p>
  )
}

/**
 * Exclusion slip setelah CLAUSES, seperti CI CGL Orela (a sampai m) dan PL
 * Infiniti (1 sampai 7). Nomor dicetak seperti yang diketik.
 */
export function ExclusionsBlock({ slip }: { slip: PlacingSlip }) {
  const items = exclusionItems(slip.exclusions)
  if (!items.length) return null
  return (
    <>
      <SectionHeading>EXCLUSIONS</SectionHeading>
      <ul className="flex flex-col gap-1 text-[12.5px] leading-relaxed">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2 text-justify">
            {item.marker ? (
              <span className="w-6 shrink-0 select-none">{item.marker}</span>
            ) : null}
            <span className="flex-1 min-w-0 text-justify">{item.text}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

/**
 * Daftar judul klausula sebelum tanda tangan; wording lengkap di lampiran CLAUSE WORDINGS
 * setelah tanda tangan, di keempat dokumen slip (Harry, 9 November 2026).
 */
export function ClausesBlock({ slip }: { slip: PlacingSlip }) {
  const groups = clauseGroups(slip)
  if (!groups.length) return null

  return (
    <>
      <SectionHeading>CLAUSES</SectionHeading>
      <ol className="flex flex-col gap-2 text-[12px]">
        {groups.map((g, gi) =>
          g.clauses.map((c, i) => (
            <li key={`${gi}-${c.id}`} className="avoid-break">
              {g.heading && i === 0 ? (
                <ClauseGroupHeading first={gi === 0}>
                  {g.heading}
                </ClauseGroupHeading>
              ) : null}
              <div className="flex gap-2">
                <span className="shrink-0 select-none">{i + 1}.</span>
                <span className="flex-1 min-w-0 text-left">
                  {clauseTitleCase(c.title)}
                </span>
              </div>
            </li>
          ))
        )}
      </ol>
    </>
  )
}

/**
 * Daftar lampiran slip; isinya dikirim terpisah bersama PDF slip.
 * Keterangan dicetak, atau nama file bila keterangan kosong.
 */
export function AttachmentList({ slip }: { slip: PlacingSlip }) {
  const list = slip.attachments ?? []
  if (!list.length) return null
  return (
    <section className="avoid-break">
      <SectionHeading>ATTACHMENTS</SectionHeading>
      <ol className="list-decimal pl-5 text-[13px] leading-relaxed">
        {list.map((a) => (
          <li key={a.id} className="text-justify">{a.description || a.fileName}</li>
        ))}
      </ol>
    </section>
  )
}

/**
 * Lampiran daftar peserta PA grup; kolom yang kosong di semua baris tidak dicetak.
 * Usia dihitung pada tanggal mulai polis.
 */
export function ParticipantAppendix({ slip }: { slip: PlacingSlip }) {
  const list = slip.participants ?? []
  const mode = participantMode(slip)
  // Satu peserta sudah tercetak di baris PID / Insured Name (Travel: Insured Person). Health selalu
  // dicetak sebagai lampiran beserta plannya.
  if (list.length < (mode === "health" ? 1 : 2)) return null
  // Tertanggung Travel dan peserta Health tanpa sum insured per orang (Agus, 30 November 2026).
  const travel = mode === "travel"
  const health = mode === "health"
  const has = (key: keyof SlipParticipant) => list.some((p) => Boolean(p[key]))
  const ages = list.map((p) => participantAge(p.birthDate, slip.inceptionDate))
  const columns: { header: string; cell: (p: SlipParticipant, i: number) => React.ReactNode; right?: boolean }[] = [
    { header: "Nama", cell: (p) => p.name },
    ...(has("idNumber")
      ? [{ header: travel ? "No. Identitas / Paspor" : "No. Identitas", cell: (p: SlipParticipant) => p.idNumber }]
      : []),
    ...(has("workLocation") ? [{ header: "Lokasi Kerja", cell: (p: SlipParticipant) => p.workLocation }] : []),
    ...(has("position") ? [{ header: "Jabatan", cell: (p: SlipParticipant) => p.position }] : []),
    ...(has("relationship") ? [{ header: "Hubungan", cell: (p: SlipParticipant) => p.relationship }] : []),
    ...(has("level")
      ? [{ header: health ? "Plan" : "Level Jabatan", cell: (p: SlipParticipant) => p.level }]
      : []),
    ...(has("birthDate")
      ? [{ header: "Tgl Lahir", cell: (p: SlipParticipant) => participantDateText(p.birthDate) }]
      : []),
    ...(has("gender") ? [{ header: "Jenis Kelamin", cell: (p: SlipParticipant) => p.gender }] : []),
    ...(ages.some((a) => a != null)
      ? [{ header: "Usia", cell: (_: SlipParticipant, i: number) => ages[i] ?? "", right: true }]
      : []),
    ...(has("beneficiary") ? [{ header: "Ahli Waris", cell: (p: SlipParticipant) => p.beneficiary }] : []),
    ...(travel || health
      ? []
      : [
          {
            header: `Sum Insured (${slip.currency || "IDR"})`,
            cell: (p: SlipParticipant) => num(p.sumInsured, 2),
            right: true,
          },
        ]),
  ]
  const cell = "py-1 pr-2 align-top"
  return (
    <section className="print-break">
      <SectionHeading>{travel ? "DAFTAR TERTANGGUNG" : "DAFTAR PESERTA"}</SectionHeading>
      {health ? (
        // Ringkasan jumlah peserta per plan, seperti kalkulasi premi proposal health.
        <p className="mb-2 text-[11px]">
          {participantsPerPlan(list)
            .map((c) => `${c.plan}: ${c.count.toLocaleString("id-ID")} peserta`)
            .join(" · ")}
        </p>
      ) : null}
      <table className="w-full text-[11px]">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="w-10 py-1.5 pr-2 font-semibold">No</th>
            {columns.map((c) => (
              <th key={c.header} className={cn("py-1.5 pr-2 font-semibold", c.right && "text-right")}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((p, i) => (
            <tr key={p.id} className="avoid-break border-b border-dashed">
              <td className={cn(cell, "tabular")}>{i + 1}</td>
              {columns.map((c) => (
                <td key={c.header} className={cn(cell, c.right && "tabular text-right whitespace-nowrap")}>
                  {c.cell(p, i)}
                </td>
              ))}
            </tr>
          ))}
          {travel || health ? (
            <tr className="avoid-break bg-muted/60 font-bold">
              <td colSpan={columns.length + 1} className="px-2 py-1.5">
                Total {list.length.toLocaleString("id-ID")} {travel ? "tertanggung" : "peserta"}
              </td>
            </tr>
          ) : (
            <tr className="avoid-break bg-muted/60 font-bold">
              <td colSpan={columns.length} className="px-2 py-1.5">
                Total {list.length.toLocaleString("id-ID")} peserta
              </td>
              <td className="tabular px-2 py-1.5 text-right whitespace-nowrap">
                {num(participantsTotal(list), 2)}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  )
}

/**
 * Lampiran PREMIUM CALCULATION slip Health: premi per produk, plan, dan kategori peserta, seperti
 * perhitungan premi proposal MAG untuk PT Salam Pacific Indonesia Lines (Agus, 30 November 2026).
 * Premi = premi per orang × (1 + loading) × jumlah peserta; subtotal per produk dan total.
 */
export function HealthPremiumAppendix({ slip }: { slip: PlacingSlip }) {
  if (!usesHealthPremium(slip)) return null
  const table = slip.healthPremium
  const currency = slip.currency || "IDR"
  const cell = "border px-2 py-1 align-top"
  const right = "text-right tabular whitespace-nowrap"
  const totals = healthProductTotals(table)
  return (
    <section className="print-break">
      <SectionHeading>PREMIUM CALCULATION</SectionHeading>
      <table className="w-full border-collapse text-[11px] leading-snug">
        <thead className="bg-muted/60">
          <tr>
            <th className={cn(cell, "text-left font-semibold")}>Plan</th>
            <th className={cn(cell, "text-left font-semibold")}>Category</th>
            <th className={cn(cell, "text-right font-semibold")}>Premium per Person ({currency})</th>
            <th className={cn(cell, "text-right font-semibold")}>Loading</th>
            <th className={cn(cell, "text-right font-semibold")}>Participants</th>
            <th className={cn(cell, "text-right font-semibold")}>Premium ({currency})</th>
          </tr>
        </thead>
        {totals.map((total) => {
          const rows = table.rows.filter(
            (r) => (r.product.trim() || "Health").toLowerCase() === total.product.toLowerCase()
          )
          return (
            <tbody key={total.product} className="avoid-break">
              <tr className="bg-muted/40 font-semibold">
                <td colSpan={6} className={cell}>
                  {total.product}
                </td>
              </tr>
              {rows.map((r) => (
                <tr key={r.id} className="avoid-break">
                  <td className={cell}>{r.plan}</td>
                  <td className={cell}>{r.category}</td>
                  <td className={cn(cell, right)}>{num(loadedUnitPremium(r), 2)}</td>
                  <td className={cn(cell, right)}>{r.loadingPct ? `${num(r.loadingPct, 0, 2)}%` : ""}</td>
                  <td className={cn(cell, right)}>{(r.count ?? 0).toLocaleString("id-ID")}</td>
                  <td className={cn(cell, right)}>{num(healthRowPremium(r), 2)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td colSpan={4} className={cell}>
                  Total {total.product}
                </td>
                <td className={cn(cell, right)}>{total.count.toLocaleString("id-ID")}</td>
                <td className={cn(cell, right)}>{num(total.premium, 2)}</td>
              </tr>
            </tbody>
          )
        })}
        <tbody className="avoid-break">
          <tr className="bg-primary/8 font-bold text-primary">
            <td colSpan={4} className={cell}>
              Total Premium ({healthParticipantCount(table).toLocaleString("id-ID")} participants)
            </td>
            <td className={cell} />
            <td className={cn(cell, right)}>{num(healthTotalPremium(table), 2)}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-2 text-[10px] text-muted-foreground">
        Premium per person includes loading where applicable.
      </p>
    </section>
  )
}

/**
 * Lampiran SCHEDULE OF BENEFITS slip Travel Insurance: limit per manfaat per kolom, misalnya
 * International dan Domestic seperti tabel manfaat Zurich Travel Insurance (Agus, 30 November 2026).
 * Baris berpenanda huruf (A., B.) dicetak tebal sebagai judul kelompok.
 */
export function BenefitScheduleAppendix({ slip }: { slip: PlacingSlip }) {
  const schedule = slip.benefitSchedule
  if (!usesBenefitSchedule(slip) || !schedule?.rows.length) return null
  const cell = "border px-2 py-1 align-top"
  return (
    <section className="print-break">
      <SectionHeading>SCHEDULE OF BENEFITS</SectionHeading>
      <table className="w-full border-collapse text-[11px] leading-snug">
        <thead className="bg-muted/60">
          <tr>
            <th className={cn(cell, "w-10 text-left font-semibold")}>No</th>
            <th className={cn(cell, "text-left font-semibold")}>Benefit</th>
            {schedule.columns.map((c, i) => (
              // Kolom limit berbagi paling banyak 56% lebar (2 kolom Travel 22%, 4 plan Health 14%),
              // supaya kolom Benefit tetap terbaca.
              <th
                key={i}
                className={cn(cell, "text-right font-semibold")}
                style={{ width: `${Math.min(22, Math.floor(56 / schedule.columns.length))}%` }}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {schedule.rows.map((row) => {
            const heading = isBenefitHeading(row)
            return (
              <tr key={row.id} className={cn("avoid-break", heading && "bg-muted/40 font-semibold")}>
                <td className={cell}>{row.no}</td>
                <td className={cn(cell, "whitespace-pre-line")}>{row.benefit}</td>
                {schedule.columns.map((_, i) => (
                  <td key={i} className={cn(cell, "text-right whitespace-pre-line")}>
                    {row.values[i] ?? ""}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

/** Wording lengkap di akhir dokumen, dipakai Placing Slip dan Quotation Slip. */
export function ClauseWordingAppendix({ slip }: { slip: PlacingSlip }) {
  const groups = clauseGroups(slip)
  if (!groups.length) return null

  return (
    <section className="print-break">
      <SectionHeading>CLAUSE WORDINGS</SectionHeading>
      <div className="flex flex-col gap-3 text-[12px]">
        {groups.map((g, gi) =>
          g.clauses.map((c, i) => (
            <div key={`${gi}-${c.id}`} className="avoid-break">
              {g.heading && i === 0 ? (
                <ClauseGroupHeading first={gi === 0}>
                  {g.heading}
                </ClauseGroupHeading>
              ) : null}
              <div className="flex gap-2">
                <span className="shrink-0 select-none font-semibold text-left">
                  {i + 1}.
                </span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-left">
                    {c.title}
                  </p>
                  {wordingText(c.wording) ? (
                    <div
                      className="rte-prose mt-0.5 text-[12px]"
                      dangerouslySetInnerHTML={{
                        __html: hangNumberedWording(sanitizeHtml(c.wording)),
                      }}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  )
}

export interface PremiumRow {
  label: string
  rate: string
  premium: number
  emphasis?: "total"
}

// Rates keep their full precision so the printed premium can be rechecked.
const rateText = (rate: number) => num(rate, 2, 6)

export function premiumRows(slip: PlacingSlip): PremiumRow[] {
  // Premi baris dengan loss limit sudah dikali persentasenya.
  const rows: PremiumRow[] = slip.rateLines
    .filter((l) => l.rate !== null || l.premium > 0)
    .map((l) => ({
      label:
        l.lossLimitPct != null && !BI_RATE_LABELS.includes(l.label)
          ? `${l.label} (Loss Limit ${num(l.lossLimitPct, 0, 4)}%)`
          : coverLabel(slip, l),
      // Premi flat dicetak "Flat" di kolom rate, seperti contoh slip LCH.
      rate: isFlatLine(slip.cob, l)
        ? "Flat"
        : l.rate !== null
          ? rateText(l.rate)
          : "—",
      premium: l.premium,
    }))

  slip.tplLines.forEach((l) => {
    rows.push({
      label: `Third Party Liability (Limit ${money(Number(l.basis ?? 0), slip.currency)})`,
      rate: l.rate !== null ? rateText(l.rate) : "—",
      premium: l.premium,
    })
  })
  slip.paLines.forEach((l) => {
    rows.push({
      label: `Personal Accident — ${l.label} (Limit ${money(Number(l.basis ?? 0), slip.currency)})`,
      rate: l.rate !== null ? rateText(l.rate) : "—",
      premium: l.premium,
    })
  })

  return rows.concat([
    {
      label: "Total Premium",
      rate: "",
      premium: totalPremium(slip),
      emphasis: "total",
    },
  ])
}

export function PremiumTable({
  slip,
  rows,
  unitLabel,
}: {
  slip: PlacingSlip
  rows: PremiumRow[]
  unitLabel: string
}) {
  return (
    <table className="w-full text-[12.5px]">
      <thead>
        <tr className="border-b text-left text-muted-foreground">
          <th className="py-2 font-semibold">Peril / Cover</th>
          <th className="w-28 py-2 text-right font-semibold">
            Rate ({unitLabel})
          </th>
          <th className="w-40 py-2 text-right font-semibold">Premium</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr
            key={`${r.label}-${i}`}
            className={cn(
              "border-b",
              r.emphasis === "total" && "bg-muted/60 font-bold"
            )}
          >
            <td className="py-2 pr-2">{r.label}</td>
            <td className="tabular py-2 text-right">{r.rate}</td>
            <td className="tabular py-2 text-right whitespace-nowrap">
              {moneyCents(r.premium, slip.currency)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * Discount, biaya, dan Total Payable. Cetakan internal (Quotation Slip Internal LCH, MoM poin 7)
 * menambahkan premi setelah discount, additional discount, dan premi setelah keduanya.
 */
export function PayableTable({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  internal?: boolean
}) {
  const afterDiscount = roundCents(totalPremium(slip) - discountAmount(slip))
  // Additional discount dari gross premium, sebelum discount (Agus, 25 November 2026).
  const additional = additionalDiscountFor(totalPremium(slip), slip.additionalDiscountPct)
  return (
    <table className="mt-4 w-full text-[12.5px]">
      <tbody>
        {slip.discountPct || internal ? (
          <tr className="border-b">
            <td className="py-2">Discount ({num(slip.discountPct || 0, 2)}%)</td>
            <td className="tabular py-2 text-right">
              ({moneyCents(discountAmount(slip), slip.currency)})
            </td>
          </tr>
        ) : null}
        {internal ? (
          <>
            <tr className="border-b">
              <td className="py-2">Premium after discount</td>
              <td className="tabular py-2 text-right">
                {moneyCents(afterDiscount, slip.currency)}
              </td>
            </tr>
            <tr className="border-b">
              <td className="py-2">
                Additional Discount ({num(slip.additionalDiscountPct || 0, 2)}%)
              </td>
              <td className="tabular py-2 text-right">
                ({moneyCents(additional, slip.currency)})
              </td>
            </tr>
            <tr className="border-b font-semibold">
              <td className="py-2">Premium after additional discount</td>
              <td className="tabular py-2 text-right">
                {moneyCents(roundCents(afterDiscount - additional), slip.currency)}
              </td>
            </tr>
          </>
        ) : null}
        {slip.adminCost ? (
          <tr className="border-b">
            <td className="py-2">Admin Cost</td>
            <td className="tabular py-2 text-right">
              {moneyCents(slip.adminCost, slip.currency)}
            </td>
          </tr>
        ) : null}
        {slip.stampDuty ? (
          <tr className="border-b">
            <td className="py-2">Stamp Duty</td>
            <td className="tabular py-2 text-right">
              {moneyCents(slip.stampDuty, slip.currency)}
            </td>
          </tr>
        ) : null}
        {internal && slipChargesPaidByLch(slip) ? (
          // Polis dibayar penuh LCH (Harry, 26 November 2026).
          <tr className="border-b">
            <td className="py-2">Admin Cost + Stamp Duty borne by LCH</td>
            <td className="tabular py-2 text-right">
              ({moneyCents(slipChargesPaidByLch(slip), slip.currency)})
            </td>
          </tr>
        ) : null}
        <tr className="bg-primary/8 text-primary">
          <td className="px-2 py-2.5 font-bold">Total Payable</td>
          <td className="tabular px-2 py-2.5 text-right font-bold">
            {moneyCents(internal ? internalTotalPayable(slip) : totalPayable(slip), slip.currency)}
          </td>
        </tr>
      </tbody>
    </table>
  )
}

/**
 * Rate with a multiplier prints like the LCH CI: "0,450000‰ × 85% = 0,382500‰"
 * for loss limit, and BI basis × indemnity period scale other than 12 months.
 */
function rateFormula(
  line: ParEqvetLine,
  bi: ReturnType<typeof biRateBasis>
) {
  const biBase =
    line.label === BI_RATE_LABELS[0]
      ? bi.par
      : line.label === BI_RATE_LABELS[1]
        ? bi.eqvet
        : null
  if (biBase != null && bi.scalePct !== 100) {
    return `${ratePermilText(biBase)} × ${num(bi.scalePct, 0, 1)}% = ${line.rateText}`
  }
  if (line.ratePermil != null && line.lossLimitPct != null) {
    const effective = (line.ratePermil * line.lossLimitPct) / 100
    return `${line.rateText} × ${num(line.lossLimitPct, 0, 4)}% = ${ratePermilText(effective)}`
  }
  return line.rateText
}

/** Formats Property rate list with full peril titles and per mil rates. */
export function ParEqvetRateBlock({ slip }: { slip: PlacingSlip }) {
  const calc = calculateParEqvet(slip)
  const bi = biRateBasis(slip)
  const allLines = [...calc.par.lines, ...calc.eqvet.lines].filter(
    (l) => l.ratePercent != null
  )

  return (
    // Columns keep every colon and rate aligned, as on the LCH CI.
    <table className="w-full text-[12.5px]">
      <tbody>
        {allLines.map((line) => (
          <tr key={line.id} className="align-top">
            <td className="py-0.5 pr-2">
              <div className="flex gap-2 text-justify">
                <span className="shrink-0 select-none">-</span>
                <span className="flex-1 min-w-0 text-justify">{line.fullName}</span>
              </div>
            </td>
            <td className="w-3 py-0.5">:</td>
            <td className="tabular py-0.5 font-medium whitespace-nowrap">
              {rateFormula(line, bi)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const CELL = "tabular py-1 whitespace-nowrap"

/**
 * Currency, amount, and +/- marker in separate cells so every IDR, digit, and
 * marker lines up down the column.
 */
function AmountCells({
  value,
  currency,
  sign,
  negative,
  className = "",
}: {
  value: number
  currency: string
  sign?: "+" | "-"
  negative?: boolean
  className?: string
}) {
  return (
    <>
      <td className={`${CELL} pr-1.5 ${className}`}>
        {CURRENCY_SYMBOL[currency] ?? currency}
      </td>
      <td className={`${CELL} text-right ${className}`}>
        {negative ? "(" : ""}
        {num(value, 2)}
        {/* Hanging parenthesis keeps the digits aligned with other rows. */}
        {negative ? <span className="absolute">)</span> : null}
      </td>
      <td className={`${CELL} w-5 pl-2.5 ${className}`}>{sign ?? ""}</td>
    </>
  )
}

function SummaryRow({
  label,
  className = "",
  ...amount
}: {
  label: string
  className?: string
} & Parameters<typeof AmountCells>[0]) {
  return (
    <tr className={className}>
      <td colSpan={6} className="py-1">
        {label}
      </td>
      <AmountCells {...amount} />
    </tr>
  )
}

function ParEqvetGroupSection({
  group,
  currency,
  additionalPct = null,
}: {
  group: ParEqvetGroup
  currency: string
  /** Persen additional discount; diisi hanya untuk cetakan internal (MoM poin 7). */
  additionalPct?: number | null
}) {
  if (!group.lines.length) return null
  const lastIndex = group.lines.length - 1
  const internal = additionalPct != null
  const additional = internal ? additionalDiscountFor(group.subtotal, additionalPct) : 0
  // Kelompok yang dibayar penuh LCH: biaya polisnya juga ditanggung LCH (Harry, 26 November 2026).
  const lchCharges =
    internal && parEqvetGroupPaidByLch(group, additionalPct ?? 0) ? group.policyCost : 0

  return (
    <tbody>
      {group.lines.map((l, i) => (
        <tr key={l.id} className="border-b border-border/40 align-top">
          <td className="py-1 pr-2">{l.formulaLabel}</td>
          <td className="w-3 py-1">:</td>
          <td className={`${CELL} pr-1.5`}>
            {CURRENCY_SYMBOL[currency] ?? currency}
          </td>
          <td className={`${CELL} pr-2 text-right`}>{num(l.basis, 2)}</td>
          <td className={`${CELL} pr-2`}>
            x {l.rateText}
            {l.lossLimitPct != null ? ` x ${num(l.lossLimitPct, 0, 4)}%` : ""}
          </td>
          <td className="w-4 py-1">=</td>
          <AmountCells
            value={l.premium}
            currency={currency}
            sign={i === lastIndex && group.lines.length > 1 ? "+" : undefined}
          />
        </tr>
      ))}

      <SummaryRow
        label={`Premium ${group.name}`}
        className="border-t font-semibold"
        value={group.subtotal}
        currency={currency}
      />

      {group.discountPct > 0 || internal ? (
        <>
          <SummaryRow
            label={`Discount (${num(group.discountPct, 2)}%)`}
            className="text-muted-foreground"
            value={group.discountAmount}
            currency={currency}
            negative
            sign="-"
          />
          <SummaryRow
            label="Premium after discount"
            value={group.afterDiscount}
            currency={currency}
          />
        </>
      ) : null}

      {internal ? (
        <>
          <SummaryRow
            label={`Additional Discount (${num(additionalPct, 2)}%)`}
            className="text-muted-foreground"
            value={additional}
            currency={currency}
            negative
            sign="-"
          />
          <SummaryRow
            label="Premium after additional discount"
            className="font-semibold"
            value={roundCents(group.afterDiscount - additional)}
            currency={currency}
          />
        </>
      ) : null}

      <SummaryRow
        label="Policy Cost + Stamp Duty"
        value={group.policyCost}
        currency={currency}
        sign="+"
      />

      {lchCharges ? (
        <SummaryRow
          label="Policy Cost + Stamp Duty borne by LCH"
          className="text-muted-foreground"
          value={lchCharges}
          currency={currency}
          negative
          sign="-"
        />
      ) : null}

      <SummaryRow
        label={`Total Premium ${group.name}`}
        className="border-t border-b font-bold"
        value={roundCents(group.total - additional - lchCharges)}
        currency={currency}
      />
    </tbody>
  )
}

/** Grouped PAR and EQVET calculation with open formulas, group deductions, and grand total. */
export function ParEqvetCalculationBlock({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  /** Quotation Slip Internal LCH: tiap kelompok ikut additional discount (MoM poin 7). */
  internal?: boolean
}) {
  const calc = calculateParEqvet(slip)
  const additionalPct = internal ? slip.additionalDiscountPct || 0 : null

  return (
    // One table so PAR, EQVET, and the grand total share column widths.
    <table className="w-full text-[12.5px]">
      <ParEqvetGroupSection group={calc.par} currency={calc.currency} additionalPct={additionalPct} />
      {calc.par.lines.length > 0 && calc.eqvet.lines.length > 0 ? (
        <tbody aria-hidden>
          <tr>
            <td colSpan={9} className="h-4" />
          </tr>
        </tbody>
      ) : null}
      <ParEqvetGroupSection group={calc.eqvet} currency={calc.currency} additionalPct={additionalPct} />
      <tbody>
        <tr aria-hidden>
          <td colSpan={9} className="h-4" />
        </tr>
        <SummaryRow
          label="GRAND TOTAL PREMIUM (PAR+EQVET)"
          className="border-t-2 border-primary/40 text-[13px] font-bold"
          value={internal ? internalTotalPayable(slip) : calc.grandTotal}
          currency={calc.currency}
        />
      </tbody>
    </table>
  )
}

/** Objek dan sum insured satu section lokasi, untuk kolom Objek dan Sum Insured. */
function sectionObject(group: LocationGroup, bi: boolean) {
  const items = bi ? group.section2 : group.section1
  return {
    text:
      items
        .map((i) => i.description.trim())
        .filter(Boolean)
        .join(", ") || "—",
    amount: sumItems(items),
  }
}

/**
 * Baris jadwal premi satu polis (PAR atau EQVET). Nomor lokasi di baris pertama lokasi,
 * objek dan sum insured di baris pertama tiap section, karena baris BI memakai Section 2.
 */
function scheduleRows(lines: ParEqvetLine[], groups: LocationGroup[]) {
  let previous = ""
  return lines
    .filter((l) => l.ratePercent != null)
    .map((line) => {
      const bi = BI_RATE_LABELS.includes(line.label)
      const key = `${line.locationNo}:${bi ? 2 : 1}`
      const newLocation = !previous.startsWith(`${line.locationNo}:`)
      const newSection = key !== previous
      previous = key
      const group = groups.find((g) => g.no === line.locationNo)
      return {
        line,
        locationNo: newLocation ? line.locationNo : null,
        object: newSection && group ? sectionObject(group, bi) : null,
      }
    })
}

/** Satu baris total di badan dokumen; rinciannya di tabel lampiran. */
function AttachedTotal({ label, value }: { label: string; value: string }) {
  return (
    <p className="mt-3 flex justify-between rounded bg-primary/8 px-3 py-2 text-[13px] font-bold text-primary">
      <span>{label}</span>
      <span className="tabular">{value}</span>
    </p>
  )
}

/**
 * Badan dokumen Property multi lokasi: RATE bila semua lokasi sama, premi "As Attached", Grand Total.
 * Jadwal premi per lokasi di lampiran DAFTAR LOKASI (Opsi B; Harry 5 dan Agus 9 November 2026).
 */
export function LocationPremiumAttached({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  /** Quotation Slip Internal LCH: total setelah additional discount (MoM poin 7). */
  internal?: boolean
}) {
  const calc = calculateParEqvet(slip)
  const groups = locationGroups(slip)
  const sharedRates = locationsShareRates(slip)
  const first = groups[0]
  return (
    <>
      {sharedRates ? (
        <>
          <SectionHeading>RATE</SectionHeading>
          <ParEqvetRateBlock
            slip={{
              ...slip,
              locations: [first.location],
              sumInsuredSection1: first.section1,
              sumInsuredSection2: first.section2,
              rateLines: first.rateLines,
            }}
          />
        </>
      ) : null}
      <div className="mt-6">
        <InfoTable rows={[[sharedRates ? "Premium" : "Rate & Premium", AS_ATTACHED]]} />
      </div>
      <AttachedTotal
        label={isParEqvetSlip(slip) ? "Grand Total Premium (PAR+EQVET)" : "Total Payable"}
        value={moneyCents(internal ? internalTotalPayable(slip) : calc.grandTotal, calc.currency)}
      />
    </>
  )
}

/**
 * Jadwal premi per lokasi dan cover, PAR dan EQVET terpisah, lalu Discount,
 * Policy Cost, dan Stamp Duty sebelum Grand Total.
 */
function LocationScheduleTable({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  internal?: boolean
}) {
  const calc = calculateParEqvet(slip)
  const additionalPct = slip.additionalDiscountPct || 0
  const additional = roundCents(
    [calc.par, calc.eqvet].reduce(
      (sum, g) => sum + additionalDiscountFor(g.subtotal, additionalPct),
      0
    )
  )
  const parEqvet = isParEqvetSlip(slip)
  const groups = locationGroups(slip)
  const currency = calc.currency
  const amount = (value: number) => num(value, 2)
  const policies = [calc.par, calc.eqvet].filter((g) => g.subtotal > 0).length
  const discount = roundCents(calc.par.discountAmount + calc.eqvet.discountAmount)
  const sections = [calc.par, calc.eqvet]
    .map((group) => ({ group, rows: scheduleRows(group.lines, groups) }))
    .filter((s) => s.rows.length > 0 || s.group.subtotal > 0)
  const cell = "py-1.5 pr-2 align-top"

  return (
      <table className="w-full text-[12px]">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="w-14 py-2 pr-2 font-semibold">Lokasi</th>
            <th className="py-2 pr-2 font-semibold">Objek</th>
            <th className="py-2 pr-2 text-right font-semibold">
              Sum Insured ({currency})
            </th>
            <th className="py-2 pr-2 font-semibold">Cover</th>
            <th className="py-2 pr-2 text-right font-semibold">Rate</th>
            <th className="py-2 text-right font-semibold">
              Premium ({currency})
            </th>
          </tr>
        </thead>
        <tbody>
          {sections.map(({ group, rows }) => (
            <Fragment key={group.name}>
              {rows.map(({ line, locationNo, object }) => (
                <tr key={line.id} className="avoid-break border-b border-dashed">
                  <td className={cell}>{locationNo ?? ""}</td>
                  <td className={cell}>{object?.text ?? ""}</td>
                  <td className={cn(cell, "tabular text-right whitespace-nowrap")}>
                    {object ? amount(object.amount) : ""}
                  </td>
                  <td className={cn(cell, "whitespace-nowrap")}>
                    {line.formulaLabel}
                  </td>
                  <td className={cn(cell, "tabular text-right whitespace-nowrap")}>
                    {line.rateText}
                    {line.lossLimitPct != null
                      ? ` × ${num(line.lossLimitPct, 0, 4)}%`
                      : ""}
                  </td>
                  <td className="tabular py-1.5 text-right align-top whitespace-nowrap">
                    {amount(line.premium)}
                  </td>
                </tr>
              ))}
              <tr className="avoid-break border-b font-semibold">
                <td colSpan={5} className="py-1.5 pr-2">
                  {/* Slip tanpa baris PAR/EQVET, misalnya Terrorism & Sabotage, satu kelompok saja. */}
                  {parEqvet ? `Premium ${group.name}` : "Premium"}
                </td>
                <td className="tabular py-1.5 text-right whitespace-nowrap">
                  {amount(group.subtotal)}
                </td>
              </tr>
            </Fragment>
          ))}
          {calc.par.discountPct > 0 || internal ? (
            <tr className="avoid-break border-b">
              <td colSpan={4} className="py-1.5 pr-2">
                Discount
              </td>
              <td className="tabular py-1.5 pr-2 text-right">
                {num(calc.par.discountPct, 0, 2)}%
              </td>
              <td className="tabular py-1.5 text-right whitespace-nowrap">
                ({amount(discount)})
              </td>
            </tr>
          ) : null}
          {internal ? (
            <tr className="avoid-break border-b">
              <td colSpan={4} className="py-1.5 pr-2">
                Additional Discount
              </td>
              <td className="tabular py-1.5 pr-2 text-right">
                {num(additionalPct, 0, 2)}%
              </td>
              <td className="tabular py-1.5 text-right whitespace-nowrap">
                ({amount(additional)})
              </td>
            </tr>
          ) : null}
          <tr className="avoid-break border-b">
            <td colSpan={5} className="py-1.5 pr-2">
              Policy Cost
            </td>
            <td className="tabular py-1.5 text-right whitespace-nowrap">
              {amount(roundCents((slip.adminCost || 0) * policies))}
            </td>
          </tr>
          <tr className="avoid-break border-b">
            <td colSpan={5} className="py-1.5 pr-2">
              Stamp Duty
            </td>
            <td className="tabular py-1.5 text-right whitespace-nowrap">
              {amount(roundCents((slip.stampDuty || 0) * policies))}
            </td>
          </tr>
          {internal && slipChargesPaidByLch(slip) ? (
            // Polis dibayar penuh LCH (Harry, 26 November 2026).
            <tr className="avoid-break border-b">
              <td colSpan={5} className="py-1.5 pr-2">
                Policy Cost + Stamp Duty borne by LCH
              </td>
              <td className="tabular py-1.5 text-right whitespace-nowrap">
                ({amount(slipChargesPaidByLch(slip))})
              </td>
            </tr>
          ) : null}
          <tr className="avoid-break bg-primary/8 font-bold text-primary">
            <td colSpan={5} className="px-2 py-2">
              Grand Total Premium (PAR+EQVET)
            </td>
            <td className="tabular px-2 py-2 text-right whitespace-nowrap">
              {amount(internal ? internalTotalPayable(slip) : calc.grandTotal)}
            </td>
          </tr>
        </tbody>
      </table>
  )
}

/** Judul lampiran tabel: nama tertanggung dan periode, seperti CI Truckindo. */
function AppendixTitle({ slip, title }: { slip: PlacingSlip; title: string }) {
  const [periodLabel, periodText] = slipPeriodRow(slip)
  return (
    <div className="mb-4">
      <SectionHeading>{title}</SectionHeading>
      <p className="text-[12.5px] font-semibold">{slip.insuredName.trim() || "—"}</p>
      <p className="text-[12px] text-muted-foreground">
        {periodLabel}: {periodText.split("\n")[0]}
      </p>
    </div>
  )
}

/**
 * Lampiran DAFTAR LOKASI Property multi lokasi: alamat, okupasi, kelas, objek, lalu jadwal premi.
 * Badan dokumen cukup menulis "As Attached" (Agus, 9 November 2026).
 */
export function LocationScheduleAppendix({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  /** Quotation Slip Internal LCH: jadwal premi ikut additional discount (MoM poin 7). */
  internal?: boolean
}) {
  if (!isMultiLocation(slip)) return null
  const groups = locationGroups(slip)
  const currency = slip.currency || "IDR"
  const amount = (value: number) => num(value, 2)
  const cell = "py-1.5 pr-2 align-top"
  const items = (list: LineItem[]) =>
    list.length ? (
      <ul className="flex flex-col gap-0.5">
        {list.map((i) => (
          <li key={i.id} className="flex justify-between items-start gap-3">
            <div className="flex-1 min-w-0 text-justify">
              <HangingIndentText text={i.description || "—"} />
            </div>
            <span className="tabular whitespace-nowrap shrink-0 self-start">{amount(i.amount || 0)}</span>
          </li>
        ))}
      </ul>
    ) : (
      "—"
    )
  const hasSection2 = groups.some((g) => g.section2.length > 0)

  return (
    <section className="print-break mt-10">
      <AppendixTitle slip={slip} title="DAFTAR LOKASI" />
      <table className="w-full text-[11.5px]">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="w-10 py-2 pr-2 font-semibold">No</th>
            <th className="py-2 pr-2 font-semibold">Risk Location</th>
            <th className="py-2 pr-2 font-semibold">Occupation / Class</th>
            <th className="py-2 pr-2 font-semibold">Section 1 — Material Damage ({currency})</th>
            {hasSection2 ? (
              <th className="py-2 pr-2 font-semibold">Section 2 — Business Interruption ({currency})</th>
            ) : null}
            <th className="py-2 text-right font-semibold">Sum Insured ({currency})</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.no} className="avoid-break border-b border-dashed">
              <td className={cell}>{g.no}</td>
              <td className={cn(cell, "whitespace-pre-line")}>
                {/* Tertanggung per lokasi seperti lampiran polis SPIL (MoM poin 6). */}
                {locationInsuredName(g.location, slip.insuredName) ? (
                  <span className="block font-semibold">
                    {locationInsuredName(g.location, slip.insuredName)}
                  </span>
                ) : null}
                {addressLines(g.location.riskLocation) || "—"}
              </td>
              <td className={cell}>
                {slipOccupationText(g.location) || "—"}
                {g.location.constructionClass ? (
                  <span className="block text-muted-foreground">
                    {constructionClassLabel(g.location.constructionClass)}
                  </span>
                ) : null}
              </td>
              <td className={cell}>{items(g.section1)}</td>
              {hasSection2 ? <td className={cell}>{items(g.section2)}</td> : null}
              <td className="tabular py-1.5 text-right align-top whitespace-nowrap">
                {amount(sumItems(g.section1) + sumItems(g.section2))}
              </td>
            </tr>
          ))}
          <tr className="avoid-break bg-muted/60 font-bold">
            <td colSpan={hasSection2 ? 5 : 4} className="px-2 py-2">
              Total Sum Insured
            </td>
            <td className="tabular px-2 py-2 text-right whitespace-nowrap">
              {amount(totalSumInsured(slip))}
            </td>
          </tr>
        </tbody>
      </table>
      <SectionHeading>PREMIUM CALCULATION</SectionHeading>
      <LocationScheduleTable slip={slip} internal={internal} />
    </section>
  )
}

const VEHICLE_ATTACHED_FIELDS = [
  "Merk / Model / Sub Model",
  "Type / Year of Built",
  "Police No.",
  "Chassis No. / Engine No.",
  "Colour",
] as const

/**
 * Badan dokumen slip Motor Vehicle multi kendaraan, seperti CI LCH Truckindo
 * dan SBI Fleet: rincian kendaraan "As Attached", lalu Total Sum Insured.
 */
function VehiclesAttachedInterest({ slip }: { slip: PlacingSlip }) {
  return (
    <>
      <SectionHeading>INTEREST INSURED</SectionHeading>
      <InfoTable
        rows={[
          [
            "Object of Insured",
            <table key="vehicle-attached-fields" className="w-full border-collapse">
              <tbody>
                {VEHICLE_ATTACHED_FIELDS.map((label, idx) => (
                  <tr key={label} className="align-top">
                    <td className={cn("w-px pr-3 whitespace-nowrap", idx > 0 && "pt-1")}>
                      {label}
                    </td>
                    <td className={cn("w-3", idx > 0 && "pt-1")}>:</td>
                    <td className={cn(idx > 0 && "pt-1")}>{AS_ATTACHED}</td>
                  </tr>
                ))}
              </tbody>
            </table>,
          ],
        ]}
      />
      <p className="mt-3 flex justify-between rounded bg-primary/8 px-3 py-2 text-[13px] font-semibold text-primary">
        <span>Total Sum Insured ({slip.interestItems.length} units)</span>
        <span className="tabular">{money(totalSumInsured(slip), slip.currency)}</span>
      </p>
    </>
  )
}

/** Badan dokumen slip Motor Vehicle multi kendaraan: "As Attached" dan Total Payable. */
export function VehiclePremiumAttached({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  /** Quotation Slip Internal LCH: total setelah additional discount (MoM poin 7). */
  internal?: boolean
}) {
  return (
    <>
      <div className="mt-6">
        <InfoTable rows={[["Rate & Premium", AS_ATTACHED]]} />
      </div>
      <AttachedTotal
        label="Total Payable"
        value={moneyCents(internal ? internalTotalPayable(slip) : totalPayable(slip), slip.currency)}
      />
    </>
  )
}

/**
 * DAFTAR UNIT KENDARAAN (Agus, 9 November 2026): kolom ditumpuk agar muat A4 portrait, karena Chrome
 * tetap memakai lebar portrait di halaman landscape. Lebar kolom ikut isi agar angka utuh (SIT-089).
 */
export function VehicleScheduleAppendix({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  /** Quotation Slip Internal LCH: total ikut additional discount (MoM poin 7). */
  internal?: boolean
}) {
  if (!isMultiVehicle(slip)) return null
  const { extensionLabels, rows } = vehicleSchedule(slip)
  const currency = slip.currency || "IDR"
  const nowrap = (text: string) => <span className="whitespace-nowrap">{text}</span>
  // Angka bulat tanpa ",00" seperti tabel CI Truckindo, supaya muat di A4 portrait.
  const amount = (value: number) => nowrap(num(value, 0, 2))
  const rate = (value: number | null | undefined) =>
    value == null ? "—" : nowrap(`${rateText(value)}%`)
  const heavy = /heavy/i.test(slip.typeOfCover || "")
  const th = "border px-1 py-1.5 text-left align-bottom font-semibold"
  const td = "border px-1 py-1 align-top"
  const right = "text-right tabular"
  const hasExt = extensionLabels.length > 0
  const hasTpl = rows.some((r) => r.tplLimit || r.tplPremium)
  const hasPa = rows.some((r) => r.paDriverLimit || r.paPassengerLimit)
  const multiYear = isMultiYearMotor(slip)
  const muted = "block text-muted-foreground"

  return (
    <section className="print-break mt-10">
      <AppendixTitle slip={slip} title={heavy ? "DAFTAR UNIT ALAT BERAT" : "DAFTAR UNIT KENDARAAN"} />
      <table className="w-full border-collapse text-[9px] leading-snug">
        <thead className="bg-muted/60">
          <tr>
            <th className={cn(th, "w-6")}>No</th>
            <th className={th}>Merk / Type / Model<span className={muted}>Tahun · Warna · No. Polisi</span></th>
            <th className={th}>No. Rangka<span className={muted}>No. Mesin</span></th>
            <th className={cn(th, "text-right")}>Sum Insured ({currency})</th>
            <th className={th}>
              Coverage
              {multiYear ? null : <span className={muted}>Rate · Premi</span>}
            </th>
            {hasExt ? (
              <th className={th}>
                Perluasan
                {multiYear ? null : <span className={muted}>Rate · Premi</span>}
              </th>
            ) : null}
            {hasTpl ? (
              <th className={th}>
                TPL
                <span className={muted}>{multiYear ? "Limit" : "Limit · Premi"}</span>
              </th>
            ) : null}
            {hasPa ? (
              <th className={th}>
                PA
                <span className={muted}>{multiYear ? "Limit" : "Limit · Premi"}</span>
              </th>
            ) : null}
            {multiYear ? null : <th className={cn(th, "text-right")}>Total Premi</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.no} className="avoid-break">
              <td className={cn(td, "text-center")}>{r.no}</td>
              <td className={td}>
                {r.vehicle.name}
                <span className={muted}>
                  {[r.vehicle.year, r.vehicle.color].filter(Boolean).join(" · ") || "—"}
                </span>
                <span className="block font-medium">{r.vehicle.plate || "—"}</span>
              </td>
              <td className={td}>
                {r.vehicle.chassis || "—"}
                <span className={muted}>{r.vehicle.engine || "—"}</span>
              </td>
              <td className={cn(td, right)}>{amount(r.sumInsured)}</td>
              <td className={td}>
                {r.coverage?.label ?? "—"}
                {!multiYear && r.coverage ? (
                  <span className={muted}>
                    {rate(r.coverage.rate)} · {amount(r.coverage.premium)}
                  </span>
                ) : null}
              </td>
              {hasExt ? (
                <td className={td}>
                  {extensionLabels
                    .filter((l) => r.extensions[l])
                    .map((l) => (
                      <span key={l} className="block">
                        {multiYear
                          ? extensionShort(l)
                          : `${extensionShort(l)} ${rate(r.extensions[l].rate)} · ${amount(r.extensions[l].premium)}`}
                      </span>
                    ))}
                </td>
              ) : null}
              {hasTpl ? (
                <td className={td}>
                  {r.tplLimit || (!multiYear && r.tplPremium) ? (
                    <>
                      {amount(r.tplLimit)}
                      {multiYear ? null : <span className={muted}>{amount(r.tplPremium)}</span>}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              ) : null}
              {hasPa ? (
                <td className={td}>
                  {r.paDriverLimit ? (
                    <span className="block">
                      Driver {amount(r.paDriverLimit)}
                      {multiYear ? null : <span className={muted}>{amount(r.paDriverPremium)}</span>}
                    </span>
                  ) : null}
                  {r.paPassengerLimit ? (
                    <span className="block">
                      Penumpang {amount(r.paPassengerLimit)}
                      {multiYear ? null : <span className={muted}>{amount(r.paPassengerPremium)}</span>}
                    </span>
                  ) : null}
                  {!r.paDriverLimit && !r.paPassengerLimit ? "—" : null}
                </td>
              ) : null}
              {multiYear ? null : <td className={cn(td, right, "font-semibold")}>{amount(r.total)}</td>}
            </tr>
          ))}
          <tr className="avoid-break font-bold">
            <td colSpan={3} className={cn(td, "text-right")}>Total</td>
            <td className={cn(td, right)}>{amount(rows.reduce((a, r) => a + r.sumInsured, 0))}</td>
            <td colSpan={1 + (hasExt ? 1 : 0) + (hasTpl ? 1 : 0) + (hasPa ? 1 : 0)} className={td} />
            {multiYear ? null : <td className={cn(td, right)}>{amount(totalPremium(slip))}</td>}
          </tr>
        </tbody>
      </table>
      {multiYear ? null : <SchedulePayableSummary slip={slip} internal={internal} />}
    </section>
  )
}

function SchedulePayableSummary({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  internal?: boolean
}) {
  const currency = slip.currency || "IDR"
  return (
    <table className="mt-3 ml-auto w-72 text-[11px]">
      <tbody>
        <tr className="border-b">
          <td className="py-1">Total Premium</td>
          <td className="tabular py-1 text-right">{moneyCents(totalPremium(slip), currency)}</td>
        </tr>
        {slip.discountPct || internal ? (
          <tr className="border-b">
            <td className="py-1">Discount ({num(slip.discountPct || 0, 2)}%)</td>
            <td className="tabular py-1 text-right">({moneyCents(discountAmount(slip), currency)})</td>
          </tr>
        ) : null}
        {internal ? (
          <tr className="border-b">
            <td className="py-1">
              Additional Discount ({num(slip.additionalDiscountPct || 0, 2)}%)
            </td>
            <td className="tabular py-1 text-right">
              (
              {moneyCents(
                additionalDiscountFor(totalPremium(slip), slip.additionalDiscountPct),
                currency
              )}
              )
            </td>
          </tr>
        ) : null}
        {slip.adminCost ? (
          <tr className="border-b">
            <td className="py-1">Admin Cost</td>
            <td className="tabular py-1 text-right">{moneyCents(slip.adminCost, currency)}</td>
          </tr>
        ) : null}
        {slip.stampDuty ? (
          <tr className="border-b">
            <td className="py-1">Stamp Duty</td>
            <td className="tabular py-1 text-right">{moneyCents(slip.stampDuty, currency)}</td>
          </tr>
        ) : null}
        {internal && slipChargesPaidByLch(slip) ? (
          // Polis dibayar penuh LCH (Harry, 26 November 2026).
          <tr className="border-b">
            <td className="py-1">Admin Cost + Stamp Duty borne by LCH</td>
            <td className="tabular py-1 text-right">
              ({moneyCents(slipChargesPaidByLch(slip), currency)})
            </td>
          </tr>
        ) : null}
        <tr className="font-bold">
          <td className="py-1">Total Payable</td>
          <td className="tabular py-1 text-right">
            {moneyCents(internal ? internalTotalPayable(slip) : totalPayable(slip), currency)}
          </td>
        </tr>
      </tbody>
    </table>
  )
}

/**
 * Lampiran PERHITUNGAN PREMI PER TAHUN POLIS untuk polis Motor Vehicle multi tahun (Agus,
 * 20 November 2026), seperti lampiran polis MAG PT Diraja Traillindo: per kendaraan, per tahun
 * polis, nilai atau limit × rate = premi.
 */
export function MultiYearPremiumAppendix({
  slip,
  internal = false,
}: {
  slip: PlacingSlip
  internal?: boolean
}) {
  const schedules = multiYearSchedule(slip)
  if (!schedules.length) return null
  const currency = slip.currency || "IDR"
  const yearCount = schedules[0].years.length
  const depreciation = depreciationPct(slip.multiYearDepreciationPct)
  const amount = (value: number) => <span className="whitespace-nowrap">{num(value, 2)}</span>
  const th = "border px-1.5 py-1.5 text-left align-bottom font-semibold"
  const td = "border px-1.5 py-1 align-top"
  const right = "text-right tabular"
  const coverName = (kind: string, label: string) => (kind === "pa" ? `PA ${label}` : label)

  return (
    <section className="print-break mt-10">
      <AppendixTitle slip={slip} title="PERHITUNGAN PREMI PER TAHUN POLIS" />
      <p className="mb-3 text-[11px] text-muted-foreground">
        {yearCount} tahun polis.{" "}
        {schedules.some((s) => (s.item.yearValues ?? []).some((v) => v != null))
          ? "Nilai kendaraan per tahun polis sesuai tabel. "
          : depreciation
            ? `Nilai kendaraan turun ${num(depreciation, 0, 2)}% per tahun dari nilai tahun sebelumnya. `
            : "Nilai kendaraan sama setiap tahun. "}
        Rate sama setiap tahun; TPL dan PA dihitung setiap tahun dengan limit yang sama.
      </p>
      <table className="w-full border-collapse text-[10px] leading-snug">
        <thead className="bg-muted/60">
          <tr>
            <th className={cn(th, "w-8")}>No</th>
            <th className={th}>Tahun Polis</th>
            <th className={th}>Coverage</th>
            <th className={cn(th, "text-right")}>Nilai / Limit ({currency})</th>
            <th className={cn(th, "text-right")}>Rate</th>
            <th className={cn(th, "text-right")}>Premi ({currency})</th>
          </tr>
        </thead>
        <tbody>
          {schedules.map((v) => (
            <Fragment key={v.item.id}>
              <tr className="avoid-break bg-muted/30">
                <td className={cn(td, "text-center font-semibold")}>{v.no}</td>
                <td colSpan={5} className={cn(td, "font-semibold")}>
                  {vehicleTitle(v.item) || v.item.description.split("\n")[0] || `Kendaraan ${v.no}`}
                </td>
              </tr>
              {v.years.map((y) =>
                y.rows.map((r, i) => (
                  <tr key={`${y.year.no}-${i}`} className="avoid-break">
                    <td className={td} />
                    <td className={td}>
                      {i === 0 ? (
                        <>
                          Tahun {y.year.no}
                          <span className="block whitespace-nowrap text-muted-foreground">
                            {dateShort(y.year.start)} – {dateShort(y.year.end)}
                          </span>
                          {y.year.factor < 1 ? (
                            <span className="block text-muted-foreground">
                              prorata {num(y.year.factor * 365, 0)}/365 hari
                            </span>
                          ) : null}
                        </>
                      ) : null}
                    </td>
                    <td className={td}>{coverName(r.kind, r.label)}</td>
                    <td className={cn(td, right)}>{amount(r.basis)}</td>
                    <td className={cn(td, right)}>{rateText(r.rate)}%</td>
                    <td className={cn(td, right)}>{amount(r.premium)}</td>
                  </tr>
                ))
              )}
              <tr className="avoid-break font-semibold">
                <td className={td} />
                <td colSpan={4} className={cn(td, "text-right")}>
                  Total Kendaraan {v.no}
                </td>
                <td className={cn(td, right)}>{amount(v.total)}</td>
              </tr>
            </Fragment>
          ))}
          <tr className="avoid-break font-bold">
            <td colSpan={5} className={cn(td, "text-right")}>
              Total Premium
            </td>
            <td className={cn(td, right)}>{amount(totalPremium(slip))}</td>
          </tr>
        </tbody>
      </table>
      <SchedulePayableSummary slip={slip} internal={internal} />
    </section>
  )
}

/** Uraian objek di jadwal premi: baris pertamanya saja, uraian lengkap sudah di INTEREST INSURED. */
function objectName(group: ItemGroup) {
  return group.item.description.split("\n")[0].trim() || `Objek ${group.no}`
}

/**
 * Rate & premium multi objek COB selain Property dan Motor Vehicle (Agus, 5 November 2026):
 * satu baris per objek atau per cover, lalu Total Premium; sisanya dicetak PayableTable.
 */
export function ObjectPremiumSchedule({ slip }: { slip: PlacingSlip }) {
  const groups = itemGroups(slip)
  const currency = slip.currency || "IDR"
  const amount = (value: number) => num(value, 2)
  const cell = "py-1.5 pr-2 align-top"

  return (
    <>
      <div className="mt-6">
        <InfoTable rows={[["Rate & Premium", "As per schedule below"]]} />
      </div>
      <SectionHeading>PREMIUM CALCULATION</SectionHeading>
      <table className="w-full text-[12px]">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="w-12 py-2 pr-2 font-semibold">No</th>
            <th className="py-2 pr-2 font-semibold">Objek</th>
            <th className="py-2 pr-2 text-right font-semibold">
              Sum Insured ({currency})
            </th>
            <th className="py-2 pr-2 text-right font-semibold">Rate</th>
            <th className="py-2 text-right font-semibold">
              Premium ({currency})
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            // Satu baris per cover objek, misalnya ICC "A" dan War; objek
            // limit saja tidak berpremi, jadi cukup satu baris.
            const limit = isLimitOnlyItem(slip.cob, g.item)
            const lines: (RateLine | null)[] = g.rateLines.length
              ? limit
                ? g.rateLines.slice(0, 1)
                : g.rateLines
              : [null]
            const multi = lines.length > 1
            return lines.map((l, i) => (
              <tr key={l?.id ?? g.item.id} className="avoid-break border-b border-dashed">
                <td className={cell}>{i === 0 ? g.no : ""}</td>
                <td className={cell}>
                  {i === 0 ? (
                    <span className="line-clamp-2">{objectName(g)}</span>
                  ) : null}
                  {multi && l ? (
                    <span className="block text-muted-foreground">
                      {coverLabel(slip, l)}
                    </span>
                  ) : null}
                </td>
                <td className={cn(cell, "tabular text-right whitespace-nowrap")}>
                  {i === 0 ? amount(g.item.amount || 0) : ""}
                </td>
                <td className={cn(cell, "tabular text-right whitespace-nowrap")}>
                  {isLimitOnlyItem(slip.cob, g.item)
                    ? "Limit"
                    : l && isFlatLine(slip.cob, l)
                      ? "Flat"
                      : l?.rate != null
                        ? `${rateText(l.rate)}%`
                        : "—"}
                </td>
                <td className="tabular py-1.5 text-right align-top whitespace-nowrap">
                  {isLimitOnlyItem(slip.cob, g.item) ? "—" : amount(l?.premium ?? 0)}
                </td>
              </tr>
            ))
          })}
          <tr className="avoid-break bg-muted/60 font-bold">
            <td colSpan={4} className="px-2 py-2">
              Total Premium
            </td>
            <td className="tabular px-2 py-2 text-right whitespace-nowrap">
              {amount(totalPremium(slip))}
            </td>
          </tr>
        </tbody>
      </table>
    </>
  )
}

export function SignatureGrid({
  place,
  confirmationTitle,
  confirmationParty,
  company = "PT. LCH Insurance Brokers",
  preparedBy = "Disiapkan oleh / Prepared by,",
}: {
  place: React.ReactNode
  confirmationTitle?: string
  confirmationParty?: string
  /** Nama broker penanda tangan, mengikuti kop dokumen. */
  company?: string
  /** Label di atas tanda tangan; dokumen berbahasa Inggris cukup "Prepared by,". */
  preparedBy?: string
}) {
  return (
    <div className="avoid-break mt-10 grid grid-cols-1 gap-8 text-[13px] sm:grid-cols-2">
      <div>
        <p className="mb-1">{place}</p>
        <p className="text-muted-foreground">{preparedBy}</p>
        {/* Tanda tangan yang dipilih di halaman cetak; kosong untuk ditandatangani basah. */}
        <SignatureSlot />
        <p className="border-t pt-1 font-bold">{company}</p>
        <p className="text-xs text-muted-foreground">Authorized Signatory</p>
      </div>
      {confirmationTitle ? (
        <div className="rounded border border-dashed p-4">
          <p className="mb-3 text-[11px] font-bold tracking-wide">
            {confirmationTitle}
          </p>
          <p className="mb-3 border-b pb-8 text-xs text-muted-foreground">
            Nama:
          </p>
          <p className="mb-3 border-b pb-8 text-xs text-muted-foreground">
            Tanda Tangan / Signature:
          </p>
          <p className="text-xs text-muted-foreground">
            Tanggal / Date: ___________________
          </p>
          {confirmationParty ? (
            <p className="mt-3 text-[11px] text-muted-foreground">
              {confirmationParty}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Tanda tangan Draft Cover Note, satu blok per asuransi seperti CN 728/743 (Agus, 9 November 2026).
 * Co-insurance: share dan peran di bawah nama. CI cukup satu kolom penerimaan (dikirim per asuransi).
 */
export function CoverNoteSignature({
  slip,
  place,
}: {
  slip: PlacingSlip
  place: React.ReactNode
}) {
  const panel = (slip.securityPanel ?? []).filter((p) => p.insurer)
  const shared = panel.length > 1
  return (
    <div className="mt-8 text-[13px]">
      {/* Judul dan tanggal tidak terpisah halaman dari baris pertama blok. */}
      <div className="break-after-avoid">
        <SectionHeading>SIGNED</SectionHeading>
        <p>{place}</p>
      </div>
      <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2">
        {panel.length ? (
          panel.map((p) => (
            <CoverNoteSignatory key={p.id} party={p} shared={shared} />
          ))
        ) : (
          <CoverNoteSignatory />
        )}
      </div>
    </div>
  )
}

/** Nama asuransi di blok tanda tangan: huruf besar seperti contoh CN, kecuali "Tbk". */
function signatoryName(insurer: string) {
  return insurer.toUpperCase().replace(/\bTBK\b/g, "Tbk")
}

function CoverNoteSignatory({
  party,
  shared,
}: {
  party?: SecurityPanelRow
  /** Co-insurance: share dan peran dicetak di bawah nama. */
  shared?: boolean
}) {
  return (
    <div className="avoid-break">
      {party ? (
        <p className="font-bold">{signatoryName(party.insurer)}</p>
      ) : (
        <p className="font-bold text-muted-foreground">Nama Perusahaan Asuransi</p>
      )}
      {party && shared ? (
        <p className="text-xs italic">
          ({num(party.share, 0, 2)}% share {party.role.replace(/^As /, "as ")})
        </p>
      ) : null}
      <div className="h-16" />
      <p>( …………………………………… )</p>
    </div>
  )
}

/**
 * Security dari panel asuransi tanpa judul kolom (LCH, 3 November 2026), di QS, CN, dan CI.
 * Share selalu dicetak; peran hanya bila asuransinya lebih dari satu (Harry, 6 November 2026).
 */
export function SecurityPanelBlock({ slip }: { slip: PlacingSlip }) {
  return <SecurityTable rows={slip.securityPanel ?? []} />
}

/**
 * Panel asuransi dan share-nya; dipakai slip dan cetak endorsement polis. Co-insurance ditutup
 * baris Total Share (Agus, 22 November 2026), dijumlah dari share yang tercatat.
 */
export function SecurityTable({ rows: panel }: { rows: SecurityPanelRow[] }) {
  const rows = panel.filter((p) => p.insurer)
  if (!rows.length) return null
  const shared = rows.length > 1
  return (
    <>
      <SectionHeading>SECURITY</SectionHeading>
      <table className="w-full text-[12.5px]">
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="border-b">
              <td className="py-2">{p.insurer}</td>
              <td className="tabular w-24 py-2 pr-6 text-right">
                {num(p.share, 2)}%
              </td>
              {shared ? <td className="w-28 py-2">{p.role}</td> : null}
            </tr>
          ))}
          {shared ? (
            <tr className="font-semibold">
              <td className="py-2">Total Share</td>
              <td className="tabular w-24 py-2 pr-6 text-right">
                {num(sumPercent(rows.map((p) => p.share)), 2)}%
              </td>
              <td className="w-28 py-2" />
            </tr>
          ) : null}
        </tbody>
      </table>
    </>
  )
}

/**
 * Brokerage prints apart from the premium calculation at the slip rate; net premium is not printed.
 * Only Placing Slip and Closing Instruction carry it, not Quotation Slip (LCH, 29 October 2026).
 */
export function BrokerageBlock({ slip }: { slip: PlacingSlip }) {
  return (
    <>
      <SectionHeading>BROKERAGE</SectionHeading>
      <table className="w-full text-[12.5px]">
        <tbody>
          <tr className="border-b">
            <td className="py-2">
              Brokerage {num(slip.brokeragePct, 2)}% (
              {slip.includeVat ? "INCL. VAT" : "EXCL. VAT"})
            </td>
            <td className="tabular py-2 text-right whitespace-nowrap">
              {/* Open cover: nominal brokerage baru ada per deklarasi. */}
              {usesOpenCover(slip) ? "" : moneyCents(brokerageAmount(slip), slip.currency)}
            </td>
          </tr>
        </tbody>
      </table>
    </>
  )
}
