import {
  brokerageLimitIssue,
  recalcSlip,
  sumItems,
  totalSumInsured,
  usesOjkTariff,
  withoutOjkBounds,
} from "@/lib/calc"
import { validateClauseUniquenessAcrossSections } from "@/lib/validation"
import {
  correspondenceAddress,
  MOTOR_RATE_LINES,
  PROPERTY_RATE_LINES,
  propertyRateLabels,
  TYPE_OF_COVER,
  type ClassOfBusiness,
  type Client,
  type LineItem,
  type PlacingSlip,
  type RateLine,
  type SlipLocation,
  type Sppa,
} from "@/lib/data"
import { getOccupationBounds, propertyRateLinesWithBounds } from "@/lib/property-rate-bounds"
import type { CoverOption } from "@/lib/form-options"
import {
  buildVehicleDescription,
  findMotorExtensionBounds,
  findMotorPaBounds,
} from "@/lib/data/ojk-motor"
import { addDays, todayIso } from "@/lib/date"
import { dateEn, normalizeCob } from "@/lib/format"
import { withDetailLabels } from "@/lib/slip-details"
import { participantIssues, requiresSumInsured } from "@/lib/slip-participants"
import { healthPremiumIssues, usesHealthPremium } from "@/lib/health-premium"
import {
  isFloatingSumInsured,
  isMultiLocation,
  locationGroups,
  locationOwner,
  needsConstructionClass,
  slipLocations,
  type LocationGroup,
} from "@/lib/slip-locations"
import {
  GENERIC_RATE_LABEL,
  allowsFlatPremium,
  itemGroups,
  type ItemGroup,
  itemOwner,
  itemSection,
  coverNameIssues,
  isLimitOnlyItem,
  missingRateIssue,
  supportsObjectUpload,
  usesItemRates,
} from "@/lib/slip-items"
import type { LocationImportRow } from "@/lib/location-import"
import type { VehicleImportRow } from "@/lib/vehicle-import"
import type { ObjectImportRow } from "@/lib/object-import"
import { openCoverIssues, usesOpenCover } from "@/lib/open-cover"
import {
  HULL_COB,
  HULL_LINE_LABELS,
  emptyVessel,
  isScheduleArtifact,
  hullScheduleIssues,
  newHullSchedule,
  usesHullSchedule,
  type HullSchedule,
} from "@/lib/marine-hull"
import {
  hasMixedCasco,
  isMultiVehicle,
  motorRateLinesWithBounds,
  withTotalLossLabel,
  withTotalLossLines,
} from "@/lib/slip-vehicles"

export { GENERIC_RATE_LABEL }

let seq = 0
export const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${seq++}`

export function makeRateLines(cob: ClassOfBusiness): RateLine[] {
  if (cob === "Property") {
    return PROPERTY_RATE_LINES.map((label, i) => ({
      id: `r${i + 1}`,
      label,
      rate: null,
      premium: 0,
    }))
  }
  if (cob === "Motor Vehicle") {
    return MOTOR_RATE_LINES.map((label, i) => ({
      id: `r${i + 1}`,
      label,
      rate: null,
      premium: 0,
    }))
  }
  return [{ id: "r1", label: GENERIC_RATE_LABEL, rate: null, premium: 0 }]
}

/** Okupasi slip dipecah jadi kode OJK dan namanya ("29371 - Private …"). */
export function occupationParts(occupation: string | undefined) {
  const text = occupation ?? ""
  const i = text.indexOf(" - ")
  return i < 0
    ? { code: text.trim(), name: "" }
    : { code: text.slice(0, i).trim(), name: text.slice(i + 3).trim() }
}

/**
 * Okupasi yang tampil di dokumen slip: kode OJK ditambah nama yang diedit khusus
 * slip ini, atau nama OJK bila tidak diedit. Kodenya selalu ikut.
 */
export function slipOccupationText(
  slip: Pick<PlacingSlip, "occupation" | "occupationLabel">
) {
  const label = slip.occupationLabel?.trim()
  // COB selain Property boleh mengetik okupasi tanpa kode OJK, misalnya
  // "Office" (contoh slip LCH); teksnya dicetak apa adanya.
  if (!slip.occupation) return label ?? ""
  return label ? `${occupationParts(slip.occupation).code} - ${label}` : slip.occupation
}

/**
 * Nama cover sebuah baris rate, untuk deductible per cover.
 * Baris tunggal "Rate (%)" dan cover tambahan tanpa nama memakai type of cover slipnya.
 */
export function coverLabel(
  slip: Pick<PlacingSlip, "typeOfCover" | "cob">,
  line: Pick<RateLine, "label">
) {
  return line.label === GENERIC_RATE_LABEL || !line.label.trim()
    ? slip.typeOfCover || slip.cob
    : line.label
}

export type DeductibleGroup = "rateLines" | "tplLines" | "paLines"

/** One row of "Deductible per cover", with the line that stores its deductibles. */
export interface DeductibleRow {
  group: DeductibleGroup
  lineId: string
  cover: string
  deductibles: string[]
  /** Motor PA or TPL row added from the "Tambah cover" menu; it can be removed. */
  extra: boolean
}

/**
 * Motor covers outside the rate list that can carry deductibles (permintaan 4
 * November 2026). Their deductibles live on the first line of their table.
 */
const MOTOR_EXTRA_COVERS: {
  group: Exclude<DeductibleGroup, "rateLines">
  cover: string
}[] = [
  { group: "paLines", cover: "Personal Accident" },
  { group: "tplLines", cover: "Third Party Liability" },
]

/** Extra motor rows follow this cover; without it they go last. */
const MOTOR_EXTRA_AFTER = "Terrorism & Sabotage"

type UnitLines = Pick<PlacingSlip, "rateLines" | "tplLines" | "paLines">

/** Lokasi, kendaraan, atau objek yang punya deductible sendiri (Agus, 13 November 2026). */
export interface DeductibleUnit {
  /** Id lokasi atau baris Interest; "slip" untuk slip tanpa unit. */
  id: string
  /** Nomor lokasi, kendaraan, atau objek di form dan dokumen, mulai 1. */
  no: number
  location?: SlipLocation
  item?: LineItem
  /** Baris rate, TPL, dan PA milik unit ini; deductible disimpan di sana. */
  lines: UnitLines
}

/**
 * Unit deductible: lokasi, kendaraan, atau objek; objek "limit saja" tidak punya deductible.
 * Slip ber-section (CAR, EAR) dan slip tanpa objek dihitung satu unit.
 */
export function deductibleUnits(slip: PlacingSlip): DeductibleUnit[] {
  if (slip.cob === "Property") {
    // Slip floating: satu daftar deductible untuk semua lokasi, di baris rate lokasi pertama.
    const groups = locationGroups(slip)
    return (isFloatingSumInsured(slip) ? groups.slice(0, 1) : groups).map((g) => ({
      id: g.location.id,
      no: g.no,
      location: g.location,
      lines: { rateLines: g.rateLines, tplLines: [], paLines: [] },
    }))
  }
  if (
    usesItemRates(slip.cob) &&
    slip.interestItems.length &&
    slipSectionTitles(slip) === null
  ) {
    const groups = itemGroups(slip)
    const priced = groups.filter((g) => !isLimitOnlyItem(slip.cob, g.item))
    return (priced.length ? priced : groups.slice(0, 1)).map((g) => ({
      id: g.item.id,
      no: g.no,
      item: g.item,
      lines: g,
    }))
  }
  return [{ id: "slip", no: 1, lines: slip }]
}

/**
 * Baris penyimpan deductible satu unit, dengan kunci cover untuk mencocokkan baris antarunit:
 * label baris rate (plus urutan bila kembar), lalu TPL dan PA di baris pertama tabelnya.
 */
function deductibleLines(lines: UnitLines): Map<string, RateLine> {
  const out = new Map<string, RateLine>()
  const seen = new Map<string, number>()
  for (const line of lines.rateLines) {
    const n = seen.get(line.label) ?? 0
    seen.set(line.label, n + 1)
    out.set(`rate:${line.label}#${n}`, line)
  }
  if (lines.tplLines[0]) out.set("tpl", lines.tplLines[0])
  if (lines.paLines[0]) out.set("pa", lines.paLines[0])
  return out
}

const filledDeductibles = (deductibles?: string[]) =>
  (deductibles ?? []).map((t) => t.trim()).filter(Boolean)

/**
 * Semua lokasi, kendaraan, atau objek memakai deductible yang sama untuk
 * setiap cover. Form lalu cukup menampilkan satu daftar.
 */
export function unitsShareDeductibles(slip: PlacingSlip) {
  const [first, ...rest] = deductibleUnits(slip).map((u) => deductibleLines(u.lines))
  return rest.every((lines) =>
    [...new Set([...first.keys(), ...lines.keys()])].every((key) => {
      const a = filledDeductibles(first.get(key)?.deductibles)
      const b = filledDeductibles(lines.get(key)?.deductibles)
      return a.length === b.length && a.every((t, i) => t === b[i])
    })
  )
}

/**
 * Ubah deductible satu cover di semua unit sekaligus, selama deductible semua unit sama.
 * Unit tanpa cover itu dilewati; `row` berasal dari unit pertama.
 */
export function setDeductiblesAllUnits(
  slip: PlacingSlip,
  row: Pick<DeductibleRow, "group" | "lineId">,
  deductibles: string[]
): Partial<PlacingSlip> {
  const units = deductibleUnits(slip).map((u) => deductibleLines(u.lines))
  const key = [...units[0]].find(([, line]) => line.id === row.lineId)?.[0]
  const ids = new Set(
    key
      ? units.flatMap((lines) => lines.get(key)?.id ?? [])
      : [row.lineId]
  )
  return {
    [row.group]: slip[row.group].map((l) =>
      ids.has(l.id) ? { ...l, deductibles } : l
    ),
  }
}

/**
 * Samakan deductible semua unit dengan unit pertama, cover demi cover. Cover
 * yang tidak ada di unit pertama dikosongkan.
 */
export function shareDeductiblesPatch(slip: PlacingSlip): Partial<PlacingSlip> {
  const [first, ...rest] = deductibleUnits(slip).map((u) => deductibleLines(u.lines))
  const next = new Map<string, string[]>()
  for (const lines of rest) {
    for (const [key, line] of lines) {
      next.set(line.id, [...(first.get(key)?.deductibles ?? [])])
    }
  }
  const apply = (list: RateLine[]) =>
    list.map((l) => (next.has(l.id) ? { ...l, deductibles: next.get(l.id) } : l))
  return {
    rateLines: apply(slip.rateLines),
    tplLines: apply(slip.tplLines),
    paLines: apply(slip.paLines),
  }
}

/** Motor PA and TPL covers a unit has, i.e. whose table has a line. */
export function extraDeductibleCovers(
  slip: PlacingSlip,
  unit: DeductibleUnit = deductibleUnits(slip)[0]
) {
  if (slip.cob !== "Motor Vehicle") return []
  return MOTOR_EXTRA_COVERS.filter((c) => unit.lines[c.group].length > 0)
}

/**
 * Deductible rows of one unit (default the first) in form and print order. Motor PA and TPL
 * follow Terrorism & Sabotage once they hold deductibles or were added from the form (`added`).
 */
export function deductibleRows(
  slip: PlacingSlip,
  added: DeductibleGroup[] = [],
  unit: DeductibleUnit = deductibleUnits(slip)[0]
): DeductibleRow[] {
  // Slip ber-section (CAR, EAR): satu daftar per section, disimpan di baris
  // rate objek pertama section itu.
  const titles = slipSectionTitles(slip)
  if (titles && slip.cob !== "Property") {
    const groups = itemGroups(slip)
    return ([1, 2] as const).flatMap((section): DeductibleRow[] => {
      const line = groups.find((g) => itemSection(g.item) === section)?.rateLines[0]
      return line
        ? [
            {
              group: "rateLines",
              lineId: line.id,
              cover: titles[section - 1],
              deductibles: line.deductibles ?? [],
              extra: false,
            },
          ]
        : []
    })
  }
  const source = unit.lines
  const lines = source.rateLines
  const rows: DeductibleRow[] = lines.map((l) => ({
    group: "rateLines",
    lineId: l.id,
    cover: coverLabel(slip, l),
    deductibles: l.deductibles ?? [],
    extra: false,
  }))
  const extras = extraDeductibleCovers(slip, unit).flatMap((c): DeductibleRow[] => {
    const line = source[c.group][0]
    const deductibles = line.deductibles ?? []
    return deductibles.length || added.includes(c.group)
      ? [
          {
            group: c.group,
            lineId: line.id,
            cover: c.cover,
            deductibles,
            extra: true,
          },
        ]
      : []
  })
  const after = lines.findIndex((l) => l.label === MOTOR_EXTRA_AFTER)
  rows.splice(after < 0 ? rows.length : after + 1, 0, ...extras)
  return rows
}

/**
 * PA and TPL deductibles live on the first line of their table. Removing that
 * line hands them to the line that becomes first, so they are not lost.
 */
export function keepGroupDeductibles(prev: RateLine[], next: RateLine[]) {
  const kept = prev[0]?.deductibles
  if (!kept?.length || !next.length || next[0].id === prev[0].id) return next
  return next.map((l, i) => (i === 0 ? { ...l, deductibles: kept } : l))
}

export function makeMotorSubLines(): {
  tplLines: RateLine[]
  paLines: RateLine[]
} {
  return {
    tplLines: [
      {
        id: "t1",
        label: "Third Party Liability",
        rate: null,
        premium: 0,
        basis: "0",
      },
      {
        id: "t2",
        label: "Third Party Liability",
        rate: null,
        premium: 0,
        basis: "0",
      },
    ],
    paLines: [
      { id: "p1", label: "Driver", rate: null, premium: 0, basis: "0" },
      { id: "p2", label: "Passenger", rate: null, premium: 0, basis: "0" },
    ],
  }
}

/** Keterangan periode di semua CI LCH, isi awal slip baru. */
export const DEFAULT_PERIOD_NOTE =
  "Both days at 12 o'clock noon local time at the location of the insured object."

/**
 * Baris Exclusions dokumen; nomor yang diketik ("a)", "1.", "-") dipisah supaya lipatan rata teks.
 * Baris tanpa nomor dicetak apa adanya, baris kosong dilewati.
 */
export function exclusionItems(text: string | undefined) {
  return (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = /^(\(?(?:[a-z]|[ivx]{1,4}|\d{1,3})[).]|[-•])\s+(.+)$/i.exec(line)
      return m ? { marker: m[1], text: m[2] } : { marker: null, text: line }
    })
}

/** Label periode di dokumen bila slip dan type of cover-nya tidak mengaturnya. */
export const DEFAULT_PERIOD_LABEL = "Period of Insurance"

/**
 * Baris periode dokumen: teks periode, lalu TBA, lalu teks akhir menggantikan tanggal dan keterangan.
 * Periode satu hari dicetak satu tanggal tanpa keterangan "both days" (temuan SIT 8 November 2026).
 */
export function slipPeriodRow(
  slip: Pick<
    PlacingSlip,
    | "periodTba"
    | "inceptionDate"
    | "expiryDate"
    | "periodNote"
    | "periodLabel"
    | "periodText"
    | "periodEndText"
  >
): [string, string] {
  const label = slip.periodLabel?.trim() || DEFAULT_PERIOD_LABEL
  const text = slip.periodText?.trim()
  if (text) return [label, text]
  if (slip.periodTba) return [label, "To Be Advised"]
  const endText = slip.periodEndText?.trim()
  if (endText && slip.inceptionDate) {
    return [label, `${dateEn(slip.inceptionDate)} ${endText}`]
  }
  const singleDay = isSingleDayPeriod(slip)
  const dates = singleDay
    ? dateEn(slip.inceptionDate)
    : `${dateEn(slip.inceptionDate)} to ${dateEn(slip.expiryDate)}`
  const note = slip.periodNote?.trim()
  const printedNote = singleDay && periodNoteNeedsTwoDates(note) ? "" : note
  return [label, [dates, printedNote].filter(Boolean).join("\n")]
}

/** Periode satu hari: tanggal mulai sama dengan tanggal akhir. */
export function isSingleDayPeriod(
  slip: Pick<PlacingSlip, "inceptionDate" | "expiryDate">
) {
  return Boolean(slip.inceptionDate) && slip.inceptionDate === slip.expiryDate
}

/** Keterangan periode yang menyebut "both days" mengacu ke dua tanggal. */
export function periodNoteNeedsTwoDates(note: string | null | undefined) {
  return /\bboth days\b/i.test(note ?? "")
}

/**
 * Isian bawaan setelah type of cover diganti, misalnya label periode: pakai bawaan baru,
 * kecuali nilai yang diketik sendiri (beda dari bawaan lama) tetap dipakai.
 */
export function nextCoverDefault(
  current: string | undefined,
  oldDefault: string | null | undefined,
  newDefault: string | null | undefined
) {
  const typed = current?.trim()
  if (typed && typed !== (oldDefault?.trim() ?? "")) return current
  return newDefault?.trim() || undefined
}

export function emptySlip(): PlacingSlip {
  return {
    id: "new",
    slipNo: null,
    seq: 0,
    cob: "Property",
    typeOfCover: "",
    coverCode: null,
    clientId: null,
    insuredName: "",
    correspondenceAddress: "",
    currency: "IDR",
    status: "Draft",
    periodTba: false,
    inceptionDate: null,
    expiryDate: null,
    periodNote: DEFAULT_PERIOD_NOTE,
    detailRows: [],
    occupation: "",
    riskLocation: "",
    wordingForms: [""],
    coverage: "",
    constructionClass: "",
    indemnityPeriod: "",
    interestSection1: "",
    interestSection2: "",
    interestItems: [{ id: uid("i"), description: "", amount: 0 }],
    sumInsuredSection1: [{ id: uid("m"), description: "", amount: 0 }],
    sumInsuredSection2: [{ id: uid("b"), description: "", amount: 0 }],
    specialConditions: "",
    deductibleIntro: "",
    clauseIds: [],
    rateLines: makeRateLines("Property"),
    tplLines: [],
    paLines: [],
    discountPct: 0,
    adminCost: 0,
    stampDuty: 0,
    brokeragePct: 0,
    includeVat: false,
    createdAt: todayIso(),
    updatedAt: todayIso(),
  }
}

/** Hitung ulang seluruh premium dari rate + sum insured. */
export const recalc = recalcSlip

/** Ganti COB → reset struktur rate & type of cover. */
export function switchCob(
  slip: PlacingSlip,
  cob: ClassOfBusiness
): PlacingSlip {
  const normCob = normalizeCob(cob)
  const motor = normCob === "Motor Vehicle"
  const sub = motor ? makeMotorSubLines() : { tplLines: [], paLines: [] }
  return recalc({
    ...slip,
    cob: normCob,
    typeOfCover: "",
    typeOfCover2: "",
    typeOfCoverLabel: undefined,
    typeOfCover2Label: undefined,
    usesSections: false,
    periodLabel: undefined,
    periodEndText: undefined,
    // Label bawaan type of cover lama dibuang; baris yang sudah diisi tetap.
    detailRows: withDetailLabels(slip.detailRows, []),
    coverCode: null,
    // Slip Property mulai lagi dengan satu lokasi dari isian slip.
    locations: undefined,
    floatingSumInsured: false,
    floatingSumInsuredText: undefined,
    multiYearDepreciationPct: undefined,
    rateLines: makeRateLines(normCob),
    ...sub,
    // Slip Marine Hull baru langsung memakai jadwal kapal (Harry, 26 November 2026).
    hullSchedule: normCob === HULL_COB ? newHullSchedule() : null,
    ...(normCob === HULL_COB ? { interestItems: [], openCover: false } : {}),
  })
}

// Lokasi slip Property. Fungsi di bawah mengembalikan patch untuk `set` form.

/**
 * Baris rate Property mengikuti type of cover, misalnya PSATSI satu baris, lainnya PAR + EQVET.
 * Baris yang labelnya tetap membawa rate, loss limit, dan deductible; baris lain dibuat kosong.
 */
export function propertyRateLinesPatch(
  slip: PlacingSlip,
  coverCode: string | null | undefined
): Partial<PlacingSlip> {
  if (slip.cob !== "Property") return {}
  const labels = propertyRateLabels(coverCode)
  // Slip floating hanya punya baris rate di lokasi pertama.
  const groups = isFloatingSumInsured(slip)
    ? locationGroups(slip).slice(0, 1)
    : locationGroups(slip)
  const current = groups[0].rateLines.map((l) => l.label)
  if (current.length === labels.length && current.every((l, i) => l === labels[i])) {
    return {}
  }
  const multi = groups.length > 1
  return {
    rateLines: groups.flatMap((g) =>
      labels.map((label) => {
        const kept = g.rateLines.find((l) => l.label === label)
        return kept ?? {
          id: uid("r"),
          label,
          rate: null,
          premium: 0,
          ...(multi ? { locationId: g.location.id } : {}),
        }
      })
    ),
  }
}

/** Lokasi baru di akhir daftar; cover dan deductible awalnya sama seperti lokasi pertama. */
export function addLocationPatch(slip: PlacingSlip): Partial<PlacingSlip> {
  const locationId = uid("loc")
  // Slip floating: lokasi baru cukup alamat, okupasi, dan kelas; sum insured dan rate tetap satu.
  if (isFloatingSumInsured(slip)) {
    return { locations: [...slipLocations(slip), { id: locationId, riskLocation: "" }] }
  }
  const firstLines = locationGroups(slip)[0].rateLines
  const template: Pick<RateLine, "label" | "deductibles">[] = firstLines.length
    ? firstLines
    : PROPERTY_RATE_LINES.map((label) => ({ label }))
  const newLines: RateLine[] = template.map((l) => ({
    id: uid("r"),
    label: l.label,
    rate: null,
    premium: 0,
    locationId,
    ...(l.deductibles?.length ? { deductibles: [...l.deductibles] } : {}),
  }))
  return {
    locations: [...slipLocations(slip), { id: locationId, riskLocation: "" }],
    sumInsuredSection1: [
      ...slip.sumInsuredSection1,
      { id: uid("m"), description: "", amount: 0, locationId },
    ],
    sumInsuredSection2: [
      ...slip.sumInsuredSection2,
      { id: uid("b"), description: "", amount: 0, locationId },
    ],
    rateLines: [...slip.rateLines, ...newLines],
  }
}

/**
 * Hapus lokasi beserta sum insured, baris rate, deductible, dan alasan
 * rate-nya. Lokasi lain memakai deductible-nya sendiri.
 */
export function removeLocationPatch(
  slip: PlacingSlip,
  locationId: string
): Partial<PlacingSlip> {
  const groups = locationGroups(slip)
  const removed = groups.find((g) => g.location.id === locationId)
  if (!removed || groups.length < 2) return {}
  if (isFloatingSumInsured(slip)) {
    // Sum insured dan rate bersama pindah ke lokasi yang menjadi pertama.
    const locations = slipLocations(slip).filter((l) => l.id !== locationId)
    const to = <T extends { locationId?: string | null }>(rows: T[]) =>
      rows.map((r) => ({ ...r, locationId: locations[0].id }))
    return {
      locations,
      sumInsuredSection1: to(slip.sumInsuredSection1),
      sumInsuredSection2: to(slip.sumInsuredSection2),
      rateLines: to(slip.rateLines),
    }
  }
  const owner = locationOwner(slip)
  const keep = (row: { locationId?: string | null }) =>
    owner(row.locationId) !== locationId

  const removedLines = new Set(removed.rateLines.map((l) => l.id))
  return {
    locations: slipLocations(slip).filter((l) => l.id !== locationId),
    sumInsuredSection1: slip.sumInsuredSection1.filter(keep),
    sumInsuredSection2: slip.sumInsuredSection2.filter(keep),
    rateLines: slip.rateLines.filter(keep),
    rateExceptions: Object.fromEntries(
      Object.entries(slip.rateExceptions ?? {}).filter(
        ([lineId]) => !removedLines.has(lineId)
      )
    ),
  }
}

export function updateLocationPatch(
  slip: PlacingSlip,
  locationId: string,
  patch: Partial<Omit<SlipLocation, "id">>
): Partial<PlacingSlip> {
  return {
    locations: slipLocations(slip).map((l) =>
      l.id === locationId ? { ...l, ...patch } : l
    ),
  }
}

/**
 * Rate atau deductible lokasi 2 dst. yang hilang bila floating sum insured dinyalakan, supaya
 * form meminta konfirmasi dulu.
 */
export function floatingDropsLocationData(slip: PlacingSlip) {
  if (isFloatingSumInsured(slip)) return false
  return locationGroups(slip)
    .slice(1)
    .some((g) =>
      g.rateLines.some(
        (l) =>
          l.rate != null ||
          l.lossLimitPct != null ||
          (l.deductibles ?? []).some((t) => t.trim()) ||
          Boolean(slip.rateExceptions?.[l.id])
      )
    )
}

/**
 * Nyalakan atau matikan floating sum insured (MoM review Phase 1, poin 5).
 * - Nyala: sum insured semua lokasi digabung di lokasi pertama (baris kosong lokasi lain
 *   dibuang). Rate, deductible, dan alasan rate lokasi pertama berlaku untuk semua lokasi; milik
 *   lokasi lain dihapus.
 * - Mati: semua sum insured tetap di lokasi pertama. Lokasi lain mendapat baris sum insured
 *   kosong serta salinan rate, loss limit, dan deductible lokasi pertama.
 */
export function floatingSumInsuredPatch(
  slip: PlacingSlip,
  on: boolean
): Partial<PlacingSlip> {
  if (slip.cob !== "Property" || on === isFloatingSumInsured(slip)) return {}
  const groups = locationGroups(slip)
  const [first, ...rest] = groups
  const at = <T extends { locationId?: string | null }>(
    rows: T[],
    locationId = first.location.id
  ) => rows.map((r) => ({ ...r, locationId }))

  if (on) {
    const filled = (it: LineItem) =>
      it.description.trim() !== "" || (it.amount || 0) !== 0
    const merge = (section: "section1" | "section2") =>
      at([...first[section], ...rest.flatMap((g) => g[section].filter(filled))])
    const removed = new Set(rest.flatMap((g) => g.rateLines.map((l) => l.id)))
    return {
      floatingSumInsured: true,
      sumInsuredSection1: merge("section1"),
      sumInsuredSection2: merge("section2"),
      rateLines: at(first.rateLines),
      rateExceptions: Object.fromEntries(
        Object.entries(slip.rateExceptions ?? {}).filter(
          ([lineId]) => !removed.has(lineId)
        )
      ),
    }
  }

  const emptyRow = (prefix: string, locationId: string): LineItem => ({
    id: uid(prefix),
    description: "",
    amount: 0,
    locationId,
  })
  return {
    floatingSumInsured: false,
    sumInsuredSection1: [
      ...at(first.section1),
      ...rest.map((g) => emptyRow("m", g.location.id)),
    ],
    sumInsuredSection2: [
      ...at(first.section2),
      ...rest.map((g) => emptyRow("b", g.location.id)),
    ],
    rateLines: [
      ...at(first.rateLines),
      ...rest.flatMap((g) =>
        first.rateLines.map(
          (l): RateLine => ({
            id: uid("r"),
            label: l.label,
            rate: l.rate,
            premium: 0,
            locationId: g.location.id,
            ...(l.lossLimitPct != null ? { lossLimitPct: l.lossLimitPct } : {}),
            ...(l.deductibles?.length ? { deductibles: [...l.deductibles] } : {}),
          })
        )
      ),
    ],
  }
}

/** Lokasi yang belum diisi apa pun, misalnya satu-satunya lokasi slip baru. */
export function isBlankLocationGroup(
  g: Pick<LocationGroup, "location" | "section1" | "section2" | "rateLines">
) {
  return (
    !g.location.riskLocation.trim() &&
    !g.location.occupation &&
    !g.location.insuredName?.trim() &&
    g.section1.every((i) => !i.description.trim() && !i.amount) &&
    g.section2.every((i) => !i.description.trim() && !i.amount) &&
    g.rateLines.every((l) => l.rate == null)
  )
}

/** Upload Excel mengganti semua lokasi: diminta, atau satu-satunya lokasi masih kosong. */
export function importReplacesLocations(slip: PlacingSlip, replace: boolean) {
  const groups = locationGroups(slip)
  return replace || (groups.length === 1 && isBlankLocationGroup(groups[0]))
}

/**
 * Lokasi dari upload Excel (MoM review Phase 1, poin 6), ditambahkan di akhir daftar atau
 * mengganti semua lokasi. Baris rate tiap lokasi mengikuti baris rate lokasi pertama (type of
 * cover slip); deductible dari file, atau disalin dari lokasi pertama bila file tanpa deductible.
 * Slip floating hanya menerima data lokasi; sum insured dan rate bersama tetap.
 */
export function importLocationsPatch(
  slip: PlacingSlip,
  rows: readonly LocationImportRow[],
  options: {
    replace: boolean
    /** Period of Indemnity dari file; kosong berarti periode slip tidak diubah. */
    indemnityMonths?: number | null
    /** File berisi deductible. */
    fileDeductibles: boolean
  }
): Partial<PlacingSlip> {
  if (slip.cob !== "Property" || !rows.length) return {}
  const groups = locationGroups(slip)
  const replace = importReplacesLocations(slip, options.replace)
  const imported = rows.map((row) => ({ row, id: uid("loc") }))
  const added: SlipLocation[] = imported.map(({ row, id }) => ({
    id,
    riskLocation: row.riskLocation,
    ...(row.insuredName ? { insuredName: row.insuredName } : {}),
    occupation: row.occupation,
    ...(row.occupationLabel ? { occupationLabel: row.occupationLabel } : {}),
    ...(row.constructionClass ? { constructionClass: row.constructionClass } : {}),
  }))
  const locations = replace ? added : [...slipLocations(slip), ...added]
  const indemnity = options.indemnityMonths
    ? { indemnityPeriod: `${options.indemnityMonths} months` }
    : {}

  if (isFloatingSumInsured(slip)) {
    // Sum insured dan rate bersama tetap menempel di lokasi pertama.
    const to = <T extends { locationId?: string | null }>(list: T[]) =>
      list.map((r) => ({ ...r, locationId: locations[0].id }))
    return {
      locations,
      sumInsuredSection1: to(slip.sumInsuredSection1),
      sumInsuredSection2: to(slip.sumInsuredSection2),
      rateLines: to(slip.rateLines),
      ...indemnity,
    }
  }

  const template: Pick<RateLine, "label" | "deductibles">[] = groups[0].rateLines.length
    ? groups[0].rateLines
    : PROPERTY_RATE_LINES.map((label) => ({ label }))
  const items = (prefix: string, section: "section1" | "section2") =>
    imported.flatMap(({ row, id }) =>
      row[section].map(
        (it): LineItem => ({
          id: uid(prefix),
          description: it.description,
          amount: it.amount,
          locationId: id,
        })
      )
    )
  const lines = imported.flatMap(({ row, id }) =>
    template.map((t): RateLine => {
      const deductibles = options.fileDeductibles ? row.deductibles[t.label] : t.deductibles
      return {
        id: uid("r"),
        label: t.label,
        rate: row.rates[t.label] ?? null,
        premium: 0,
        locationId: id,
        ...(deductibles?.length ? { deductibles: [...deductibles] } : {}),
      }
    })
  )
  if (replace) {
    return {
      locations,
      sumInsuredSection1: items("m", "section1"),
      sumInsuredSection2: items("b", "section2"),
      rateLines: lines,
      rateExceptions: {},
      ...indemnity,
    }
  }
  return {
    locations,
    sumInsuredSection1: [...slip.sumInsuredSection1, ...items("m", "section1")],
    sumInsuredSection2: [...slip.sumInsuredSection2, ...items("b", "section2")],
    rateLines: [...slip.rateLines, ...lines],
    ...indemnity,
  }
}

/** Kendaraan yang belum diisi apa pun, misalnya kendaraan awal slip baru. */
export function isBlankVehicleGroup(g: ItemGroup) {
  const i = g.item
  const empty = (v: unknown) => v == null || String(v).trim() === ""
  return (
    !i.vehicleBrandId &&
    !i.vehicleTypeId &&
    [i.description, i.vehicleModel, i.year, i.color, i.licensePlate, i.chassisNumber, i.engineNumber].every(empty) &&
    !((i.amount || 0) > 0) &&
    [...g.rateLines, ...g.tplLines, ...g.paLines].every(
      (l) => l.rate == null && !Number(l.basis ?? 0)
    )
  )
}

/** Upload kendaraan mengganti semua kendaraan: diminta, atau slip hanya berisi kendaraan kosong. */
export function importReplacesVehicles(slip: PlacingSlip, replace: boolean) {
  const groups = itemGroups(slip)
  return replace || !groups.length || (groups.length === 1 && isBlankVehicleGroup(groups[0]))
}

/**
 * Label cover kendaraan: mengikuti kendaraan pertama, atau cover standar Motor Vehicle. Total Loss
 * Only selalu ada setelah Comprehensive Casco, juga untuk slip yang dibuat sebelum cover itu ada.
 */
export function vehicleRateLabels(slip: PlacingSlip) {
  const first = itemGroups(slip)[0]
  return withTotalLossLabel(
    first?.rateLines.length ? first.rateLines.map((l) => l.label) : MOTOR_RATE_LINES
  )
}

/**
 * Kendaraan dari upload Excel (MoM review Phase 1, poin 20), ditambahkan di akhir daftar atau
 * mengganti semua kendaraan. Setiap kendaraan mendapat cover kendaraan pertama, dua baris TPL, dan
 * PA Driver serta Passenger seperti kendaraan yang ditambah di form. Deductible dari file, atau
 * disalin dari kendaraan pertama bila file tanpa deductible.
 */
export function importVehiclesPatch(
  slip: PlacingSlip,
  rows: readonly VehicleImportRow[],
  options: { replace: boolean; fileDeductibles: boolean }
): Partial<PlacingSlip> {
  if (slip.cob !== "Motor Vehicle" || !rows.length) return {}
  const first = itemGroups(slip)[0]
  const replace = importReplacesVehicles(slip, options.replace)
  const labels = vehicleRateLabels(slip)
  const tplLabels = [0, 1].map((n) => first?.tplLines[n]?.label || "Third Party Liability")
  const paLabels = ["Driver", "Passenger"].map((label, n) => first?.paLines[n]?.label || label)
  // Deductible kendaraan pertama, dicocokkan per label cover seperti kendaraan yang ditambah di form.
  const firstDeductible = (label: string) =>
    first?.rateLines.find((l) => l.label === label)?.deductibles
  const withDeductibles = (line: RateLine, list: string[] | undefined) =>
    list?.length ? { ...line, deductibles: [...list] } : line

  const interestItems: LineItem[] = []
  const rateLines: RateLine[] = []
  const tplLines: RateLine[] = []
  const paLines: RateLine[] = []
  for (const row of rows) {
    const id = uid("i")
    interestItems.push({
      id,
      description: buildVehicleDescription({
        vehicleModel: row.model,
        year: row.year,
        licensePlate: row.plate,
        chassisNumber: row.chassis,
        engineNumber: row.engine,
        color: row.color,
      }),
      amount: row.sumInsured,
      vehicleBrandId: row.brandId,
      vehicleBrandName: row.brandName,
      vehicleTypeId: row.typeId,
      vehicleTypeName: row.typeName,
      vehicleModel: row.model ?? null,
      year: row.year ?? null,
      color: row.color ?? null,
      licensePlate: row.plate ?? null,
      chassisNumber: row.chassis,
      engineNumber: row.engine ?? null,
    })
    labels.forEach((label, i) => {
      rateLines.push(
        withDeductibles(
          { id: `${id}-r${i + 1}`, label, rate: row.rates[label] ?? null, premium: 0, vehicleId: id },
          options.fileDeductibles ? row.deductibles[label] : firstDeductible(label)
        )
      )
    })
    const limitLine = (
      key: "tpl1" | "tpl2" | "paDriver" | "paPassenger",
      lineId: string,
      label: string
    ): RateLine => ({
      id: lineId,
      label,
      rate: row.limits[key]?.rate ?? null,
      premium: 0,
      basis: String(row.limits[key]?.limit ?? 0),
      vehicleId: id,
    })
    tplLines.push(
      withDeductibles(
        limitLine("tpl1", `${id}-t1`, tplLabels[0]),
        options.fileDeductibles ? row.deductibles.tpl : first?.tplLines[0]?.deductibles
      ),
      limitLine("tpl2", `${id}-t2`, tplLabels[1])
    )
    paLines.push(
      withDeductibles(
        limitLine("paDriver", `${id}-p1`, paLabels[0]),
        options.fileDeductibles ? row.deductibles.pa : first?.paLines[0]?.deductibles
      ),
      limitLine("paPassenger", `${id}-p2`, paLabels[1])
    )
  }

  if (replace) return { interestItems, rateLines, tplLines, paLines, rateExceptions: {} }
  return {
    interestItems: [...slip.interestItems, ...interestItems],
    rateLines: [...slip.rateLines, ...rateLines],
    tplLines: [...slip.tplLines, ...tplLines],
    paLines: [...slip.paLines, ...paLines],
  }
}

/** Objek berpremi pertama Section 1: sumber cover dan deductible objek dari upload Excel. */
function firstPricedObject(slip: PlacingSlip) {
  return itemGroups(slip).find(
    (g) =>
      itemSection(g.item) === 1 &&
      !isLimitOnlyItem(slip.cob, g.item) &&
      g.rateLines.length > 0
  )
}

/** Label cover objek upload: mengikuti objek pertama, atau satu cover standar. */
export function objectRateLabels(slip: PlacingSlip) {
  const labels = firstPricedObject(slip)?.rateLines.map((l) => l.label) ?? []
  return labels.length ? labels : [GENERIC_RATE_LABEL]
}

/** Objek yang belum diisi apa pun, misalnya objek awal slip baru. */
export function isBlankObjectGroup(g: ItemGroup) {
  return (
    !g.item.description.trim() &&
    !((g.item.amount || 0) > 0) &&
    g.rateLines.every((l) => l.rate == null && !(l.flatPremium && l.premium > 0))
  )
}

/** Objek Section 1 slip; slip tanpa section hanya punya Section 1. */
const section1Groups = (slip: PlacingSlip) =>
  itemGroups(slip).filter((g) => itemSection(g.item) === 1)

/** Upload objek mengganti objek Section 1: diminta, atau isinya hanya satu objek kosong. */
export function importReplacesObjects(slip: PlacingSlip, replace: boolean) {
  const groups = section1Groups(slip)
  return replace || !groups.length || (groups.length === 1 && isBlankObjectGroup(groups[0]))
}

/**
 * Objek dari upload Excel (Agus, 20 November 2026), ditambahkan di akhir daftar atau mengganti
 * objek Section 1. Setiap objek mendapat cover objek pertama dengan rate dari file, dan deductible
 * objek pertama seperti objek yang ditambah di form. Slip ber-section menyimpan deductible per
 * section di objek pertama section itu, jadi saat objek diganti deductible-nya pindah ke objek
 * baru pertama. Limit Section 2 tidak ikut diganti.
 */
/**
 * Jadwal kapal untuk slip Marine Hull yang sebelumnya diisi per objek: satu kapal per objek, nilai
 * dan rate pertamanya menjadi H&M. Slip tanpa objek mulai dengan satu kapal kosong.
 */
const HULL_LINE_NAMES = new Set<string>(Object.values(HULL_LINE_LABELS))

export function hullScheduleFromItems(slip: PlacingSlip): HullSchedule {
  // Interest dan rate hasil jadwal kapal sendiri (saklar dimatikan lalu dinyalakan lagi) bukan kapal:
  // tanpa ini teks "VESSELS AS PER SCHEDULE ATTACHED" terbaca sebagai nama kapal.
  const fromSchedule =
    slip.rateLines.length > 0 &&
    slip.rateLines.every((l) => l.flatPremium && HULL_LINE_NAMES.has(l.label))
  const groups = itemGroups(slip).filter((g) => {
    const text = g.item.description.trim()
    return (text || g.item.amount) && !isScheduleArtifact(text)
  })
  if (fromSchedule || !groups.length) return newHullSchedule()
  return {
    format: "patria",
    vessels: groups.map((g) => ({
      ...emptyVessel(uid("vessel")),
      name: g.item.description.split("\n")[0].trim().slice(0, 200),
      hmValue: g.item.amount || null,
      hmRate: g.rateLines.find((l) => l.rate != null)?.rate ?? null,
    })),
  }
}

export function importObjectsPatch(
  slip: PlacingSlip,
  rows: readonly ObjectImportRow[],
  options: { replace: boolean }
): Partial<PlacingSlip> {
  if (!supportsObjectUpload(slip.cob) || !rows.length) return {}
  const labels = objectRateLabels(slip)
  const source = firstPricedObject(slip)
  const sectioned = Boolean(slip.usesSections) && allowsFlatPremium(slip.cob)
  const replace = importReplacesObjects(slip, options.replace)
  const deductiblesOf = (label: string, nth: number) =>
    source?.rateLines.filter((l) => l.label === label)[nth]?.deductibles

  const interestItems: LineItem[] = []
  const rateLines: RateLine[] = []
  rows.forEach((row, index) => {
    const id = uid("i")
    interestItems.push({ id, description: row.description, amount: row.sumInsured })
    const seen = new Map<string, number>()
    // Slip tanpa section: setiap objek menyalin deductible. Slip ber-section: hanya objek baru
    // pertama, dan hanya saat objek lama diganti.
    const copy = sectioned ? replace && index === 0 : true
    labels.forEach((label, i) => {
      const nth = seen.get(label) ?? 0
      seen.set(label, nth + 1)
      const line: RateLine = {
        id: `${id}-r${i + 1}`,
        label,
        rate: row.rates[label] ?? null,
        premium: 0,
        vehicleId: id,
      }
      const deductibles = copy ? deductiblesOf(label, nth) : undefined
      rateLines.push(deductibles?.length ? { ...line, deductibles: [...deductibles] } : line)
    })
  })

  if (!replace) {
    return {
      interestItems: [...slip.interestItems, ...interestItems],
      rateLines: [...slip.rateLines, ...rateLines],
    }
  }
  const kept = slip.interestItems.filter((i) => itemSection(i) === 2)
  const keptIds = new Set(kept.map((i) => i.id))
  const owner = itemOwner(slip)
  const keep = (list: RateLine[]) => list.filter((l) => keptIds.has(owner(l.vehicleId) ?? ""))
  return {
    interestItems: [...kept, ...interestItems],
    rateLines: [...keep(slip.rateLines), ...rateLines],
    tplLines: keep(slip.tplLines),
    paLines: keep(slip.paLines),
  }
}

/** Ganti baris satu lokasi; baris tetap berurutan per lokasi. */
export function locationRowsPatch<
  K extends "sumInsuredSection1" | "sumInsuredSection2" | "rateLines",
>(
  slip: PlacingSlip,
  key: K,
  locationId: string,
  rows: PlacingSlip[K]
): Partial<PlacingSlip> {
  const owner = locationOwner(slip)
  const current = slip[key] as (LineItem | RateLine)[]
  const next = slipLocations(slip).flatMap((location) =>
    location.id === locationId
      ? (rows as (LineItem | RateLine)[]).map((r) => ({ ...r, locationId }))
      : current.filter((r) => owner(r.locationId) === location.id)
  )
  return { [key]: next } as Partial<PlacingSlip>
}

/**
 * Ganti baris rate, TPL, atau PA satu kendaraan atau objek; baris tetap
 * berurutan sesuai Interest Insured.
 */
export function itemRowsPatch(
  slip: PlacingSlip,
  key: "rateLines" | "tplLines" | "paLines",
  itemId: string,
  rows: RateLine[]
): Partial<PlacingSlip> {
  const owner = itemOwner(slip)
  const next = slip.interestItems.flatMap((item) =>
    item.id === itemId
      ? rows.map((r) => ({ ...r, vehicleId: itemId }))
      : slip[key].filter((r) => owner(r.vehicleId) === item.id)
  )
  return { [key]: next }
}

/**
 * Token {COVER} di nomor slip; singkatan master data didahulukan. Label lama di luar master
 * (misalnya "PAR + EQVET") memakai kode bawaan supaya nomor slip lama tetap sama.
 */
export function coverCodeFor(
  cob: ClassOfBusiness,
  typeOfCover: string,
  covers?: Pick<CoverOption, "name" | "abbreviation">[]
) {
  const fromMaster = covers?.find((c) => c.name === typeOfCover)?.abbreviation
  if (fromMaster) return fromMaster
  return TYPE_OF_COVER[cob]?.find((t) => t.label === typeOfCover)?.code ?? null
}

/**
 * Token {COVER} slip dua type of cover: singkatan keduanya digabung sesuai urutan isian,
 * misalnya PAR + EQ menjadi PAREQ (CI LCH 011/LCH-PLCMT/CI-PAREQ/VIII/2026).
 */
export function joinCoverCodes(...codes: (string | null | undefined)[]) {
  return codes.filter(Boolean).join("") || null
}

/** Property punya blok Okupasi, Risk Location, Wording Form, dan Detail Coverage. */
export function usesPropertyBlocks(cob: ClassOfBusiness) {
  return cob !== "Motor Vehicle"
}

export function usesSectionSumInsured(cob: ClassOfBusiness) {
  return cob === "Property"
}

/**
 * Ganti objek Interest satu section; urutannya Section 1 lalu 2. Objek Section 2 baru langsung
 * "limit saja", karena Section 2 CAR/EAR biasanya limit TPL tanpa premi (contoh slip LCH).
 */
export function sectionItemsPatch(
  slip: Pick<PlacingSlip, "interestItems">,
  section: 1 | 2,
  items: LineItem[]
): Pick<PlacingSlip, "interestItems"> {
  const known = new Set(slip.interestItems.map((i) => i.id))
  const tagged = items.map((i) =>
    section === 2
      ? { ...i, section: 2 as const, limitOnly: known.has(i.id) ? i.limitOnly : true }
      : { ...i, section: undefined }
  )
  const keep = (s: 1 | 2) =>
    s === section ? tagged : slip.interestItems.filter((i) => itemSection(i) === s)
  return { interestItems: [...keep(1), ...keep(2)] }
}

/**
 * Judul section klausul, deductible, dan Interest: Property (Material Damage, Business Interruption)
 * atau CAR/EAR (Material Damage, TPL; contoh slip LCH 6 November 2026). Null berarti tanpa section.
 */
export function slipSectionTitles(
  slip: Pick<PlacingSlip, "cob" | "usesSections">
): readonly [string, string] | null {
  if (usesSectionSumInsured(slip.cob)) {
    return ["Section 1 — Material Damage", "Section 2 — Business Interruption"]
  }
  if (slip.usesSections && allowsFlatPremium(slip.cob)) {
    return ["Section 1 — Material Damage", "Section 2 — Third Party Liability"]
  }
  return null
}

/**
 * Tanggal akhir = tanggal mulai + lama periode bawaan type of cover (Harry, 6 November 2026).
 * Hanya tanggal akhir yang kosong atau hasil hitung sebelumnya yang ikut berubah.
 */
export function autoExpiryDate({
  inception,
  previousInception,
  expiry,
  days,
}: {
  inception: string | null | undefined
  previousInception: string | null | undefined
  expiry: string | null | undefined
  days: number | null | undefined
}): string | null {
  const current = expiry || null
  if (days == null || days < 0 || !inception) return current
  const automatic =
    !current ||
    (previousInception ? current === addDays(previousInception, days) : false)
  return automatic ? addDays(inception, days) : current
}

/** COB yang punya isian Additional Fee untuk produksi (4 November 2026). */
export function usesAdditionalFee(cob: ClassOfBusiness) {
  return cob === "Property" || cob === "Motor Vehicle"
}

// Batas tarif OJK dan validasi release

/** Batas FLEXAS dari okupasi dan kelas konstruksi lokasi. */
export function occupationBounds(
  occupation: string | undefined,
  constructionClass: string | undefined
) {
  return getOccupationBounds(occupation ?? "", constructionClass)
}

/**
 * Baris rate beserta batas OJK: batas dari panel referensi didahulukan, lalu batas otomatis.
 * Property memakai fungsi yang sama dengan pengecekan release di server: FLEXAS dari okupasi dan
 * kelas konstruksi, EQVET dari zona gempa, dan FWTWD dari batas bawah banjir alamat lokasi, supaya
 * rate yang lolos di form tidak ditolak saat release. Tanpa tarif OJK berarti tanpa batas.
 */
export function rateLinesWithBounds(slip: PlacingSlip): RateLine[] {
  if (!usesOjkTariff(slip)) return withoutOjkBounds(slip.rateLines)
  if (slip.cob === "Property") return propertyRateLinesWithBounds(slip)

  // Motor Vehicle juga memakai fungsi yang sama dengan pengecekan release di server.
  if (slip.cob === "Motor Vehicle") return motorRateLinesWithBounds(slip)

  return slip.rateLines
}

/** Batas OJK untuk baris TPL atau PA; batas yang sudah tersimpan didahulukan. */
function withSectionBounds(
  line: RateLine,
  bounds: { min: number; max: number; source: string } | null
): RateLine {
  if (line.min != null || line.max != null || !bounds) return line
  return {
    ...line,
    min: bounds.min,
    max: bounds.max,
    boundSource: bounds.source,
  }
}

export function isOutOfBounds(line: RateLine) {
  if (line.rate == null) return false
  return (
    (line.min != null && line.rate < line.min) ||
    (line.max != null && line.rate > line.max)
  )
}

/** Hal yang harus dibereskan sebelum slip boleh di-release (PRD A-08 sampai A-12). */
export function releaseIssues(slip: PlacingSlip) {
  const issues: string[] = []
  if (!slip.clientId) issues.push("Pilih nama tertanggung dari data klien.")
  if (!slip.typeOfCover) issues.push("Pilih type of cover.")
  if (!slip.correspondenceAddress.trim())
    issues.push("Isi correspondence address.")
  if (!slip.periodTba) {
    if (!slip.inceptionDate || !slip.expiryDate) {
      issues.push("Isi periode asuransi atau aktifkan Period TBA.")
    } else if (slip.expiryDate < slip.inceptionDate) {
      // Tanggal sama boleh: acara satu hari, misalnya turnamen Hole in One.
      issues.push("Expiry date tidak boleh sebelum inception date.")
    }
  }
  issues.push(...locationIssues(slip), ...vehicleIssues(slip))
  if (usesHullSchedule(slip)) issues.push(...hullScheduleIssues(slip.hullSchedule))
  if (slipSectionTitles(slip)) {
    const clauseIssues = validateClauseUniquenessAcrossSections(slip)
    if (clauseIssues.length) issues.push(...clauseIssues)
  }
  // Open cover tanpa TSI dan premi; cukup rate per kategori.
  if (usesOpenCover(slip)) {
    issues.push(...openCoverIssues(slip))
  } else {
    if (totalSumInsured(slip) <= 0 && requiresSumInsured(slip)) issues.push("Isi sum insured.")
    if (usesHealthPremium(slip)) issues.push(...healthPremiumIssues(slip.healthPremium))
    const rateIssue = missingRateIssue(slip)
    if (rateIssue) issues.push(rateIssue)
  }
  issues.push(...coverNameIssues(slip))
  issues.push(...participantIssues(slip))

  // Primary rate lines receive bounds based on COB. TPL and PA apply only to
  // Motor Vehicle, where bounds are resolved per section rather than raw labels alone.
  const ojk = usesOjkTariff(slip)
  const allLines = rateLinesWithBounds(slip)
    .concat(
      ojk
        ? (slip.tplLines ?? []).map((l) =>
            withSectionBounds(l, findMotorExtensionBounds(l.label))
          )
        : withoutOjkBounds(slip.tplLines ?? [])
    )
    .concat(
      ojk
        ? (slip.paLines ?? []).map((l) =>
            withSectionBounds(l, findMotorPaBounds(l.label))
          )
        : withoutOjkBounds(slip.paLines ?? [])
    )
  for (const line of allLines) {
    if (isOutOfBounds(line) && !slip.rateExceptions?.[line.id]?.note?.trim()) {
      issues.push(
        `Rate ${rateLineName(slip, line)} di luar batas OJK dan belum ada alasannya.`
      )
    }
  }

  const brokerageIssue = brokerageLimitIssue(slip)
  if (brokerageIssue) issues.push(brokerageIssue)

  return issues
}

/**
 * Isian lokasi slip Property yang wajib sebelum release. Slip satu lokasi
 * memakai pesan yang sama seperti sebelum ada daftar lokasi.
 */
export function locationIssues(slip: PlacingSlip): string[] {
  if (slip.cob !== "Property") return []
  const groups = locationGroups(slip)
  if (isFloatingSumInsured(slip) && groups.length > 1) {
    // Sum insured floating dicek sekali lewat "Isi sum insured." di releaseIssues.
    const needsClass = needsConstructionClass(slip.rateLines)
    return groups.flatMap(({ location, no }) => {
      const issues: string[] = []
      if (!location.riskLocation.trim()) issues.push(`Isi alamat lokasi ${no}.`)
      if (!location.occupation)
        issues.push(`Pilih okupasi OJK untuk lokasi ${no}.`)
      if (!location.constructionClass && needsClass)
        issues.push(`Pilih kelas konstruksi untuk lokasi ${no}.`)
      return issues
    })
  }
  if (groups.length === 1) {
    const { location, rateLines } = groups[0]
    const issues: string[] = []
    if (!location.occupation) issues.push("Pilih okupasi OJK.")
    if (!location.constructionClass && needsConstructionClass(rateLines))
      issues.push("Pilih kelas konstruksi.")
    if (!location.riskLocation.trim()) issues.push("Isi risk location.")
    return issues
  }
  return groups.flatMap(({ location, no, section1, section2, rateLines }) => {
    const issues: string[] = []
    if (!location.riskLocation.trim()) issues.push(`Isi alamat lokasi ${no}.`)
    if (!location.occupation)
      issues.push(`Pilih okupasi OJK untuk lokasi ${no}.`)
    if (!location.constructionClass && needsConstructionClass(rateLines))
      issues.push(`Pilih kelas konstruksi untuk lokasi ${no}.`)
    if (sumItems(section1) + sumItems(section2) <= 0)
      issues.push(`Isi sum insured lokasi ${no}.`)
    return issues
  })
}

/**
 * Isian wajib slip Motor Vehicle multi kendaraan sebelum release: TSI dan minimal satu rate.
 * Slip satu kendaraan cukup dicek oleh pemeriksaan sum insured dan rate slip.
 */
export function vehicleIssues(slip: PlacingSlip): string[] {
  if (slip.cob !== "Motor Vehicle") return []
  const multi = isMultiVehicle(slip)
  return itemGroups(slip).flatMap(({ item, no, rateLines }) => {
    const issues: string[] = []
    if (multi && (item.amount || 0) <= 0) issues.push(`Isi TSI kendaraan ${no}.`)
    if (multi && !rateLines.some((l) => (l.rate ?? 0) > 0))
      issues.push(`Isi minimal satu rate untuk kendaraan ${no}.`)
    // Kendaraan dijamin Comprehensive atau TLO, bukan keduanya (Harry, 19 November 2026).
    if (hasMixedCasco(rateLines))
      issues.push(
        `Isi salah satu rate casco${multi ? ` kendaraan ${no}` : ""}: Comprehensive Casco atau Total Loss Only.`
      )
    return issues
  })
}

/**
 * Slip yang dibuka di form. Kendaraan slip yang masih bisa diubah mendapat baris Total Loss Only
 * bila belum punya (slip sebelum 19 November 2026); slip Closed, Cancelled, atau terkunci slip
 * perubahan dibiarkan apa adanya supaya revisinya tidak berisi baris kosong baru.
 */
export function slipForForm(slip: PlacingSlip) {
  const editable =
    slip.status !== "Closed" && slip.status !== "Cancelled" && !slip.changeSlipLock
  return recalc(editable ? withTotalLossLines(slip) : slip)
}

/**
 * Nama baris rate di pesan validasi; slip multi lokasi atau multi kendaraan
 * menyebut lokasi atau kendaraannya.
 */
export function rateLineName(slip: PlacingSlip, line: RateLine) {
  if (isMultiVehicle(slip)) {
    const owner = itemOwner(slip)(line.vehicleId)
    const no = slip.interestItems.findIndex((v) => v.id === owner) + 1
    return no ? `${line.label} kendaraan ${no}` : line.label
  }
  if (!isMultiLocation(slip) || !slip.rateLines.some((l) => l.id === line.id)) {
    return line.label
  }
  const owner = locationOwner(slip)(line.locationId)
  const no = slipLocations(slip).findIndex((l) => l.id === owner) + 1
  return `${line.label} lokasi ${no}`
}

// Penomoran

/**
 * Nomor QS, CN, CI, ES, dan CS = nomor placing slip, kode dokumennya diganti (Harry, 19 Oktober 2026).
 * Contoh: 002/LCH-PLCMT/PS-MV/XI/2026 menjadi 002/LCH-PLCMT/QS-MV/XI/2026.
 */
export function derivedDocNumber(
  slipNo: string | null,
  kind: "QS" | "CN" | "CI" | "ES" | "CS"
) {
  if (!slipNo) return null
  const parts = slipNo.split("/")
  if (parts.length < 5) return null
  const code = parts[2].replace(/^PS-?/, "")
  parts[2] = code ? `${kind}-${code}` : kind
  return parts.join("/")
}

// Factory functions for creating new placing slips from client or SPPA.

export function slipForClient(client: Client): PlacingSlip {
  const base = switchCob(emptySlip(), client.cob)
  return {
    ...base,
    clientId: client.id,
    insuredName: client.name,
    correspondenceAddress: correspondenceAddress(client)?.value ?? "",
  }
}

export function slipFromSppa(
  sppa: Sppa,
  client: Client | null,
  covers?: (Pick<CoverOption, "name" | "abbreviation"> &
    Partial<
      Pick<
        CoverOption,
        | "code"
        | "detailLabels"
        | "usesSections"
        | "ojkTariff"
        | "periodLabel"
        | "periodEndText"
      >
    >)[]
): PlacingSlip {
  const cob = normalizeCob(sppa.cob)
  const base = switchCob(emptySlip(), cob)
  const cover = covers?.find((c) => c.name === sppa.typeOfCover)
  const property = cob === "Property"
  const motor = cob === "Motor Vehicle"

  const motorDescParts = [
    sppa.answers?.year ? `Tahun ${sppa.answers.year}` : null,
    sppa.answers?.plate ? `No. Pol: ${sppa.answers.plate}` : null,
    sppa.answers?.chassis ? `Rangka/Mesin: ${sppa.answers.chassis}` : null,
    sppa.answers?.usage ? `Penggunaan: ${sppa.answers.usage}` : null,
  ].filter(Boolean)
  const motorDesc =
    motorDescParts.length > 0 ? motorDescParts.join(" · ") : sppa.typeOfCover

  const amount: LineItem = {
    id: uid("m"),
    description: motor ? motorDesc : sppa.typeOfCover,
    amount: sppa.sumInsured,
    ...(motor
      ? {
          vehicleBrandId: sppa.vehicleBrandId ?? null,
          vehicleTypeId: sppa.vehicleTypeId ?? null,
          vehicleBrandName: sppa.vehicleBrandName ?? null,
          vehicleTypeName: sppa.vehicleTypeName ?? null,
          year: sppa.answers?.year ?? null,
          licensePlate: sppa.answers?.plate ?? null,
          chassisNumber: sppa.answers?.chassis ?? null,
          vehicleModel: sppa.answers?.usage ?? null,
        }
      : {}),
  }
  return recalc({
    ...base,
    // Okupasi dan lokasi slip Property tersimpan di lokasi pertama.
    locations: property
      ? [
          {
            ...slipLocations(base)[0],
            occupation: sppa.occupation ?? "",
            riskLocation: sppa.riskLocation,
          },
        ]
      : base.locations,
    sppaId: sppa.id,
    clientId: sppa.clientId,
    insuredName: sppa.insuredName,
    correspondenceAddress: client
      ? (correspondenceAddress(client)?.value ?? "")
      : "",
    typeOfCover: sppa.typeOfCover,
    // Baris rate Property sesuai type of cover SPPA, misalnya PSATSI.
    ...propertyRateLinesPatch(base, cover?.code),
    detailRows: withDetailLabels(base.detailRows, cover?.detailLabels ?? []),
    usesSections: cover?.usesSections ?? false,
    ojkTariff: cover?.ojkTariff === false ? false : undefined,
    periodLabel: cover?.periodLabel?.trim() || undefined,
    periodEndText: cover?.periodEndText?.trim() || undefined,
    coverCode: coverCodeFor(cob, sppa.typeOfCover, covers),
    currency: sppa.currency,
    inceptionDate: sppa.periodStart,
    expiryDate: sppa.periodEnd,
    occupation: sppa.occupation ?? "",
    riskLocation: sppa.riskLocation,
    sumInsuredSection1: property ? [amount] : base.sumInsuredSection1,
    interestItems: property ? base.interestItems : [amount],
  })
}
