/** Single source of truth for roles, labels, server role validation, and the access matrix. */

export const CANONICAL_ROLES = [
  {
    code: "admin",
    label: "Admin",
    description: "Akses penuh seluruh modul sistem & manajemen pengguna",
  },
  {
    code: "marketing",
    label: "Marketing",
    description: "Pengelolaan klien, prospek SPPA, dan database polis",
  },
  {
    code: "placement",
    label: "Teknik",
    description: "Placing slip, cover note, underwriting, dan referensi tarif",
  },
  {
    code: "claim",
    label: "Klaim",
    description: "Pencatatan, verifikasi, dan tahapan dokumen klaim",
  },
  {
    code: "finance",
    label: "Finance",
    description: "Penerbitan Debit/Credit Note, penerimaan, dan hutang-piutang premi",
  },
  {
    code: "accounting",
    label: "Accounting",
    description: "Verifikasi pembayaran, pengelolaan piutang/hutang, pembukuan jurnal",
  },
  {
    code: "direksi",
    label: "Direksi",
    description: "Pengawasan eksekutif dengan akses lihat penuh seluruh modul",
  },
  {
    code: "policy_admin",
    label: "Policy Admin",
    description: "Pengelolaan database polis dengan akses lihat modul Marketing dan Teknik",
  },
  {
    code: "report_full",
    label: "Report Lengkap",
    description: "Dashboard dan semua report, termasuk Excel lengkap Rekap Produksi",
  },
] as const

export type RoleCode = (typeof CANONICAL_ROLES)[number]["code"]

export const ALLOWED_ROLE_CODES: readonly RoleCode[] = CANONICAL_ROLES.map(
  (r) => r.code
)

export const ROLE_LABELS: Record<RoleCode, string> = {
  admin: "Admin",
  marketing: "Marketing",
  placement: "Teknik",
  claim: "Klaim",
  finance: "Finance",
  accounting: "Accounting",
  direksi: "Direksi",
  policy_admin: "Policy Admin",
  report_full: "Report Lengkap",
}

export function isValidRoleCode(code: string): code is RoleCode {
  return (ALLOWED_ROLE_CODES as readonly string[]).includes(code)
}

/** Validate role codes from client payloads to prevent privilege escalation. */
export function validateRoleCodes(
  roles: unknown
): { valid: true; roles: RoleCode[] } | { valid: false; error: string } {
  if (!Array.isArray(roles) || roles.length === 0) {
    return { valid: false, error: "Setidaknya satu role wajib dipilih." }
  }

  const cleanRoles: RoleCode[] = []
  for (const item of roles) {
    if (typeof item !== "string" || !isValidRoleCode(item)) {
      return { valid: false, error: `Role tidak valid: ${String(item)}` }
    }
    if (!cleanRoles.includes(item)) {
      cleanRoles.push(item)
    }
  }

  return { valid: true, roles: cleanRoles }
}

export type AccessLevel = "kelola" | "lihat" | "tidak"

/** Mapping single-letter aliases untuk matriks hak akses. */
const K = "kelola" as const
const L = "lihat" as const
const T = "tidak" as const

/**
 * Urutan kolom pada ACCESS_MATRIX, mengikuti Sheet Hak Akses LCH. Report Lengkap (Agus,
 * 22 Desember 2026) hanya membuka report, supaya bisa ditambahkan ke role mana pun.
 */
const COLUMNS = [
  "admin",
  "marketing",
  "placement",
  "claim",
  "finance",
  "accounting",
  "direksi",
  "policy_admin",
  "report_full",
] as const satisfies readonly RoleCode[]

/** Matriks hak akses per menu dari Sheet Hak Akses LCH; subrute ikut awalan terpanjang. */
export const ACCESS_MATRIX: Record<string, readonly AccessLevel[]> = {
  // Kolom: Admin, Marketing, Placement, Claim, Finance, Accounting, Direksi, Policy Admin,
  // Report Lengkap
  "/": [K, L, L, L, L, L, L, L, L],
  "/marketing": [K, K, K, L, T, T, L, L, T],
  "/placement": [K, L, K, L, L, L, L, L, T],
  "/placement/master-clauses": [K, T, T, T, T, T, T, T, T],
  "/policies": [K, L, K, L, L, L, L, K, T],
  "/claims": [K, L, K, K, L, L, L, T, T],
  "/finance/notes": [K, L, L, L, K, L, L, T, T],
  "/finance/payments": [K, L, L, L, K, K, L, T, T],
  "/finance/receivables": [K, L, L, L, K, K, L, T, T],
  "/accounting/journal": [K, T, T, T, K, K, L, T, T],
  "/accounting/statements": [K, T, T, T, L, K, L, T, T],
  "/master-data": [K, T, T, T, T, T, T, T, T],
  // Lihat sudah mencakup filter, print, dan export karena tanpa aksi ubah (10 November 2026).
  // Bagian Klaim diatur `canSeeReportClaims`. Finance dan Accounting Lihat sejak 2 Desember 2026
  // supaya bisa mengambil Rekap Produksi.
  "/reports": [K, L, K, L, L, L, L, T, L],
  // Menu Report (MoM review Phase 1, 17 November 2026): setiap report di dalamnya mengikuti
  // menu sumber datanya (lib/report-catalog.ts); Rekap Produksi mengikuti Report Operational.
  // Kelompok Finance & Accounting diatur `canSeeReportFinance`, dan Excel lengkap Rekap Produksi
  // diatur `canDownloadFullRecap`.
  "/report-excel": [K, L, K, L, L, L, L, T, L],
  "/users": [K, T, T, T, T, T, L, T, T],

  // Menu audit trail dan pengaturan dibatasi Admin karena berdampak lintas modul.
  "/audit-trail": [K, T, T, T, T, T, T, T, T],
  "/settings": [K, T, T, T, T, T, T, T, T],
}

/** Public routes accessible without authentication. */
export const PUBLIC_ROUTES = ["/login"]

/** Halaman yang boleh dibuka siapa pun yang sudah login. */
const ALWAYS_ALLOWED = ["/change-password"]

const RANK: Record<AccessLevel, number> = { tidak: 0, lihat: 1, kelola: 2 }

/** Baris matriks yang paling cocok untuk sebuah path. Prefix terpanjang menang. */
function matchRow(path: string): readonly AccessLevel[] | null {
  let best: readonly AccessLevel[] | null = null
  let bestLength = -1

  for (const [prefix, row] of Object.entries(ACCESS_MATRIX)) {
    const hit =
      prefix === "/"
        ? path === "/"
        : path === prefix || path.startsWith(`${prefix}/`)
    if (hit && prefix.length > bestLength) {
      best = row
      bestLength = prefix.length
    }
  }

  return best
}

/**
 * Tingkat akses tertinggi pengguna untuk sebuah path. Pengguna berperan ganda (misalnya Harry di
 * Marketing dan Teknik) mendapat akses paling longgar di antara role-rolenya.
 */
export function accessLevel(
  roles: string | string[] | undefined,
  path: string
): AccessLevel {
  if (ALWAYS_ALLOWED.some((p) => path === p || path.startsWith(`${p}/`))) {
    return "kelola"
  }

  if (!roles) return "tidak"
  const roleList = Array.isArray(roles) ? roles : [roles]
  if (roleList.length === 0) return "tidak"

  const row = matchRow(path)
  // Path yang belum terdaftar di matriks hanya terbuka untuk Admin, supaya
  // halaman baru tidak otomatis bisa dibuka semua orang.
  if (!row) return roleList.includes("admin") ? "kelola" : "tidak"

  let best: AccessLevel = "tidak"
  for (const role of roleList) {
    const column = COLUMNS.indexOf(role as (typeof COLUMNS)[number])
    if (column === -1) continue
    const level = row[column]
    if (RANK[level] > RANK[best]) best = level
  }

  return best
}

/** Menunya tampil dan halamannya boleh dibuka. */
export function canAccess(
  roles: string | string[] | undefined,
  path: string
): boolean {
  return accessLevel(roles, path) !== "tidak"
}

/** Boleh menambah, mengubah, menghapus, dan release di halaman ini. */
export function canManage(
  roles: string | string[] | undefined,
  path: string
): boolean {
  return accessLevel(roles, path) === "kelola"
}

/**
 * Role yang melihat bagian Klaim di Report Operational; Teknik hanya produksi dan polis
 * (permintaan LCH, 4 November 2026). Peran ganda mengikuti role paling longgar.
 */
const REPORT_CLAIM_ROLES: readonly RoleCode[] = [
  "admin",
  "marketing",
  "claim",
  "direksi",
  "report_full",
]

/**
 * Role yang melihat kelompok Finance & Accounting di menu Report: Reserve Basis, Laporan MOM,
 * dan Produksi OJK (18 Desember 2026). Peran ganda mengikuti role paling longgar.
 */
const REPORT_FINANCE_ROLES: readonly RoleCode[] = [
  "admin",
  "finance",
  "accounting",
  "direksi",
  "report_full",
]

/**
 * Role yang boleh mengunduh Rekap Produksi dalam Excel format lengkap (Agus, 22 Desember 2026).
 * Role lain, termasuk Admin, hanya mendapat PDF-nya.
 */
const FULL_RECAP_ROLES: readonly RoleCode[] = ["report_full"]

function hasAnyRole(
  roles: string | string[] | undefined,
  allowed: readonly RoleCode[]
): boolean {
  if (!roles) return false
  const roleList = Array.isArray(roles) ? roles : [roles]
  return roleList.some((role) => (allowed as readonly string[]).includes(role))
}

export function canSeeReportClaims(
  roles: string | string[] | undefined
): boolean {
  return hasAnyRole(roles, REPORT_CLAIM_ROLES)
}

export function canSeeReportFinance(
  roles: string | string[] | undefined
): boolean {
  return hasAnyRole(roles, REPORT_FINANCE_ROLES)
}

export function canDownloadFullRecap(
  roles: string | string[] | undefined
): boolean {
  return hasAnyRole(roles, FULL_RECAP_ROLES)
}
