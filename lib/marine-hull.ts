/**
 * Jadwal kapal Marine Hull (Harry lewat Agus, 26 November 2026). Satu polis untuk 1 sampai N kapal.
 * Nilai dan rate diisi per kapal per section (H&M, IV, War); premi dihitung nilai × rate. Ada tiga
 * format lampiran:
 * - Patria (ringkas): kapal, tipe, tahun, GRT, class, flag, lalu nilai/rate/premi H&M, IV, dan War.
 * - MHL (lengkap, LCH Singapore): ditambah IMO, NRT, DWT, BHP, dimensi, cover, deductible Clause 12,
 *   AMD, General Average, nilai AOI, owner/managers/mortgagees, dan nilai tahun lalu.
 * - Fleet Schedule (klien non-Patria, contoh PT Trijaya Global Marindo, Harry 30 November 2026):
 *   kapal, tipe, IMO, tahun, GRT, HP, class, flag, nilai/rate/premi per section, owners, mortgagees.
 * Patria dan Fleet Schedule dicetak seperti CI Marine Hull LCH Indonesia; MHL seperti signed slip.
 */
import type { LineItem, PlacingSlip, RateLine } from "./data/types"
import { addDays, addMonths, daysBetween } from "./date"
import { MAX_POLICY_YEARS } from "./multi-year"

/** Sama dengan roundCents di calc.ts; calc.ts mengimpor modul ini, jadi tidak diimpor balik. */
function roundCents(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export type HullScheduleFormat = "patria" | "mhl" | "fleet"

export const HULL_FORMATS: readonly HullScheduleFormat[] = ["patria", "fleet", "mhl"]

export const HULL_FORMAT_LABELS: Record<HullScheduleFormat, string> = {
  patria: "Patria (ringkas)",
  fleet: "Fleet Schedule",
  mhl: "MHL (lengkap)",
}

/** Format yang slipnya dicetak seperti CI Marine Hull LCH Indonesia (section (A)/(B)/(C)). */
export function isCiFormat(format: HullScheduleFormat) {
  return format !== "mhl"
}

/** Nilai satu section untuk satu tahun polis. IV/AOI: rate dan premi atas IV + AOI. */
export interface HullYearValues {
  hmValue: number | null
  hmRate: number | null
  ivValue: number | null
  /** Anticipated Owner's Interest, hanya format MHL. */
  aoiValue: number | null
  ivRate: number | null
  warValue: number | null
  warRate: number | null
  /** Additional Machinery Deductible (MHL). */
  amd: number | null
}

export interface Vessel extends HullYearValues {
  id: string
  name: string
  type: string
  imo: string
  built: string
  grt: string
  nrt: string
  dwt: string
  bhp: string
  classSociety: string
  flag: string
  dimensions: string
  /** Kondisi utama, misalnya ITC. */
  cover: string
  /** Deductible Clause 12 per kejadian. */
  deductible: number | null
  /** Batas General Average tanpa kontribusi kargo (MHL). */
  generalAverage: number | null
  owner: string
  managers: string
  mortgagees: string
  /** Nilai tahun polis sebelumnya untuk perbandingan renewal (MHL); kosong bila tidak diisi. */
  previous: HullYearValues | null
}

export interface HullSchedule {
  format: HullScheduleFormat
  vessels: Vessel[]
  /**
   * Pola CI Patria "H&M payable quarterly, IV & War in advance": premi IV dan War dibayar penuh di
   * cicilan pertama, persen cicilan berlaku untuk H&M (Harry, 26 November 2026).
   */
  ivWarInAdvance?: boolean
}

export const EMPTY_YEAR_VALUES: HullYearValues = {
  hmValue: null,
  hmRate: null,
  ivValue: null,
  aoiValue: null,
  ivRate: null,
  warValue: null,
  warRate: null,
  amd: null,
}

export function emptyVessel(id: string): Vessel {
  return {
    id,
    name: "",
    type: "",
    imo: "",
    built: "",
    grt: "",
    nrt: "",
    dwt: "",
    bhp: "",
    classSociety: "",
    flag: "",
    dimensions: "",
    cover: "",
    deductible: null,
    generalAverage: null,
    owner: "",
    managers: "",
    mortgagees: "",
    previous: null,
    ...EMPTY_YEAR_VALUES,
  }
}

export type HullSection = "hm" | "iv" | "war"
export const HULL_SECTIONS: readonly HullSection[] = ["hm", "iv", "war"]

export const HULL_SECTION_LABELS: Record<HullSection, string> = {
  hm: "H&M",
  iv: "IV",
  war: "War",
}

/** Nilai dasar premi satu section: H&M, IV + AOI, atau War. */
export function hullSectionValue(v: HullYearValues, section: HullSection) {
  if (section === "hm") return v.hmValue || 0
  if (section === "iv") return (v.ivValue || 0) + (v.aoiValue || 0)
  return v.warValue || 0
}

export function hullSectionRate(v: HullYearValues, section: HullSection) {
  if (section === "hm") return v.hmRate || 0
  if (section === "iv") return v.ivRate || 0
  return v.warRate || 0
}

/** Premi satu section satu kapal: nilai × rate (%), dibulatkan ke sen. */
export function hullSectionPremium(v: HullYearValues, section: HullSection) {
  return roundCents((hullSectionValue(v, section) * hullSectionRate(v, section)) / 100)
}

/** Premi satu kapal: H&M + IV/AOI + War. */
export function vesselPremium(v: HullYearValues) {
  return roundCents(HULL_SECTIONS.reduce((s, section) => s + hullSectionPremium(v, section), 0))
}

export interface HullTotals {
  hmValue: number
  hmPremium: number
  ivValue: number
  aoiValue: number
  ivPremium: number
  warValue: number
  warPremium: number
  premium: number
}

/** Total nilai dan premi per section; `previous` memakai nilai tahun lalu (kapal tanpa data dilewati). */
export function hullTotals(vessels: readonly Vessel[], previous = false): HullTotals {
  const rows = previous
    ? vessels.map((v) => v.previous).filter((p): p is HullYearValues => p != null)
    : vessels
  const sum = (pick: (v: HullYearValues) => number) =>
    roundCents(rows.reduce((s, v) => s + pick(v), 0))
  const hmPremium = sum((v) => hullSectionPremium(v, "hm"))
  const ivPremium = sum((v) => hullSectionPremium(v, "iv"))
  const warPremium = sum((v) => hullSectionPremium(v, "war"))
  return {
    hmValue: sum((v) => v.hmValue || 0),
    hmPremium,
    ivValue: sum((v) => v.ivValue || 0),
    aoiValue: sum((v) => v.aoiValue || 0),
    ivPremium,
    warValue: sum((v) => v.warValue || 0),
    warPremium,
    premium: roundCents(hmPremium + ivPremium + warPremium),
  }
}

/** Persen perubahan premi terhadap tahun lalu; null bila premi tahun lalu 0. */
export function premiumChangePct(current: number, previous: number) {
  return previous ? (current - previous) / previous : null
}

const quoted = (name: string) => `“${name.trim().toUpperCase()}”`

/** Nama satu kapal seperti di slip: tipe lalu nama bertanda kutip, misalnya BULK CARRIER “PATRIA NAWASENA 1”. */
export function vesselLabel(v: Pick<Vessel, "type" | "name">) {
  return [v.type.trim().toUpperCase(), v.name.trim() ? quoted(v.name) : ""].filter(Boolean).join(" ")
}

/**
 * Teks VESSEL di badan slip. Satu kapal ditulis langsung; lebih dari satu mengikuti contoh format:
 * - Patria: BULK CARRIER “PATRIA NAWASENA 1” & 3 OTHERS (AS PER SCHEDULE ATTACHED)
 * - MHL: CONTAINER VESSEL “PRATIWI SATU” AND 106 OTHERS, DETAILS AS PER SCHEDULE ATTACHED.
 */
export function vesselSummaryText(vessels: readonly Vessel[], format: HullScheduleFormat = "patria") {
  const named = vessels.filter((v) => v.name.trim())
  if (!named.length) return ""
  const lead = vesselLabel(named[0])
  if (named.length === 1) return lead
  const others = named.length - 1
  const word = others === 1 ? "OTHER" : "OTHERS"
  return format === "mhl"
    ? `${lead} AND ${others} ${word}, DETAILS AS PER SCHEDULE ATTACHED.`
    : `${lead} & ${others} ${word} (AS PER SCHEDULE ATTACHED)`
}

export type HullColumnKey =
  | "no"
  | "name"
  | "type"
  | "imo"
  | "built"
  | "grt"
  | "nrt"
  | "dwt"
  | "bhp"
  | "classSociety"
  | "flag"
  | "dimensions"
  | "cover"
  | "hmValue"
  | "hmRate"
  | "hmPremium"
  | "deductible"
  | "amd"
  | "generalAverage"
  | "ivValue"
  | "aoiValue"
  | "ivRate"
  | "ivPremium"
  | "warValue"
  | "warRate"
  | "warPremium"
  | "owner"
  | "managers"
  | "mortgagees"

export interface HullColumn {
  key: HullColumnKey
  /** Judul kolom seperti jadwal LCH Singapore; kolom bertahun diberi tahun polis di belakangnya. */
  title: string
  kind: "no" | "text" | "money" | "rate" | "premium"
  /** Kolom tahun polis sebelumnya (perbandingan renewal, format MHL). */
  previous?: boolean
  /** Kolom yang judulnya diberi tahun polis (format MHL). */
  yearly?: boolean
}

const col = (
  key: HullColumnKey,
  title: string,
  kind: HullColumn["kind"],
  extra: Partial<HullColumn> = {}
): HullColumn => ({ key, title, kind, ...extra })

/**
 * Kolom jadwal per format, urutannya persis lampiran contoh supaya baris bisa disalin langsung.
 * Fleet Schedule: kolom IV dan War hanya dicetak bila section-nya dipakai (contoh Trijaya H&M saja).
 */
export const HULL_COLUMNS: Record<HullScheduleFormat, readonly HullColumn[]> = {
  patria: [
    col("no", "NO", "no"),
    col("name", "VESSEL", "text"),
    col("type", "TYPE", "text"),
    col("built", "BUILT", "text"),
    col("grt", "GRT", "text"),
    col("classSociety", "CLASS", "text"),
    col("flag", "FLAG", "text"),
    col("hmValue", "H&M INSURED VALUE", "money"),
    col("hmRate", "H&M RATE", "rate"),
    col("hmPremium", "H&M PREMIUM", "premium"),
    col("ivValue", "IV INSURED VALUE", "money"),
    col("ivRate", "IV RATE", "rate"),
    col("ivPremium", "IV PREMIUM", "premium"),
    col("warValue", "WAR INSURED VALUE", "money"),
    col("warRate", "WAR RATE", "rate"),
    col("warPremium", "WAR PREMIUM", "premium"),
  ],
  fleet: [
    col("no", "NO", "no"),
    col("name", "VESSEL", "text"),
    col("type", "TYPE", "text"),
    col("imo", "IMO NO.", "text"),
    col("built", "BUILT", "text"),
    col("grt", "GRT", "text"),
    col("bhp", "HP", "text"),
    col("classSociety", "CLASS", "text"),
    col("flag", "FLAG", "text"),
    col("hmValue", "H&M INSURED VALUE", "money"),
    col("hmRate", "H&M RATE", "rate"),
    col("hmPremium", "H&M PREMIUM", "premium"),
    col("ivValue", "IV INSURED VALUE", "money"),
    col("ivRate", "IV RATE", "rate"),
    col("ivPremium", "IV PREMIUM", "premium"),
    col("warValue", "WAR INSURED VALUE", "money"),
    col("warRate", "WAR RATE", "rate"),
    col("warPremium", "WAR PREMIUM", "premium"),
    col("owner", "OWNERS", "text"),
    col("mortgagees", "MORTGAGEES", "text"),
  ],
  mhl: [
    col("no", "NO", "no"),
    col("name", "VESSEL", "text"),
    col("type", "TYPE", "text"),
    col("imo", "IMO NUMBER", "text"),
    col("built", "BUILT", "text"),
    col("grt", "GRT", "text"),
    col("nrt", "NRT", "text"),
    col("dwt", "DWT", "text"),
    col("bhp", "BHP", "text"),
    col("classSociety", "CLASS", "text"),
    col("flag", "FLAG", "text"),
    col("dimensions", "DIMENSIONS", "text"),
    col("cover", "COVER", "text"),
    col("hmValue", "H&M INSURED VALUE", "money", { previous: true, yearly: true }),
    col("hmRate", "H&M RATE", "rate", { previous: true, yearly: true }),
    col("hmPremium", "H&M PREMIUM", "premium", { previous: true, yearly: true }),
    col("hmValue", "H&M INSURED VALUE", "money", { yearly: true }),
    col("hmRate", "H&M RATE", "rate", { yearly: true }),
    col("hmPremium", "H&M PREMIUM", "premium", { yearly: true }),
    col("deductible", "DEDUCTIBLE CLAUSE 12", "money"),
    col("amd", "AMD", "money", { previous: true, yearly: true }),
    col("amd", "AMD", "money", { yearly: true }),
    col("generalAverage", "GENERAL AVERAGE", "money"),
    col("ivValue", "IV INSURED VALUE", "money", { previous: true, yearly: true }),
    col("aoiValue", "AOI INSURED VALUE", "money", { previous: true, yearly: true }),
    col("ivRate", "IV/AOI RATE", "rate", { previous: true, yearly: true }),
    col("ivPremium", "IV/AOI PREMIUM", "premium", { previous: true, yearly: true }),
    col("ivValue", "IV INSURED VALUE", "money", { yearly: true }),
    col("aoiValue", "AOI INSURED VALUE", "money", { yearly: true }),
    col("ivRate", "IV/AOI RATE", "rate", { yearly: true }),
    col("ivPremium", "IV/AOI PREMIUM", "premium", { yearly: true }),
    col("warValue", "WR INSURED VALUE", "money", { previous: true, yearly: true }),
    col("warRate", "WR RATE", "rate", { previous: true, yearly: true }),
    col("warPremium", "WR PREMIUM", "premium", { previous: true, yearly: true }),
    col("warValue", "WR INSURED VALUE", "money", { yearly: true }),
    col("warRate", "WR RATE", "rate", { yearly: true }),
    col("warPremium", "WR PREMIUM", "premium", { yearly: true }),
    col("owner", "OWNER", "text"),
    col("managers", "MANAGERS", "text"),
    col("mortgagees", "MORTGAGEES", "text"),
  ],
}

/** Section pemilik kolom nilai, rate, dan premi. */
const COLUMN_SECTION: Partial<Record<HullColumnKey, HullSection>> = {
  hmValue: "hm",
  hmRate: "hm",
  hmPremium: "hm",
  ivValue: "iv",
  aoiValue: "iv",
  ivRate: "iv",
  ivPremium: "iv",
  warValue: "war",
  warRate: "war",
  warPremium: "war",
}

/**
 * Kolom dokumen Jadwal Kapal. Fleet Schedule hanya mencetak kolom section yang dipakai jadwal,
 * seperti contoh Trijaya yang H&M saja; Patria dan MHL persis lampiran contohnya.
 */
export function hullScheduleColumns(schedule: HullSchedule): readonly HullColumn[] {
  const columns = HULL_COLUMNS[schedule.format]
  if (schedule.format !== "fleet") return columns
  const used = new Set(activeHullSections(schedule).map((s) => s.key))
  return columns.filter((c) => {
    const section = COLUMN_SECTION[c.key]
    return !section || used.has(section)
  })
}

/** Judul kolom dengan tahun polis untuk kolom bertahun (MHL: "H&M INSURED VALUE 2022"). */
export function hullColumnTitle(column: HullColumn, policyYear: number) {
  if (!column.yearly) return column.title
  return `${column.title} ${column.previous ? policyYear - 1 : policyYear}`
}

/** Nilai satu kolom untuk satu kapal: teks, angka, premi terhitung, atau nomor urut. */
export function hullCellValue(vessel: Vessel, column: HullColumn, index: number): string | number | null {
  if (column.kind === "no") return index + 1
  const values: HullYearValues | null = column.previous ? vessel.previous : vessel
  if (column.kind === "premium") {
    if (!values) return null
    const section: HullSection =
      column.key === "hmPremium" ? "hm" : column.key === "ivPremium" ? "iv" : "war"
    return hullSectionPremium(values, section)
  }
  if (column.kind === "money" || column.kind === "rate") {
    const key = column.key as keyof HullYearValues | "deductible" | "generalAverage"
    if (key === "deductible" || key === "generalAverage") return vessel[key]
    return values ? values[key] : null
  }
  return vessel[column.key as keyof Vessel] as string
}

/** COB yang memakai jadwal kapal. */
export const HULL_COB = "Marine Hull"

/** Slip Marine Hull dengan jadwal kapal: interest dan rate per section diturunkan dari jadwal. */
export function usesHullSchedule(
  slip: Pick<PlacingSlip, "cob" | "hullSchedule">
): slip is Pick<PlacingSlip, "cob"> & { hullSchedule: HullSchedule } {
  return slip.cob === HULL_COB && slip.hullSchedule != null
}

/**
 * Slip jadwal kapal yang dicetak seperti CI Marine Hull LCH Indonesia (contoh PT Patria Maritime
 * Lines): ASSURED, PERIOD, INTEREST per section, VESSEL, … CONDITIONS dengan wording klausula, RATE
 * "AS PER SCHEDULE ATTACHED" (Harry, 30 November 2026). Fleet Schedule (klien non-Patria) juga;
 * format MHL tetap memakai cetak bawaan.
 */
export function usesHullCiLayout(
  slip: Pick<PlacingSlip, "cob" | "hullSchedule">
): slip is Pick<PlacingSlip, "cob"> & { hullSchedule: HullSchedule } {
  return usesHullSchedule(slip) && isCiFormat(slip.hullSchedule.format)
}

/**
 * Slip jadwal kapal format MHL, dicetak seperti signed slip LCH Singapore (contoh PT Salam Pacific
 * Indonesia Lines 2022; Harry, 1 Desember 2026: "ikutin format ini bro, soalnya ini bisnis
 * singapore"): GENERAL/MAIN/ADDITIONAL CONDITIONS dan WARRANTIES, halaman RATE / DEDUCTIONS AND
 * ADDRESS SECTION, lalu CLAUSE WORDINGS.
 */
export function usesHullMhlLayout(
  slip: Pick<PlacingSlip, "cob" | "hullSchedule">
): slip is Pick<PlacingSlip, "cob"> & { hullSchedule: HullSchedule } {
  return usesHullSchedule(slip) && slip.hullSchedule.format === "mhl"
}

/** Tahun polis untuk judul kolom bertahun (MHL): tahun inception slip, atau tahun ini. */
export function hullPolicyYear(inceptionDate: string | null | undefined) {
  const year = Number(inceptionDate?.slice(0, 4))
  return Number.isInteger(year) && year > 1900 ? year : new Date().getFullYear()
}

/** Jadwal baru tanpa kapal: tabel menampilkan tombol Tambah kapal dan Upload Excel. */
export function newHullSchedule(): HullSchedule {
  return { format: "patria", vessels: [], ivWarInAdvance: true }
}

export interface HullSlipSection {
  key: HullSection
  /** Penanda section di slip: (A)/(B)/(C) Patria, 1/2/3 MHL. */
  code: string
  title: string
  /** Kata-kata INTEREST di slip cetak, persis contoh format. */
  wording: string
  /**
   * Judul kelompok klausula section ini di CONDITIONS, persis contoh: CI Patria "SECTION (B) –
   * INCREASED VALUE …" dan "SECTION (C) – WAR" (Section (A) tanpa judul, langsung setelah
   * CONDITIONS), signed slip MHL "SECTION 1" dst.
   */
  clauseHeading: string | null
}

/** Section CI Marine Hull LCH Indonesia (Patria dan Fleet Schedule): (A) H&M, (B) IV, (C) War. */
const CI_SECTIONS: readonly HullSlipSection[] = [
  {
    key: "hm",
    code: "(A)",
    title: "Hull, Materials & Machinery",
    wording: "HULL, MATERIALS & MACHINERY OUTFITS ETC AND EVERYTHING CONNECTED HEREWITH.",
    clauseHeading: null,
  },
  {
    key: "iv",
    code: "(B)",
    title: "Increased Value and/or Disbursements",
    wording: "INCREASED VALUE AND/OR DISBURSEMENTS INCLUDING EXCESS LIABILITIES",
    clauseHeading: "SECTION (B) – INCREASED VALUE AND/OR DISBURSEMENTS INCLUDING EXCESS LIABILITIES",
  },
  {
    key: "war",
    code: "(C)",
    title: "War Risks",
    wording: "WAR RISKS INSURANCE",
    clauseHeading: "SECTION (C) – WAR",
  },
]

/** Urutan section per format: Patria dan Fleet (A) H&M, (B) IV, (C) War; MHL 1 H&M, 2 War, 3 IV/AOI. */
export const HULL_SLIP_SECTIONS: Record<HullScheduleFormat, readonly HullSlipSection[]> = {
  patria: CI_SECTIONS,
  fleet: CI_SECTIONS,
  mhl: [
    {
      key: "hm",
      code: "1",
      title: "Hull, Materials & Machinery",
      wording: "HULL, MATERIALS & MACHINERY OUTFITS ETC AND EVERYTHING CONNECTED THEREWITH.",
      clauseHeading: "SECTION 1",
    },
    {
      key: "war",
      code: "2",
      title: "War Risks",
      wording: "WAR RISKS INSURANCE.",
      clauseHeading: "SECTION 2",
    },
    {
      key: "iv",
      code: "3",
      title: "Increased Value / Anticipated Owner's Interest",
      wording:
        "1) INCREASED VALUE AND/OR DISBURSEMENT INCLUDING EXCESS LIABILITIES. (WHERE APPLICABLE)\n2) ANTICIPATED OWNER’S INTEREST. (WHERE APPLICABLE)",
      clauseHeading: "SECTION 3",
    },
  ],
}

const CI_PRINT_TEXT = {
  interest: "Interest",
  vessel: "Vessel",
  insuredValue: "AS PER SCHEDULE ATTACHED",
  rate: "AS PER SCHEDULE ATTACHED",
}

/** Label dan kalimat badan slip cetak per format, persis contoh CI Patria dan signed slip MHL. */
export const HULL_PRINT_TEXT: Record<
  HullScheduleFormat,
  { interest: string; vessel: string; insuredValue: string; rate: string }
> = {
  patria: CI_PRINT_TEXT,
  fleet: CI_PRINT_TEXT,
  mhl: {
    interest: "Interests",
    vessel: "Vessels",
    insuredValue: "100% AS PER SCHEDULE ATTACHED FOR ALL SECTIONS.",
    rate: "100% AS PER SCHEDULE ATTACHED FOR ALL SECTIONS.\nPER ANNUM PRO RATA. (NOT INCLUSIVE OF ADMINISTRATIVE COSTS AND TAXES IF APPLICABLE).",
  },
}

/** Baris Detail Tambahan "Vessel(s)": dicetak di bawah teks VESSEL slip jadwal kapal. */
export function isVesselDetailLabel(label: string) {
  return /^vessels?$/i.test(label.trim())
}

/** Teks pembanding: huruf besar, tanda kutip disamakan, spasi dirapatkan. */
function compareText(text: string) {
  return text
    .toUpperCase()
    .replace(/[“”„‟″"]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
}

/** Ekor kalimat kapal di baris berikutnya, misalnya "(AS PER SCHEDULE ATTACHED)". */
const SCHEDULE_TAIL = /^\(?(?:DETAILS )?AS PER SCHEDULE ATTACHED\.?\)?\.?$/

/**
 * Isi baris Detail Tambahan "Vessel(s)" yang dicetak di bawah teks VESSEL, tanpa baris yang
 * mengulang teks kapal dari jadwal. Harry mengetik ulang BULK CARRIER “PATRIA NAWASENA 1” & 3
 * OTHERS di baris itu sehingga VESSEL tercetak dobel (30 November 2026). Kalimat lain, misalnya
 * "INCLUDING, IF REQUIRED, NEW AND/OR ACQUIRED …", tetap dicetak.
 */
export function vesselNoteText(note: string | null | undefined, schedule: HullSchedule) {
  if (!note?.trim()) return ""
  const lead = schedule.vessels.find((v) => v.name.trim())
  const leadLabel = lead ? compareText(vesselLabel(lead)) : null
  const leadName = lead ? compareText(`"${lead.name}"`) : null
  const generated = [
    compareText(vesselSummaryText(schedule.vessels, schedule.format)),
    compareText(HULL_INTEREST_FALLBACK),
  ]
  let dropping = false
  const kept = note.split("\n").filter((line) => {
    const text = compareText(line)
    if (!text) {
      dropping = false
      return true
    }
    const repeats =
      generated.includes(text) ||
      (leadLabel != null && text.startsWith(leadLabel)) ||
      (leadName != null && text.includes(leadName))
    if (repeats || (dropping && SCHEDULE_TAIL.test(text))) {
      dropping = true
      return false
    }
    dropping = false
    return true
  })
  return kept.join("\n").trim()
}

/**
 * Section yang dipakai jadwal: punya nilai atau rate di salah satu kapal, urut sesuai format.
 * Jadwal yang belum berisi angka memakai ketiganya.
 */
export function activeHullSections(schedule: HullSchedule): readonly HullSlipSection[] {
  const all = HULL_SLIP_SECTIONS[schedule.format]
  const used = all.filter((s) =>
    schedule.vessels.some((v) => hullSectionValue(v, s.key) > 0 || hullSectionRate(v, s.key) > 0)
  )
  return used.length ? used : all
}

/**
 * Kelompok klausula slip jadwal kapal: per section seperti CONDITIONS di slip contoh, atau General
 * Conditions untuk semua section (Harry, 30 November 2026: "pakai section A / B / C sesuai slip").
 * "attached": klausula AS ATTACHED yang dicetak lengkap di halaman setelah tanda tangan, misalnya
 * Break and Review Clause dan Continuity Bonus Clause QS Patria 2026 (Harry, 1 Desember 2026).
 * Signed slip MHL (LCH Singapore, contoh PT Salam Pacific Indonesia Lines 2022; Harry, 1 Desember
 * 2026) membagi klausula menjadi GENERAL CONDITIONS, MAIN CONDITIONS per section (token section),
 * ADDITIONAL CONDITIONS per section ("add-hm" dst.), dan WARRANTIES ("warranty").
 * Disimpan di `clauseGroups` slip sebagai token "hull:iv" dst., jadi judul cetaknya ikut format dan
 * section yang dipakai saat dicetak.
 */
export type HullClauseGroup =
  | HullSection
  | "general"
  | "attached"
  | `add-${HullSection}`
  | "warranty"

const HULL_CLAUSE_KEYS: readonly HullClauseGroup[] = [
  "hm",
  "iv",
  "war",
  "general",
  "attached",
  "add-hm",
  "add-iv",
  "add-war",
  "warranty",
]

const HULL_CLAUSE_TOKEN = "hull:"

export function hullClauseToken(group: HullClauseGroup) {
  return `${HULL_CLAUSE_TOKEN}${group}`
}

/**
 * Kelompok dari judul kelompok tersimpan. Kosong: Patria dianggap Section (A), karena di CI klausula
 * H&M ada langsung setelah CONDITIONS tanpa judul; MHL "tanpa section". Judul bebas (dari sebelum
 * jadwal kapal) menghasilkan null.
 */
export function hullClauseGroupOf(
  title: string | null | undefined,
  format: HullScheduleFormat
): HullClauseGroup | "" | null {
  const t = title?.trim() ?? ""
  if (!t) return isCiFormat(format) ? "hm" : ""
  if (!t.startsWith(HULL_CLAUSE_TOKEN)) return null
  const key = t.slice(HULL_CLAUSE_TOKEN.length)
  return HULL_CLAUSE_KEYS.find((k) => k === key) ?? null
}

/**
 * Urutan kelompok di cetak: CI Patria (A), (B), (C), lalu General; signed slip MHL General, Main
 * Conditions 1-2-3, Additional Conditions 1-2-3, lalu Warranties. Klausula lampiran selalu terakhir.
 */
const HULL_CLAUSE_ORDER: Record<HullScheduleFormat, readonly (HullClauseGroup | "")[]> = {
  patria: ["hm", "iv", "war", "general", "add-hm", "add-iv", "add-war", "warranty", "attached"],
  fleet: ["hm", "iv", "war", "general", "add-hm", "add-iv", "add-war", "warranty", "attached"],
  mhl: ["", "general", "hm", "war", "iv", "add-hm", "add-war", "add-iv", "warranty", "attached"],
}

/** Section kelompok Main atau Additional Conditions; null untuk General, Warranties, dan lainnya. */
export function hullClauseSection(group: HullClauseGroup | "" | null): HullSection | null {
  if (group === "hm" || group === "iv" || group === "war") return group
  if (group === "add-hm" || group === "add-iv" || group === "add-war")
    return group.slice(4) as HullSection
  return null
}

const listText = (items: readonly string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} & ${items[items.length - 1]}` : (items[0] ?? "")

/**
 * Judul cetak kelompok klausula; null berarti tanpa judul (Patria Section (A)). Judul klausula
 * lampiran dipakai daftar CLAUSES (Word Cover Note, MHL); CI mencetaknya setelah tanda tangan.
 */
export function hullClauseHeading(group: HullClauseGroup | "", schedule: HullSchedule) {
  if (group === "") return null
  if (group === "attached") return "ATTACHED CLAUSES"
  if (group === "warranty") return "WARRANTIES"
  if (group === "general") {
    const codes = activeHullSections(schedule).map((s) => s.code)
    return isCiFormat(schedule.format) && codes.length > 1
      ? `GENERAL CONDITIONS WHICH ARE APPLICABLE TO ALL SECTIONS ${listText(codes)}`
      : "GENERAL CONDITIONS"
  }
  const key = hullClauseSection(group)
  const section = HULL_SLIP_SECTIONS[schedule.format].find((s) => s.key === key)
  if (!section) return null
  const additional = group.startsWith("add-")
  // Signed slip MHL: MAIN CONDITIONS dan ADDITIONAL CONDITIONS per section.
  if (schedule.format === "mhl")
    return `${additional ? "ADDITIONAL" : "MAIN"} CONDITIONS – SECTION ${section.code}`
  return additional ? `ADDITIONAL CONDITIONS – SECTION ${section.code}` : section.clauseHeading
}

export interface HullClauseOption {
  /** Nilai di `clauseGroups`: token kelompok, atau kosong untuk tanpa section. */
  value: string
  /** Label pilihan kelompok di form. */
  label: string
  /** Judul kelompok di form. */
  title: string
  /** Penanda pendek di daftar master untuk klausula yang sudah terpasang di kelompok ini. */
  short: string
}

/**
 * Pilihan kelompok klausula di form: section yang dipakai jadwal, lalu General Conditions. Format
 * CI (Patria, Fleet) juga punya Lampiran setelah tanda tangan. Signed slip MHL: General, Main
 * Conditions per section, Additional Conditions per section, dan Warranties; wording semua klausula
 * sudah dicetak di CLAUSE WORDINGS setelah tanda tangan.
 */
export function hullClauseOptions(schedule: HullSchedule): HullClauseOption[] {
  if (schedule.format === "mhl") return mhlClauseOptions(schedule)
  const sections = activeHullSections(schedule).map(
    (s): HullClauseOption => ({
      value: hullClauseToken(s.key),
      label: `Section ${s.code} ${HULL_SECTION_LABELS[s.key]}`,
      title: `Section ${s.code} – ${s.title}`,
      short: `Section ${s.code}`,
    })
  )
  const general: HullClauseOption = {
    value: hullClauseToken("general"),
    label: "General Conditions",
    title: "General Conditions (semua section)",
    short: "General",
  }
  const attached: HullClauseOption = {
    value: hullClauseToken("attached"),
    label: "Lampiran setelah TTD",
    title: "Lampiran setelah tanda tangan (AS ATTACHED, judul dan wording lengkap)",
    short: "Lampiran",
  }
  return [...sections, general, attached]
}

function mhlClauseOptions(schedule: HullSchedule): HullClauseOption[] {
  const active = activeHullSections(schedule)
  const of = (kind: "Main" | "Additional", s: HullSlipSection): HullClauseOption => ({
    value: hullClauseToken(kind === "Main" ? s.key : `add-${s.key}`),
    label: `${kind} Section ${s.code} ${HULL_SECTION_LABELS[s.key]}`,
    title: `${kind} Conditions – Section ${s.code} (${s.title})`,
    short: `${kind} ${s.code}`,
  })
  return [
    {
      value: hullClauseToken("general"),
      label: "General Conditions",
      title: "General Conditions",
      short: "General",
    },
    ...active.map((s) => of("Main", s)),
    ...active.map((s) => of("Additional", s)),
    {
      value: hullClauseToken("warranty"),
      label: "Warranties",
      title: "Warranties",
      short: "Warranties",
    },
  ]
}

/**
 * Peta kelompok untuk form: Patria dan Fleet menampilkan klausula tanpa kelompok sebagai Section
 * (A), sama seperti cetaknya. Signed slip MHL mencetak klausula tanpa kelompok di GENERAL
 * CONDITIONS, jadi form menampilkannya di General Conditions.
 */
export function hullClauseGroupsForForm(
  ids: readonly string[],
  groups: Record<string, string> | undefined,
  schedule: HullSchedule
): Record<string, string> {
  const next = { ...(groups ?? {}) }
  const fallback =
    schedule.format === "mhl"
      ? hullClauseToken("general")
      : activeHullSections(schedule).some((s) => s.key === "hm")
        ? hullClauseToken("hm")
        : null
  if (!fallback) return next
  for (const id of ids) if (!next[id]?.trim()) next[id] = fallback
  return next
}

/** Bagian signed slip MHL tempat sebuah kelompok klausula dicetak. */
export type HullMhlPart = "general" | "main" | "additional" | "warranty" | "other"

/**
 * Bagian signed slip MHL untuk kelompok klausula: tanpa kelompok dan General ke GENERAL CONDITIONS,
 * token section ke MAIN CONDITIONS, "add-…" ke ADDITIONAL CONDITIONS, Warranties ke WARRANTIES.
 * Lampiran ikut General karena signed slip MHL sudah mencetak semua wording setelah tanda tangan;
 * judul bebas lama dicetak sebagai baris sendiri.
 */
export function hullMhlPart(group: HullClauseGroup | "" | null): HullMhlPart {
  if (group === "" || group === "general" || group === "attached") return "general"
  if (group === "warranty") return "warranty"
  if (group == null) return "other"
  return group.startsWith("add-") ? "additional" : "main"
}

/** "SECTION 2", "SECTIONS 1 AND 3", "SECTIONS 1, 2 AND 3" seperti CLAUSE WORDINGS signed slip MHL. */
export function mhlSectionsHeading(codes: readonly string[]) {
  if (codes.length <= 1) return `SECTION ${codes[0] ?? ""}`.trim()
  return `SECTIONS ${codes.slice(0, -1).join(", ")} AND ${codes[codes.length - 1]}`
}

/**
 * Klausula yang sama di beberapa section dicetak sekali di CLAUSE WORDINGS dengan judul gabungan,
 * misalnya VIOLENT THEFT … JH2005/046 di "SECTIONS 1 AND 3" (signed slip MHL Salam Pacific 2022).
 * Kelompok urut section pertamanya; klausula urut kemunculan pertama.
 */
export function mergeSectionWordings<T>(
  items: readonly { section: HullSection; clause: T }[],
  identity: (clause: T) => string,
  order: readonly HullSection[]
): { sections: HullSection[]; clauses: T[] }[] {
  const entries = new Map<string, { clause: T; sections: HullSection[]; first: number }>()
  items.forEach(({ section, clause }, i) => {
    const key = identity(clause)
    const entry = entries.get(key)
    if (!entry) entries.set(key, { clause, sections: [section], first: i })
    else if (!entry.sections.includes(section)) entry.sections.push(section)
  })
  const rank = (s: HullSection) => order.indexOf(s)
  const groups = new Map<string, { sections: HullSection[]; clauses: T[]; first: number }>()
  for (const entry of [...entries.values()].sort((a, b) => a.first - b.first)) {
    const sections = [...entry.sections].sort((a, b) => rank(a) - rank(b))
    const key = sections.join("+")
    const group = groups.get(key)
    if (group) group.clauses.push(entry.clause)
    else groups.set(key, { sections, clauses: [entry.clause], first: rank(sections[0]) })
  }
  return [...groups.values()]
    .sort((a, b) => a.first - b.first || a.sections.length - b.sections.length)
    .map(({ sections, clauses }) => ({ sections, clauses }))
}

export interface HullClauseBlock {
  /** Judul cetak; null untuk kelompok tanpa judul. */
  heading: string | null
  /** Kelompok klausula; null untuk judul bebas dari sebelum jadwal kapal. */
  group: HullClauseGroup | "" | null
  ids: string[]
}

/**
 * Klausula slip jadwal kapal per kelompok, urut seperti contoh format. Kosong dan Section (A) Patria
 * satu kelompok; judul bebas dari sebelum jadwal kapal dicetak apa adanya setelah kelompok section.
 */
export function hullClauseBlocks(
  ids: readonly string[],
  groups: Record<string, string> | undefined,
  schedule: HullSchedule
): HullClauseBlock[] {
  const order = HULL_CLAUSE_ORDER[schedule.format]
  const blocks: (HullClauseBlock & { key: string; rank: number })[] = []
  for (const id of ids) {
    const title = groups?.[id]?.trim() ?? ""
    const group = hullClauseGroupOf(title, schedule.format)
    const key = group ?? `free:${title}`
    let block = blocks.find((b) => b.key === key)
    if (!block) {
      // Judul bebas lama setelah kelompok section; klausula lampiran selalu paling akhir.
      const rank =
        group === "attached"
          ? Number.MAX_SAFE_INTEGER
          : group != null && order.includes(group)
            ? order.indexOf(group)
            : order.length + blocks.length
      block = {
        key,
        rank,
        heading: group != null ? hullClauseHeading(group, schedule) : title,
        group,
        ids: [],
      }
      blocks.push(block)
    }
    block.ids.push(id)
  }
  return blocks
    .sort((a, b) => a.rank - b.rank)
    .map(({ heading, group, ids: blockIds }) => ({ heading, group, ids: blockIds }))
}

/** Urutan klausula slip jadwal kapal: sekelompok berdampingan, kelompok urut seperti cetak. */
export function hullClauseOrder(
  ids: readonly string[],
  groups: Record<string, string> | undefined,
  schedule: HullSchedule
) {
  return hullClauseBlocks(ids, groups, schedule).flatMap((b) => b.ids)
}

export interface HullConditionGroup<T extends { title: string }> {
  heading: string | null
  clauses: readonly T[]
}

const ITC_CLAUSE_TITLE = /\binstitute\s+time\s+clauses\b/i

/**
 * Menempatkan blok deductible tepat di bawah klausula Institute Time Clauses pada Section (A)
 * (kelompok pertama tanpa judul di format CI). Jika tidak ada kelompok tanpa judul atau tidak
 * ada klausula Institute Time Clauses di dalamnya, deductible tetap dicetak di atas.
 */
export function splitHullConditionsGroups<T extends { title: string }>(
  groups: readonly HullConditionGroup<T>[]
): {
  beforeDeductible: readonly T[]
  afterDeductible: readonly T[]
  remainingGroups: readonly HullConditionGroup<T>[]
} {
  const first = groups[0]
  if (!first || first.heading) {
    return { beforeDeductible: [], afterDeductible: [], remainingGroups: groups }
  }
  const itcIndex = first.clauses.findIndex((c) => ITC_CLAUSE_TITLE.test(c.title))
  if (itcIndex === -1) {
    return { beforeDeductible: [], afterDeductible: [], remainingGroups: groups }
  }
  return {
    beforeDeductible: first.clauses.slice(0, itcIndex + 1),
    afterDeductible: first.clauses.slice(itcIndex + 1),
    remainingGroups: groups.slice(1),
  }
}

/** Nama cover baris rate per section. Sama di kedua format supaya baris lama tetap dikenali. */
export const HULL_LINE_LABELS: Record<HullSection, string> = {
  hm: "Hull & Machinery",
  iv: "Increased Value",
  war: "War Risks",
}

/** Nilai per section untuk interest slip: IV termasuk AOI. */
export function hullSectionTotals(vessels: readonly Vessel[]) {
  const t = hullTotals(vessels)
  return {
    value: { hm: t.hmValue, iv: roundCents(t.ivValue + t.aoiValue), war: t.warValue },
    premium: { hm: t.hmPremium, iv: t.ivPremium, war: t.warPremium },
  } satisfies Record<string, Record<HullSection, number>>
}

/**
 * TSI jadwal kapal, per kapal: H&M + IV (+AOI), atau nilai War bila lebih besar. Nilai War menjamin
 * nilai kapal yang sama (contoh Patria: War = H&M + IV), jadi tidak dijumlahkan lagi; polis War saja
 * memakai nilai War (Agus, 30 November 2026: "nilai WAR Risks adalah 197,924,746,949").
 */
export function hullSumInsured(vessels: readonly Vessel[]) {
  return roundCents(
    vessels.reduce(
      (sum, v) =>
        sum + Math.max(hullSectionValue(v, "hm") + hullSectionValue(v, "iv"), hullSectionValue(v, "war")),
      0
    )
  )
}

/**
 * Satu periode polis 12 bulan slip jadwal kapal, misalnya 12 + 12 MONTHS QS Patria 2026: 22 Des
 * 2026 s/d 21 Des 2028 dicetak I) 22 Des 2026 – 21 Des 2027 dan II) 22 Des 2027 – 21 Des 2028
 * (Agus, 1 Desember 2026).
 */
export interface HullPolicyPeriod {
  /** Periode ke-, mulai 1. */
  no: number
  /** Tanggal mulai dan akhir yang dicetak; keduanya ikut dijamin seperti tanggal slip. */
  start: string
  end: string
  /** Lama periode dalam bulan penuh; null bila tidak bulat bulan (dicetak dalam hari). */
  months: number | null
  days: number
  /** Porsi premi setahun: 1 untuk 12 bulan penuh, periode terakhir yang lebih pendek hari / 365. */
  factor: number
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function wholeMonths(from: string, to: string) {
  const months =
    (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    (Number(to.slice(5, 7)) - Number(from.slice(5, 7)))
  return addMonths(from, months) === to ? months : null
}

/**
 * Periode polis per 12 bulan dari periode slip yang lebih dari 12 bulan; periode 12 bulan atau
 * kurang, TBA, atau tanggal yang belum lengkap menghasilkan daftar kosong. Tanggal akhir slip ikut
 * dijamin (22 Des s/d 21 Des, both days inclusive), jadi periode berikutnya mulai di tanggal ulang;
 * tanggal akhir yang sama dengan tanggal mulai (22 Des s/d 22 Des) membuat tiap periode berakhir di
 * tanggal ulang.
 */
export function hullPolicyPeriods(
  slip: Pick<PlacingSlip, "inceptionDate" | "expiryDate" | "periodTba">
): HullPolicyPeriod[] {
  const start = slip.inceptionDate
  const expiry = slip.expiryDate
  if (slip.periodTba || !start || !expiry || !ISO_DATE.test(start) || !ISO_DATE.test(expiry)) return []
  const sameDay = start.slice(8) === expiry.slice(8)
  const endExclusive = sameDay ? expiry : addDays(expiry, 1)
  if (endExclusive <= addMonths(start, 12)) return []
  const periods: HullPolicyPeriod[] = []
  for (let no = 1; no <= MAX_POLICY_YEARS; no++) {
    const from = addMonths(start, 12 * (no - 1))
    if (from >= endExclusive) break
    const anniversary = addMonths(start, 12 * no)
    const to = anniversary < endExclusive ? anniversary : endExclusive
    const days = daysBetween(from, to)
    periods.push({
      no,
      start: from,
      end: sameDay ? to : addDays(to, -1),
      months: wholeMonths(from, to),
      days,
      factor: to === anniversary ? 1 : days / 365,
    })
  }
  return periods
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]

/** Romawi periode polis seperti PERIOD QS Patria 2026: I, II, …. */
export function hullPeriodRoman(no: number) {
  return ROMAN[no - 1] ?? String(no)
}

/** Premi per section satu periode polis, atau setahun bila periode slip 12 bulan atau kurang. */
export interface HullPeriodPremium {
  period: HullPolicyPeriod | null
  premium: Record<HullSection, number>
  total: number
}

/**
 * Premi jadwal kapal per periode polis: premi setahun tiap section dikali porsi periode, dibulatkan
 * ke sen per periode. "12 + 12 months on agreed rate": rate jadwal berlaku untuk tiap periode.
 */
export function hullPeriodPremiums(
  slip: Pick<PlacingSlip, "inceptionDate" | "expiryDate" | "periodTba">,
  schedule: HullSchedule
): HullPeriodPremium[] {
  const { premium } = hullSectionTotals(schedule.vessels)
  const periods = hullPolicyPeriods(slip)
  const of = (period: HullPolicyPeriod | null): HullPeriodPremium => {
    const factor = period?.factor ?? 1
    const value = {
      hm: roundCents(premium.hm * factor),
      iv: roundCents(premium.iv * factor),
      war: roundCents(premium.war * factor),
    }
    return { period, premium: value, total: roundCents(value.hm + value.iv + value.war) }
  }
  return periods.length ? periods.map(of) : [of(null)]
}

/** Premi slip per section: jumlah semua periode polis. */
export function hullSlipPremium(
  slip: Pick<PlacingSlip, "inceptionDate" | "expiryDate" | "periodTba">,
  schedule: HullSchedule
): Record<HullSection, number> {
  const sum = (section: HullSection) =>
    roundCents(hullPeriodPremiums(slip, schedule).reduce((s, p) => s + p.premium[section], 0))
  return { hm: sum("hm"), iv: sum("iv"), war: sum("war") }
}

/** Teks interest slip bila jadwal belum punya kapal bernama. */
export const HULL_INTEREST_FALLBACK = "VESSELS AS PER SCHEDULE ATTACHED"

/**
 * Interest dan rate slip dari jadwal kapal: satu objek (armada) senilai TSI jadwal, dengan satu
 * baris premi flat per section yang dipakai, sesuai urutan format. Diskon, brokerage, installment, polis, dan
 * report memakai premi jadwal; deductible diisi per cover. Id dan deductible baris dengan nama
 * cover yang sama dipertahankan.
 */
export function hullSlipRows(
  slip: Pick<PlacingSlip, "interestItems" | "rateLines" | "inceptionDate" | "expiryDate" | "periodTba">,
  schedule: HullSchedule
): Pick<PlacingSlip, "interestItems" | "rateLines" | "tplLines" | "paLines"> {
  // Periode lebih dari 12 bulan: premi semua periode polis (12 + 12 months), seperti MV multi tahun.
  const premium = hullSlipPremium(slip, schedule)
  const itemId = slip.interestItems.length === 1 ? slip.interestItems[0].id : "hull-fleet"
  const item: LineItem = {
    id: itemId,
    description: vesselSummaryText(schedule.vessels, schedule.format) || HULL_INTEREST_FALLBACK,
    amount: hullSumInsured(schedule.vessels),
  }
  const used = new Set<string>()
  const rateLines = activeHullSections(schedule).map((section): RateLine => {
    const label = HULL_LINE_LABELS[section.key]
    const prev = slip.rateLines.find((l) => l.label === label)
    const id = prev && !used.has(prev.id) ? prev.id : `${itemId}-${section.key}`
    used.add(id)
    return {
      id,
      label,
      rate: null,
      premium: premium[section.key],
      flatPremium: true,
      deductibles: prev?.deductibles,
      vehicleId: itemId,
    }
  })
  return { interestItems: [item], rateLines, tplLines: [], paLines: [] }
}

const MAX_ISSUES = 8

/** Pesan release jadwal kapal: minimal satu kapal, tiap kapal bernama dan punya section yang berpremi. */
export function hullScheduleIssues(schedule: HullSchedule): string[] {
  const issues: string[] = []
  if (!schedule.vessels.length) return ["Jadwal kapal: isi minimal satu kapal."]
  schedule.vessels.forEach((v, i) => {
    const name = v.name.trim() || `Kapal baris ${i + 1}`
    if (!v.name.trim()) issues.push(`Jadwal kapal baris ${i + 1}: nama kapal kosong.`)
    let priced = false
    for (const section of HULL_SECTIONS) {
      const hasValue = hullSectionValue(v, section) > 0
      const hasRate = hullSectionRate(v, section) > 0
      if (hasValue && hasRate) priced = true
      else if (hasValue) issues.push(`${name}: rate ${HULL_SECTION_LABELS[section]} belum diisi.`)
      else if (hasRate) issues.push(`${name}: nilai ${HULL_SECTION_LABELS[section]} belum diisi.`)
    }
    if (!priced && !issues.some((m) => m.startsWith(`${name}:`))) {
      issues.push(`${name}: nilai dan rate H&M, IV, atau War belum diisi.`)
    }
  })
  if (issues.length <= MAX_ISSUES) return issues
  return [...issues.slice(0, MAX_ISSUES), `Jadwal kapal: ${issues.length - MAX_ISSUES} isian lain belum lengkap.`]
}

const MAX_VESSELS = 500
const MAX_TEXT = 500

const cleanText = (v: unknown) =>
  typeof v === "string" ? v.trim().slice(0, MAX_TEXT) : typeof v === "number" ? String(v) : ""

const cleanAmount = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null

function cleanYearValues(raw: unknown): HullYearValues {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  return {
    hmValue: cleanAmount(r.hmValue),
    hmRate: cleanAmount(r.hmRate),
    ivValue: cleanAmount(r.ivValue),
    aoiValue: cleanAmount(r.aoiValue),
    ivRate: cleanAmount(r.ivRate),
    warValue: cleanAmount(r.warValue),
    warRate: cleanAmount(r.warRate),
    amd: cleanAmount(r.amd),
  }
}

const TEXT_KEYS = [
  "name",
  "type",
  "imo",
  "built",
  "grt",
  "nrt",
  "dwt",
  "bhp",
  "classSociety",
  "flag",
  "dimensions",
  "cover",
  "owner",
  "managers",
  "mortgagees",
] as const satisfies readonly (keyof Vessel)[]

/** Nama kapal yang sebenarnya teks interest jadwal kapal ("… AS PER SCHEDULE ATTACHED"). */
export function isScheduleArtifact(name: string) {
  return /AS PER SCHEDULE ATTACHED/i.test(name)
}

/** Jadwal kapal dari JSON tersimpan atau kiriman form; null bila slip tidak memakai jadwal. */
export function cleanHullSchedule(raw: unknown): HullSchedule | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const r = raw as { format?: unknown; vessels?: unknown }
  const list = Array.isArray(r.vessels) ? r.vessels.slice(0, MAX_VESSELS) : []
  const vessels = list.map((item, i): Vessel => {
    const v = (item && typeof item === "object" ? item : {}) as Record<string, unknown>
    const vessel = {
      ...emptyVessel(cleanText(v.id) || `v${i + 1}`),
      ...cleanYearValues(v),
      deductible: cleanAmount(v.deductible),
      generalAverage: cleanAmount(v.generalAverage),
      previous: v.previous && typeof v.previous === "object" ? cleanYearValues(v.previous) : null,
    }
    for (const key of TEXT_KEYS) vessel[key] = cleanText(v[key])
    return vessel
  })
  return {
    format: r.format === "mhl" || r.format === "fleet" ? r.format : "patria",
    // Kapal "VESSELS AS PER SCHEDULE ATTACHED" bukan kapal: teks interest jadwal yang terbaca sebagai
    // kapal saat saklar jadwal dimatikan lalu dinyalakan (sebelum 30 November 2026). Dibuang saat dibaca.
    vessels: vessels.filter((v) => !isScheduleArtifact(v.name)),
    ...((raw as { ivWarInAdvance?: unknown }).ivWarInAdvance === true ? { ivWarInAdvance: true } : {}),
  }
}
