/**
 * Renewal boleh tanpa polis rujukan di sistem, cukup nomornya, karena polis sebelum 2026 belum
 * tercatat (Agus, 9 November 2026). Endorsement, pembatalan, dan deklarasi tetap wajib memilih
 * polisnya, kecuali yang masuk lewat upload dengan no. polis induk sebagai teks (tim finance LCH, 23
 * Desember 2026): produksi atas polis yang terbit sebelum sistem dipakai.
 */
import { POLICY_TYPES_WITH_PARENT } from "./data/reference"
import type { PolicyType } from "./data/types"

type ParentFields = {
  type: PolicyType
  parentPolicyId: string | null
  previousPolicyNo?: string | null
}

export function parentPolicyLabel(type: PolicyType) {
  if (type === "Renewal") return "Polis Sebelumnya"
  if (type === "Endorsement") return "Polis yang Di-endorse"
  if (type === "Cancellation") return "Polis yang Dibatalkan"
  if (type === "Deklarasi") return "Polis MOP"
  return "Polis Induk"
}

/**
 * Pesan bila polis rujukan belum diisi, atau null bila sudah cukup. `editing`: polis yang sudah
 * tercatat boleh tetap memakai no. polis induk dari upload; polis baru harus memilih polisnya.
 */
export function parentPolicyIssue(d: ParentFields, editing = false) {
  if (!POLICY_TYPES_WITH_PARENT.includes(d.type) || d.parentPolicyId) return null
  if ((d.type === "Renewal" || editing) && d.previousPolicyNo?.trim()) return null
  return d.type === "Renewal"
    ? "Pilih polis sebelumnya, atau isi nomornya bila belum ada di sistem"
    : `${parentPolicyLabel(d.type)} wajib dipilih`
}

/** No. polis rujukan yang disimpan sebagai teks: hanya bila polisnya tidak ditautkan. */
export function storedPreviousPolicyNo(d: ParentFields) {
  if (!POLICY_TYPES_WITH_PARENT.includes(d.type) || d.parentPolicyId) return null
  return d.previousPolicyNo?.trim() || null
}

/**
 * No. polis induk endorsement, pembatalan, atau deklarasi yang induknya belum ada di sistem; null untuk
 * yang tertaut, dan untuk renewal (nomornya polis tahun lalu, bukan induk).
 */
export function unlinkedParentNo(d: ParentFields) {
  return d.type === "Renewal" ? null : storedPreviousPolicyNo(d)
}

/** Keterangan polis rujukan di daftar polis, misalnya "renewal dari PAR/2025/0871". */
export function parentPolicyNote(
  p: Pick<ParentFields, "type" | "previousPolicyNo"> & { parentPolicyNo: string | null }
) {
  const no = p.parentPolicyNo ?? p.previousPolicyNo?.trim() ?? null
  if (!no) return null
  if (p.type === "Renewal") return `renewal dari ${no}`
  if (p.type === "Endorsement") return `endorsement ${no}`
  if (p.type === "Cancellation") return `pembatalan ${no}`
  if (p.type === "Deklarasi") return `deklarasi ${no}`
  return `induk ${no}`
}
