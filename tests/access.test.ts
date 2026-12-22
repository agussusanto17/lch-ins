import assert from "node:assert/strict"
import test from "node:test"

import { NAV_GROUPS } from "../components/layout/nav-items"
import { userRoleBadgeVariants } from "../components/users/user-role-badge"
import {
  ACCESS_MATRIX,
  accessLevel,
  canAccess,
  canDownloadFullRecap,
  canManage,
  canSeeReportClaims,
  canSeeReportFinance,
  CANONICAL_ROLES,
  isValidRoleCode,
  validateRoleCodes,
} from "../lib/access"

const adminOnlyPaths = [
  "/master-data",
  "/master-data/cob",
  "/master-data/tariff-ojk",
  "/placement/master-clauses",
]

const nonAdminRoles = [
  "marketing",
  "placement",
  "claim",
  "finance",
  "accounting",
  "direksi",
  "policy_admin",
  "report_full",
]

test("only admin can access Master Data and Master Clauses", () => {
  for (const path of adminOnlyPaths) {
    assert.equal(canAccess(["admin"], path), true, `${path} should allow admin`)
    for (const role of nonAdminRoles) {
      assert.equal(
        canAccess([role], path),
        false,
        `${path} should deny ${role}`
      )
    }
  }
})

test("ACCESS_MATRIX restricts master menus to admin and opens reports read-only to the other roles except policy admin", () => {
  const adminOnly = [
    "kelola",
    "tidak",
    "tidak",
    "tidak",
    "tidak",
    "tidak",
    "tidak",
    "tidak",
    "tidak",
  ]
  for (const path of ["/master-data", "/placement/master-clauses"]) {
    assert.deepEqual(ACCESS_MATRIX[path], adminOnly)
  }
  // Report Operational dan menu Report sama (Finance dan Accounting Lihat sejak 2 Desember 2026).
  for (const path of ["/reports", "/report-excel"]) {
    assert.deepEqual(ACCESS_MATRIX[path], [
      "kelola", // admin
      "lihat", // marketing
      "kelola", // placement
      "lihat", // claim
      "lihat", // finance
      "lihat", // accounting
      "lihat", // direksi
      "tidak", // policy_admin
      "lihat", // report_full
    ])
  }
})

test("placement can manage the reports menu", () => {
  assert.equal(canAccess(["placement"], "/reports"), true)
  assert.equal(canAccess(["placement"], "/reports/export"), true)
})

test("marketing, claim, finance, accounting, and direksi can view the reports but not manage them", () => {
  for (const path of ["/reports", "/report-excel"]) {
    for (const role of ["marketing", "claim", "finance", "accounting", "direksi"]) {
      assert.equal(canAccess([role], path), true, `${role} should open ${path}`)
      assert.equal(canManage([role], path), false, `${role} should not manage ${path}`)
    }
    assert.equal(canAccess(["policy_admin"], path), false, `policy_admin should not open ${path}`)
  }
  // Finance dan Accounting tidak termasuk role yang melihat data klaim di report.
  assert.equal(canSeeReportClaims(["finance"]), false)
  assert.equal(canSeeReportClaims(["accounting"]), false)
})

test("Report Operational hides claims only from placement without a claim-visible role", () => {
  assert.equal(canSeeReportClaims(["placement"]), false)
  assert.equal(canSeeReportClaims(["marketing", "placement"]), true)
  assert.equal(canSeeReportClaims(["admin", "placement"]), true)
  for (const role of ["admin", "marketing", "claim", "direksi"]) {
    assert.equal(canSeeReportClaims([role]), true, `${role} should see claims`)
  }
  assert.equal(canSeeReportClaims(undefined), false)
  assert.equal(canSeeReportClaims([]), false)
})

test("kelompok Finance & Accounting di menu Report hanya untuk admin, finance, accounting, dan direksi", () => {
  for (const role of ["admin", "finance", "accounting", "direksi"]) {
    assert.equal(canSeeReportFinance([role]), true, `${role} should see finance reports`)
  }
  for (const role of ["marketing", "placement", "claim", "policy_admin"]) {
    assert.equal(canSeeReportFinance([role]), false, `${role} should not see finance reports`)
  }
  // Peran ganda: Admin saja sudah cukup, tanpa tambahan Finance dan Accounting.
  assert.equal(canSeeReportFinance(["marketing", "placement", "admin"]), true)
  assert.equal(canSeeReportFinance(undefined), false)
  assert.equal(canSeeReportFinance([]), false)
})

test("Report Lengkap hanya membuka Dashboard dan kedua menu report, tanpa Kelola", () => {
  assert.deepEqual(validateRoleCodes(["report_full"]), { valid: true, roles: ["report_full"] })
  const open = Object.keys(ACCESS_MATRIX).filter((path) => canAccess(["report_full"], path))
  assert.deepEqual(open, ["/", "/reports", "/report-excel"])
  for (const path of open) assert.equal(accessLevel(["report_full"], path), "lihat", path)
  assert.deepEqual(
    NAV_GROUPS.flatMap((g) => g.items)
      .filter((item) => canAccess(["report_full"], item.href))
      .map((item) => item.title),
    ["Dashboard", "Report", "Report Operational"]
  )
  // Seperti Admin di menu Report: bagian Klaim dan Finance & Accounting ikut terlihat.
  assert.equal(canSeeReportClaims(["report_full"]), true)
  assert.equal(canSeeReportFinance(["report_full"]), true)
})

test("Report Lengkap bisa digabung dengan role lain tanpa mengurangi akses role itu", () => {
  for (const { code } of CANONICAL_ROLES) {
    for (const path of Object.keys(ACCESS_MATRIX)) {
      const alone = accessLevel([code], path)
      const combined = accessLevel([code, "report_full"], path)
      if (alone !== "tidak") assert.equal(combined, alone, `${code} ${path}`)
      // Menu yang baru terbuka hanya kedua menu report.
      else if (combined !== "tidak") assert.match(path, /^\/report(s|-excel)$/, `${code} ${path}`)
    }
  }
})

test("Excel lengkap Rekap Produksi hanya untuk Report Lengkap, Admin pun tidak", () => {
  for (const { code } of CANONICAL_ROLES) {
    assert.equal(canDownloadFullRecap([code]), code === "report_full", code)
  }
  const others = CANONICAL_ROLES.map((r) => r.code).filter((code) => code !== "report_full")
  assert.equal(canDownloadFullRecap(others), false)
  assert.equal(canDownloadFullRecap(["admin", "report_full"]), true)
  assert.equal(canDownloadFullRecap(undefined), false)
  assert.equal(canDownloadFullRecap([]), false)
})

test("setiap role punya warna badge sendiri", () => {
  const fallback = userRoleBadgeVariants({ roleVariant: "fallback" })
  const classes = CANONICAL_ROLES.map((r) => userRoleBadgeVariants({ roleVariant: r.code }))
  assert.equal(new Set([...classes, fallback]).size, CANONICAL_ROLES.length + 1)
})

test("policy_admin is a valid canonical role", () => {
  assert.equal(isValidRoleCode("policy_admin"), true)
  assert.deepEqual(validateRoleCodes(["policy_admin"]), {
    valid: true,
    roles: ["policy_admin"],
  })
})

test("policy_admin has view-only access to Marketing and Placement", () => {
  for (const path of ["/marketing", "/placement"]) {
    assert.equal(canAccess(["policy_admin"], path), true, `${path} should be accessible`)
    assert.equal(canManage(["policy_admin"], path), false, `${path} should not be manageable`)
  }
})

test("policy_admin has CRUD access to Policy Database", () => {
  assert.equal(canAccess(["policy_admin"], "/policies"), true)
  assert.equal(canManage(["policy_admin"], "/policies"), true)
})

test("policy_admin cannot access other restricted modules", () => {
  const deniedPaths = [
    "/claims",
    "/finance",
    "/finance/notes",
    "/finance/payments",
    "/finance/receivables",
    "/accounting",
    "/accounting/journal",
    "/accounting/statements",
    "/master-data",
    "/placement/master-clauses",
    "/reports",
    "/report-excel",
    "/users",
    "/audit-trail",
    "/settings",
  ]
  for (const path of deniedPaths) {
    assert.equal(canAccess(["policy_admin"], path), false, `${path} should be denied`)
  }
})

test("policy_admin subpath resolution respects longest prefix matching", () => {
  // Subpaths under /placement inherit view-only except master-clauses
  assert.equal(canAccess(["policy_admin"], "/placement/slips"), true)
  assert.equal(canManage(["policy_admin"], "/placement/slips"), false)
  assert.equal(canAccess(["policy_admin"], "/placement/cover-notes"), true)
  assert.equal(canManage(["policy_admin"], "/placement/cover-notes"), false)

  // Master clauses has its own stricter row (admin only)
  assert.equal(canAccess(["policy_admin"], "/placement/master-clauses"), false)
  assert.equal(canAccess(["policy_admin"], "/placement/master-clauses/new"), false)

  // Subpaths under /policies inherit kelola
  assert.equal(canAccess(["policy_admin"], "/policies/new"), true)
  assert.equal(canManage(["policy_admin"], "/policies/new"), true)
  assert.equal(canAccess(["policy_admin"], "/policies/123"), true)
  assert.equal(canManage(["policy_admin"], "/policies/123"), true)
})

test("multi-role composition with policy_admin applies least restrictive level", () => {
  // policy_admin (view-only) + marketing (kelola) -> kelola on marketing, kelola on policies
  const combined = ["policy_admin", "marketing"]
  assert.equal(canManage(combined, "/marketing"), true)
  assert.equal(canManage(combined, "/policies"), true)
  // Both roles are denied on accounting
  assert.equal(canAccess(combined, "/accounting/journal"), false)
})

test("policy_admin sidebar navigation filtering displays only permitted groups and items", () => {
  const allowedGroups = NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => canAccess(["policy_admin"], item.href)),
  })).filter((group) => group.items.length > 0)

  assert.deepEqual(
    allowedGroups.map((g) => g.label),
    ["Ringkasan", "Operasional"]
  )

  const operationalTitles = allowedGroups
    .find((g) => g.label === "Operasional")
    ?.items.map((i) => i.title)
  assert.deepEqual(operationalTitles, ["Marketing", "Placement", "Policy Database"])
})

test("policy_admin role badge variant produces appropriate styling tokens", () => {
  const classes = userRoleBadgeVariants({ roleVariant: "policy_admin" })
  assert.ok(classes.includes("bg-indigo-500/10"))
  assert.ok(classes.includes("text-indigo-700"))
  assert.ok(classes.includes("dark:text-indigo-300"))
})



