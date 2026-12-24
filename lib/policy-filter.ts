/**
 * Filter, tab, dan halaman Policy Database di URL (23 Desember 2026). Daftarnya disaring dan dibagi
 * per halaman di server: sejak rekap bulanan tim finance diupload isinya ribuan polis per bulan, dan
 * mengirim semuanya ke browser membuat halaman lambat.
 */
import { ALL_CREATED } from "./created-period"
import { POLICY_TYPES } from "./data/reference"
import type { PolicyStatus, PolicyType } from "./data/types"
import { PAGE_SIZES, parsePaging, queryValue, setPaging, type Paging } from "./url-query"

const POLICY_STATUSES: readonly PolicyStatus[] = ["Active", "Expiring", "Expired", "Cancelled"]
const FILE_FILTERS = ["uploaded", "missing"] as const
/** Teks pencarian dibatasi supaya URL-nya tetap wajar. */
const SEARCH_LIMIT = 200

export interface PolicyFilter extends Paging {
  search: string
  /** Nama COB seperti di tabel, atau "all". */
  cob: string
  status: "all" | PolicyStatus
  /** File jenis Polis dari asuransi sudah atau belum diunggah. */
  file: "all" | (typeof FILE_FILTERS)[number]
  /** Bulan atau tahun polis dicatat, lihat created-period. */
  created: string
  tab: "all" | PolicyType
}

export const EMPTY_POLICY_FILTER: PolicyFilter = {
  search: "",
  cob: "all",
  status: "all",
  file: "all",
  created: ALL_CREATED,
  tab: "all",
  page: 1,
  pageSize: PAGE_SIZES[0],
}

/** Kunci URL: q, cob, status, file, created, type, page, size. Nilai yang tidak dikenal diabaikan. */
export function parsePolicyFilter(
  sp: Record<string, string | string[] | undefined>
): PolicyFilter {
  const status = queryValue(sp.status)
  const file = queryValue(sp.file)
  const created = queryValue(sp.created)
  const type = queryValue(sp.type)
  return {
    search: queryValue(sp.q).slice(0, SEARCH_LIMIT),
    cob: queryValue(sp.cob) || "all",
    status: POLICY_STATUSES.find((s) => s === status) ?? "all",
    file: FILE_FILTERS.find((f) => f === file) ?? "all",
    created: /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(created) ? created : ALL_CREATED,
    tab: POLICY_TYPES.find((t) => t === type) ?? "all",
    ...parsePaging(sp),
  }
}

/** Isi URL untuk satu filter; nilai bawaan tidak ditulis. */
export function policyFilterQuery(filter: PolicyFilter) {
  const sp = new URLSearchParams()
  if (filter.search) sp.set("q", filter.search.slice(0, SEARCH_LIMIT))
  if (filter.cob !== "all") sp.set("cob", filter.cob)
  if (filter.status !== "all") sp.set("status", filter.status)
  if (filter.file !== "all") sp.set("file", filter.file)
  if (filter.created !== ALL_CREATED) sp.set("created", filter.created)
  if (filter.tab !== "all") sp.set("type", filter.tab)
  setPaging(sp, filter)
  return sp.toString()
}

export function policyFilterHref(filter: PolicyFilter) {
  const query = policyFilterQuery(filter)
  return query ? `/policies?${query}` : "/policies"
}

/**
 * Teks untuk pencarian LIKE di database. Prisma tidak meng-escape `%` dan `_`, jadi "PAR_01" tanpa ini
 * ikut menemukan PAR-01 dan "%" menemukan semuanya.
 */
export function escapeLike(text: string) {
  return text.replace(/[\\%_]/g, "\\$&")
}

/**
 * Teks pencarian polis di form. Pilihan yang tersimpan tampil sebagai "PAR/01 — PT Contoh (1
 * endorsement)", dan menyuntingnya langsung mencari lagi, jadi nomor dan nama dipisah; keterangan
 * dalam kurung bukan bagian nama. Teks biasa kembali di `policyNo` dengan `insuredName` null.
 */
export function splitPolicyLabel(text: string): { policyNo: string; insuredName: string | null } {
  const query = text.trim()
  const parts = /^(.+?)\s+[—·]\s*(.*)$/.exec(query)
  if (!parts) return { policyNo: query, insuredName: null }
  return { policyNo: parts[1], insuredName: parts[2].replace(/\s*\(.*$/, "").trim() }
}
