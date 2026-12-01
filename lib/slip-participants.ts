/**
 * Peserta PA grup disimpan per orang supaya klaim dan endorsement bisa menunjuknya, dan dicetak
 * sebagai lampiran seperti tabel Excel (Harry, 6 November 2026). Travel Insurance memakai daftar
 * yang sama untuk tertanggung per orang, tanpa sum insured (Agus, 30 November 2026).
 */
import type { ClassOfBusiness, LineItem, SlipParticipant } from "./data/types"

/** Batas daftar peserta dan panjang isian teks, sama dengan server. */
export const PARTICIPANT_LIMITS = { rows: 5000, text: 200 }

/** Id baris Interest Insured yang diisi dari daftar peserta. */
export const PARTICIPANTS_ITEM_ID = "peserta"

/** COB yang memakai daftar peserta: General Accident (Personal Accident). */
export function usesParticipants(cob: ClassOfBusiness) {
  return cob === "General Accident"
}

/** Slip Travel Insurance (Miscellaneous, type of cover 1208 di Master Data). */
export function isTravelSlip(slip: { cob: ClassOfBusiness; typeOfCover?: string | null }) {
  return slip.cob === "Miscellaneous" && /\btravel\b/i.test(slip.typeOfCover ?? "")
}

/**
 * Release slip mewajibkan sum insured, kecuali Travel Insurance dan Health: limitnya per manfaat di
 * tabel manfaat, jadi Interest Insured boleh tanpa nilai (Agus, 30 November 2026).
 */
export function requiresSumInsured(slip: { cob: ClassOfBusiness; typeOfCover?: string | null }) {
  return !isTravelSlip(slip) && slip.cob !== "Health"
}

/**
 * Daftar orang di slip: peserta PA grup dengan sum insured per orang, atau tertanggung Travel
 * Insurance (keluarga atau rombongan) tanpa sum insured. Null bila slip tidak memakai daftar.
 */
export type ParticipantMode = "pa" | "travel" | "health"

export function participantMode(slip: {
  cob: ClassOfBusiness
  typeOfCover?: string | null
}): ParticipantMode | null {
  if (usesParticipants(slip.cob)) return "pa"
  // Health: nama peserta dan plannya sebagai lampiran slip (1 Desember 2026).
  if (slip.cob === "Health") return "health"
  return isTravelSlip(slip) ? "travel" : null
}

/** Kolom daftar tertanggung Travel: tanpa jabatan, lokasi kerja, sum insured, dan ahli waris. */
export const TRAVEL_PARTICIPANT_KEYS = ["name", "idNumber", "birthDate", "gender"] as const

/** Kolom daftar peserta Health: hubungan dengan karyawan dan plan (disimpan di kolom level). */
export const HEALTH_PARTICIPANT_KEYS = ["name", "idNumber", "birthDate", "gender", "relationship", "level"] as const

/** Kolom template dan lampiran PA grup, seperti sebelum ada Travel dan Health. */
export const PA_PARTICIPANT_KEYS = [
  "name",
  "idNumber",
  "birthDate",
  "gender",
  "position",
  "level",
  "workLocation",
  "sumInsured",
  "beneficiary",
] as const

type TextKey =
  | "name"
  | "idNumber"
  | "gender"
  | "position"
  | "level"
  | "workLocation"
  | "beneficiary"
  | "relationship"

/** Kolom template Excel dan lampiran, urut seperti lampiran contoh LCH. */
export const PARTICIPANT_COLUMNS: {
  key: TextKey | "birthDate" | "sumInsured"
  header: string
  /** Judul kolom lain yang juga dikenali saat impor. */
  aliases: string[]
  required?: boolean
}[] = [
  { key: "name", header: "Nama", aliases: ["nama peserta", "name", "insured name"], required: true },
  {
    key: "idNumber",
    header: "No. Identitas",
    aliases: [
      "nik",
      "no identitas",
      "no. ktp",
      "passport",
      "passport no",
      "no. paspor",
      "paspor",
      // Template tertanggung Travel dan daftar calon pemegang polis Zurich Travel Insurance.
      "no. identitas / paspor",
      "nomor identitas",
      "identity number",
      "passport number",
    ],
  },
  { key: "birthDate", header: "Tanggal Lahir", aliases: ["tgl lahir", "tgl. lahir", "dob", "date of birth"] },
  { key: "gender", header: "Jenis Kelamin", aliases: ["kelamin", "gender", "sex"] },
  { key: "position", header: "Jabatan", aliases: ["occupation", "position"] },
  { key: "level", header: "Level Jabatan", aliases: ["level", "plan", "grade"] },
  { key: "workLocation", header: "Lokasi Kerja", aliases: ["lokasi", "cabang", "location"] },
  { key: "sumInsured", header: "Sum Insured", aliases: ["uang pertanggungan", "up", "sum insured (idr)", "sum insured (per participant)", "tsi"], required: true },
  { key: "beneficiary", header: "Ahli Waris", aliases: ["beneficiary"] },
  {
    key: "relationship",
    header: "Hubungan",
    aliases: ["status", "status peserta", "relationship", "hubungan keluarga", "relasi"],
  },
]

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/[*:]/g, "").trim()

export function participantsTotal(list: readonly Pick<SlipParticipant, "sumInsured">[]) {
  return list.reduce((sum, p) => sum + (p.sumInsured || 0), 0)
}

/** Usia penuh pada tanggal tertentu, misalnya tanggal mulai polis. */
export function participantAge(birthDate: string | null | undefined, at: string | null | undefined) {
  if (!birthDate || !at) return null
  const [by, bm, bd] = birthDate.split("-").map(Number)
  const [ay, am, ad] = at.split("-").map(Number)
  if (!by || !ay) return null
  let age = ay - by
  if (am < bm || (am === bm && ad < bd)) age -= 1
  return age >= 0 ? age : null
}

const pad = (n: number) => String(n).padStart(2, "0")
const iso = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
    ? `${y}-${pad(m)}-${pad(d)}`
    : null
}

/**
 * Tanggal sel Excel: Date, angka seri, "DD/MM/YYYY", atau "YYYY-MM-DD". Bagian ambigu dibaca
 * DD/MM, kecuali bagian pertama tidak mungkin hari (contoh LCH mencampur keduanya).
 */
export function parseParticipantDate(value: unknown): string | null {
  if (value == null || value === "") return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? null
      : iso(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate())
  }
  if (typeof value === "number") {
    // Angka seri Excel: hari sejak 30 Desember 1899.
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000)
    return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
  }
  const text = String(value).trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]))
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(text)
  if (!m) return null
  let [a, b] = [Number(m[1]), Number(m[2])]
  let year = Number(m[3])
  if (year < 100) year += year > 30 ? 1900 : 2000
  if (b > 12 && a <= 12) [a, b] = [b, a]
  return iso(year, b, a)
}

/** Angka dari sel Excel, termasuk teks "75,000,000.00" atau "75.000.000". */
export function parseParticipantAmount(value: unknown): number | null {
  if (value == null || value === "") return null
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  let text = String(value).replace(/[^\d.,-]/g, "")
  if (!/\d/.test(text)) return null
  const commas = text.split(",").length - 1
  const dots = text.split(".").length - 1
  if (commas && dots) {
    // Pemisah terakhir adalah desimal, yang lain pemisah ribuan.
    const decimal = text.lastIndexOf(",") > text.lastIndexOf(".") ? "," : "."
    text = text.replaceAll(decimal === "," ? "." : ",", "").replace(decimal, ".")
  } else if (commas || dots) {
    const sep = commas ? "," : "."
    const count = commas || dots
    const after = text.length - text.lastIndexOf(sep) - 1
    // Lebih dari satu, atau satu dengan tiga digit di belakangnya: ribuan.
    text = count > 1 || after === 3 ? text.replaceAll(sep, "") : text.replace(sep, ".")
  }
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

/** Jenis kelamin dirapikan ke "Pria" atau "Wanita"; isian lain apa adanya. */
export function normalizeGender(value: unknown) {
  const text = String(value ?? "").trim()
  const key = text.toLowerCase()
  if (["l", "lk", "laki-laki", "laki laki", "pria", "m", "male"].includes(key)) return "Pria"
  if (["p", "pr", "perempuan", "wanita", "f", "female"].includes(key)) return "Wanita"
  return text
}

/** Teks sel Excel: teks biasa, rich text, hyperlink, atau hasil rumus. */
export const cellText = (value: unknown): string => {
  if (value == null) return ""
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === "object") {
    const v = value as { richText?: { text: string }[]; text?: unknown; result?: unknown }
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join("").trim()
    if ("text" in v) return String(v.text ?? "").trim()
    if ("result" in v) return cellText(v.result)
  }
  return String(value).trim()
}

/** Nilai sel Excel; sel rumus memakai hasilnya. */
export const cellValue = (value: unknown) =>
  value && typeof value === "object" && !(value instanceof Date) && "result" in (value as object)
    ? (value as { result: unknown }).result
    : value

/**
 * Baris pertama berisi kolom Nama dan Sum Insured jadi judul; baris kosong dilewati. Kesalahan
 * dikumpulkan dengan nomor baris Excel-nya supaya daftar diperbaiki dulu. Daftar tertanggung
 * Travel cukup kolom Nama; sum insured tidak dibaca.
 */
export function participantsFromRows(
  rows: unknown[][],
  newId: (index: number) => string,
  mode: ParticipantMode = "pa"
) {
  // Travel dan Health tanpa sum insured per orang; Health wajib plan (kolom Plan / Level).
  const travel = mode !== "pa"
  const health = mode === "health"
  const errors: string[] = []
  const headerIndex = rows.findIndex((row) => {
    const names = row.map((c) => norm(cellText(c)))
    return names.some((n) => matches(n, "name")) && (travel || names.some((n) => matches(n, "sumInsured")))
  })
  if (headerIndex < 0) {
    const message = health
      ? "Kolom Nama tidak ditemukan. Pakai template peserta Health."
      : travel
        ? "Kolom Nama tidak ditemukan. Pakai template tertanggung."
        : "Kolom Nama dan Sum Insured tidak ditemukan. Pakai template peserta."
    return { participants: [] as SlipParticipant[], errors: [message], fileErrors: [message], read: 0, failed: 0 }
  }
  const header = rows[headerIndex].map((c) => norm(cellText(c)))
  const columnOf = new Map(
    PARTICIPANT_COLUMNS.map((col) => [col.key, header.findIndex((h) => matches(h, col.key))])
  )
  const participants: SlipParticipant[] = []
  // Baris yang gagal tidak ikut diimpor; jumlahnya dilaporkan (Agus, 17 November 2026).
  let read = 0
  let failed = 0
  rows.slice(headerIndex + 1).forEach((row, i) => {
    const excelRow = headerIndex + i + 2
    const get = (key: (typeof PARTICIPANT_COLUMNS)[number]["key"]) => {
      const index = columnOf.get(key) ?? -1
      return index < 0 ? undefined : row[index]
    }
    const texts = PARTICIPANT_COLUMNS.map((c) => cellText(get(c.key)))
    if (texts.every((t) => !t)) return
    read += 1
    const before = errors.length
    const name = cellText(get("name"))
    const amount = parseParticipantAmount(cellValue(get("sumInsured")))
    const rawDate = cellValue(get("birthDate"))
    const birthDate = parseParticipantDate(rawDate)
    if (!name) errors.push(`Baris ${excelRow}: Nama kosong.`)
    if (!travel && (amount == null || amount <= 0))
      errors.push(`Baris ${excelRow}: Sum Insured harus angka lebih dari 0.`)
    if (health && !cellText(get("level"))) errors.push(`Baris ${excelRow}: Plan kosong.`)
    if (rawDate != null && rawDate !== "" && !birthDate)
      errors.push(`Baris ${excelRow}: Tanggal lahir "${cellText(rawDate)}" tidak dikenali.`)
    if (errors.length > before) {
      failed += 1
      return
    }
    const text = (key: TextKey) => cellText(get(key)).slice(0, PARTICIPANT_LIMITS.text) || undefined
    participants.push({
      id: newId(participants.length),
      name: name.slice(0, PARTICIPANT_LIMITS.text),
      idNumber: text("idNumber"),
      birthDate,
      gender: normalizeGender(get("gender")) || undefined,
      position: text("position"),
      level: text("level"),
      workLocation: text("workLocation"),
      sumInsured: travel ? 0 : (amount ?? 0),
      beneficiary: text("beneficiary"),
      relationship: text("relationship"),
    })
  })
  // Kesalahan tingkat file menahan seluruh impor; kesalahan per baris hanya menahan baris itu.
  const fileErrors: string[] = []
  if (participants.length > PARTICIPANT_LIMITS.rows)
    fileErrors.push(`Peserta maksimal ${PARTICIPANT_LIMITS.rows.toLocaleString("id-ID")} orang.`)
  if (!participants.length && !errors.length)
    fileErrors.push(mode === "travel" ? "Tidak ada tertanggung di file." : "Tidak ada peserta di file.")
  return {
    participants: fileErrors.length ? [] : participants,
    /** Kesalahan per baris ("Baris N: ...") lalu kesalahan tingkat file. */
    errors: [...errors, ...fileErrors],
    fileErrors,
    /** Baris berisi yang dibaca, termasuk yang gagal. */
    read,
    /** Baris yang gagal dan tidak ikut diimpor. */
    failed,
  }
}

function matches(header: string, key: (typeof PARTICIPANT_COLUMNS)[number]["key"]) {
  const col = PARTICIPANT_COLUMNS.find((c) => c.key === key)!
  return [col.header, ...col.aliases].some((name) => {
    const n = norm(name)
    return header === n || header.startsWith(`${n} (`)
  })
}

/**
 * Satu baris Interest Insured bernilai total UP. Peserta tunggal tanpa lampiran memakai "Sum
 * Insured (per PID)" seperti CI PA ekspatriat LCH (Harry, 7 November 2026).
 */
export function participantsInterestItem(
  list: readonly Pick<SlipParticipant, "sumInsured">[]
): LineItem {
  const n = list.length
  return {
    id: PARTICIPANTS_ITEM_ID,
    description:
      n === 1 ? "Sum Insured (per PID)" : `${n.toLocaleString("id-ID")} participants as attached`,
    amount: participantsTotal(list),
  }
}

/** Tanggal ISO menjadi DD/MM/YYYY, sama dengan lampiran peserta. */
export const participantDateText = (iso: string | null | undefined) =>
  iso ? iso.split("-").reverse().join("/") : ""

/**
 * Baris "PID / Insured Name" slip satu peserta, seperti CI PA ekspatriat LCH. Isian kosong tidak
 * dicetak; beneficiary tetap di Detail tambahan.
 */
export function participantPidText(p: SlipParticipant) {
  return [
    ["Name", p.name.trim()],
    ["ID / Passport No.", p.idNumber?.trim()],
    ["Date of Birth", participantDateText(p.birthDate)],
    ["Occupation", p.position?.trim()],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `${label} : ${value}`)
    .join("\n")
}

/**
 * Isian peserta yang wajib sebelum release: nama dan sum insured setiap peserta PA; nama setiap
 * tertanggung Travel. Hanya untuk slip yang memakai daftar.
 */
export function participantIssues(slip: {
  cob: ClassOfBusiness
  typeOfCover?: string | null
  participants?: readonly Pick<SlipParticipant, "name" | "sumInsured" | "level">[]
}): string[] {
  const mode = participantMode(slip)
  if (!mode || !slip.participants?.length) return []
  const missing = slip.participants
    .map((p, i) =>
      !p.name.trim() ||
      (mode === "pa" && !(p.sumInsured > 0)) ||
      (mode === "health" && !p.level?.trim())
        ? i + 1
        : 0
    )
    .filter(Boolean)
  if (!missing.length) return []
  const shown = missing.slice(0, 5).join(", ")
  const more = missing.length > 5 ? ` dan ${missing.length - 5} lainnya` : ""
  return [
    mode === "travel"
      ? `Isi nama tertanggung nomor ${shown}${more}.`
      : mode === "health"
        ? `Isi nama dan plan peserta nomor ${shown}${more}.`
        : `Isi nama dan sum insured peserta nomor ${shown}${more}.`,
  ]
}

/** Jumlah peserta per plan (kolom level), urut kemunculan; plan kosong ditulis "Tanpa plan". */
export function participantsPerPlan(list: readonly Pick<SlipParticipant, "level">[]) {
  const counts: { plan: string; count: number }[] = []
  for (const p of list) {
    const plan = p.level?.trim() || "Tanpa plan"
    const found = counts.find((c) => c.plan.toLowerCase() === plan.toLowerCase())
    if (found) found.count += 1
    else counts.push({ plan, count: 1 })
  }
  return counts
}

/** Baris "Participants" slip Health: jumlah peserta merujuk lampiran DAFTAR PESERTA. */
export function healthParticipantsText(list: readonly SlipParticipant[]) {
  return `${list.length.toLocaleString("en-US")} participants, as per list attached`
}

/**
 * Baris "Insured Person(s)" slip Travel: satu orang ditulis lengkap seperti baris PID PA, lebih
 * dari satu merujuk lampiran DAFTAR TERTANGGUNG.
 */
export function travelInsuredText(list: readonly SlipParticipant[]) {
  if (list.length === 1) return participantPidText(list[0])
  return `${list.length.toLocaleString("en-US")} persons, as per list attached`
}
