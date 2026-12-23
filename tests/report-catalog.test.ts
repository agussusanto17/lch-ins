import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"

import { ALLOWED_ROLE_CODES, canAccess } from "../lib/access"
import {
  defaultReportPeriod,
  fileSlug,
  recapDataDenied,
  recapFileName,
  reportForRoles,
  REPORTS,
  reportPdfHref,
  reportPeriodError,
  visibleReports,
} from "../lib/report-catalog"

test("report tampil dalam kelompok Produksi, Klaim, Finance & Accounting, dan Marketing", () => {
  const all = visibleReports(() => true, ["report_full"])
  assert.deepEqual(
    all.map((g) => [g.division, g.reports.map((r) => r.id)]),
    [
      ["Produksi", ["rekap-produksi", "rekap-produksi-v2"]],
      ["Klaim", ["statistik-klaim", "loss-ratio-asuransi", "loss-ratio-akun"]],
      ["Finance & Accounting", ["reserve-basis", "laporan-mom", "produksi-ojk"]],
      ["Marketing", ["form-accrual-marketing"]],
    ]
  )
  assert.deepEqual(visibleReports((path) => path !== "/reports", ["report_full"]), [])
})

test("Rekap Produksi: Report Lengkap melihat dua report dengan Excel, role lain hanya PDF", () => {
  const produksi = (...roles: string[]) =>
    visibleReports((path) => canAccess(roles, path), roles).find((g) => g.division === "Produksi")
      ?.reports ?? []
  for (const roles of [["report_full"], ["admin", "report_full"], ["placement", "report_full"]]) {
    assert.deepEqual(
      produksi(...roles).map((r) => [r.id, r.title, Boolean(r.printOnly)]),
      [
        ["rekap-produksi", "Rekap Produksi", false],
        ["rekap-produksi-v2", "Rekap Produksi Versi 2", false],
      ],
      roles.join("+")
    )
  }
  const others = ALLOWED_ROLE_CODES.filter((r) => r !== "report_full" && r !== "policy_admin")
  for (const roles of [...others.map((r) => [r]), [...others]]) {
    const reports = produksi(...roles)
    assert.deepEqual(
      reports.map((r) => [r.id, r.title, r.printOnly, r.pdfPath]),
      [["rekap-produksi-v2", "Rekap Produksi", true, "/reports/print/rekap-produksi-v2"]],
      roles.join("+")
    )
    // Keterangannya berdiri sendiri: tidak menyebut Excel, sheet, atau versi yang tidak terlihat.
    assert.doesNotMatch(reports[0].description, /excel|sheet|versi|seperti rekap/i)
  }
  assert.deepEqual(produksi("policy_admin"), [])
})

test("PDF Rekap Produksi: nama report mengikuti role yang membuka", () => {
  const v2 = REPORTS.find((r) => r.id === "rekap-produksi-v2")!
  assert.equal(reportForRoles(v2, ["admin"])?.title, "Rekap Produksi")
  assert.equal(reportForRoles(v2, ["admin", "report_full"])?.title, "Rekap Produksi Versi 2")
  // Report dengan tampilan khusus PDF harus punya halaman PDF.
  for (const report of REPORTS.filter((r) => r.pdfView)) assert.ok(report.pdfPath, report.id)
})

test("data rekap produksi hanya untuk report yang menyusun Excel darinya", () => {
  const denied = (id: string | undefined, ...roles: string[]) =>
    recapDataDenied(REPORTS.find((r) => r.id === id), roles)
  for (const id of ["rekap-produksi", "rekap-produksi-v2"]) {
    assert.equal(denied(id, "report_full"), null, id)
    assert.equal(denied(id, "marketing", "report_full"), null, id)
    for (const role of ALLOWED_ROLE_CODES.filter((r) => r !== "report_full")) {
      assert.match(denied(id, role) ?? "", /tidak bisa mengunduh Excel/, `${id} ${role}`)
    }
  }
  for (const id of ["reserve-basis", "laporan-mom", "produksi-ojk"]) {
    for (const role of ["admin", "finance", "accounting", "direksi", "report_full"]) {
      assert.equal(denied(id, role), null, `${id} ${role}`)
    }
    for (const role of ["marketing", "placement", "claim", "policy_admin"]) {
      assert.match(denied(id, role) ?? "", /Finance & Accounting/, `${id} ${role}`)
    }
  }
  // Id lain atau kosong tidak boleh jadi jalan memutar ke data lengkapnya, untuk role mana pun.
  const other = ["statistik-klaim", "loss-ratio-asuransi", "form-accrual-marketing", "ngawur", undefined]
  for (const id of other) {
    assert.match(denied(id, "admin") ?? "", /tidak dikenal/, String(id))
    assert.match(denied(id, "report_full") ?? "", /tidak dikenal/, String(id))
  }
})

test("report klaim hanya untuk role yang melihat bagian Klaim di Report Operational", () => {
  const ids = (roles: string[]) =>
    visibleReports(() => true, roles).flatMap((g) => g.reports.map((r) => r.id))
  for (const role of ["admin", "marketing", "claim", "direksi"]) {
    assert.ok(ids([role]).includes("statistik-klaim"), role)
    assert.ok(ids([role]).includes("loss-ratio-akun"), role)
  }
  // Loss ratio memuat nilai klaim, jadi ikut aturan report klaim.
  assert.deepEqual(ids(["placement"]), ["rekap-produksi-v2", "form-accrual-marketing"])
})

test("kelompok Finance & Accounting tampil untuk Admin, Finance, Accounting, dan Direksi", () => {
  const divisions = (...roles: string[]) =>
    visibleReports((path) => canAccess(roles, path), roles).map((g) => g.division)
  const semua = ["Produksi", "Klaim", "Finance & Accounting", "Marketing"]
  assert.deepEqual(divisions("admin"), semua)
  assert.deepEqual(divisions("direksi"), semua)
  assert.deepEqual(divisions("report_full"), semua)
  // Peran ganda: Admin saja sudah cukup, tanpa tambahan Finance dan Accounting.
  assert.deepEqual(divisions("marketing", "placement", "admin"), semua)
  // Finance dan Accounting tidak melihat data klaim.
  assert.deepEqual(divisions("finance"), ["Produksi", "Finance & Accounting", "Marketing"])
  assert.deepEqual(divisions("accounting"), ["Produksi", "Finance & Accounting", "Marketing"])
  // Form accrual diajukan Marketing, jadi tidak dibatasi ke role Finance & Accounting.
  assert.deepEqual(divisions("marketing"), ["Produksi", "Klaim", "Marketing"])
  assert.deepEqual(divisions("claim"), ["Produksi", "Klaim", "Marketing"])
  assert.deepEqual(divisions("placement"), ["Produksi", "Marketing"])
  assert.deepEqual(divisions("policy_admin"), [])
})

test("setiap report punya menu hak akses", () => {
  for (const report of REPORTS) assert.match(report.access, /^\//)
})

test("periode awal adalah bulan berjalan", () => {
  assert.deepEqual(defaultReportPeriod("2026-11-18"), { start: "2026-11-01", end: "2026-11-30" })
  assert.deepEqual(defaultReportPeriod("2028-02-10"), { start: "2028-02-01", end: "2028-02-29" })
})

test("Laporan MOM: 1 Januari sampai akhir bulan berjalan", () => {
  assert.deepEqual(defaultReportPeriod("2026-11-23", "ytd"), {
    start: "2026-01-01",
    end: "2026-11-30",
  })
  assert.deepEqual(defaultReportPeriod("2028-02-10", "ytd"), {
    start: "2028-01-01",
    end: "2028-02-29",
  })
})

test("periode report pembanding tahunan wajib dalam satu tahun", () => {
  assert.equal(reportPeriodError("2026-01-01", "2026-11-30", { sameYear: true }), null)
  assert.match(
    reportPeriodError("2025-12-01", "2026-01-31", { sameYear: true }) ?? "",
    /tahun yang sama/
  )
  assert.equal(reportPeriodError("2025-12-01", "2026-01-31"), null)
  assert.ok(REPORTS.find((r) => r.id === "laporan-mom")?.sameYear)
})

test("periode wajib lengkap dan berurutan", () => {
  assert.equal(reportPeriodError("2026-11-01", "2026-11-30"), null)
  assert.equal(reportPeriodError("2026-11-01", "2026-11-01"), null)
  assert.equal(reportPeriodError("", "2026-11-30"), "Isi tanggal mulai dan tanggal akhir.")
  assert.equal(
    reportPeriodError("2026-12-01", "2026-11-30"),
    "Tanggal mulai tidak boleh setelah tanggal akhir."
  )
})

test("Rekap Produksi Versi 2 dan Form Accrual bisa dibuka sebagai PDF; report lain hanya Excel", () => {
  assert.deepEqual(
    REPORTS.filter((r) => r.pdfPath).map((r) => r.id),
    ["rekap-produksi-v2", "form-accrual-marketing"]
  )
  // Form accrual tanpa Excel: dialog langsung membuka halaman cetaknya.
  assert.deepEqual(
    REPORTS.filter((r) => r.printOnly).map((r) => r.id),
    ["form-accrual-marketing"]
  )
  assert.deepEqual(
    REPORTS.filter((r) => r.word).map((r) => r.id),
    ["form-accrual-marketing"]
  )
  const form = REPORTS.find((r) => r.id === "form-accrual-marketing")!
  assert.equal(
    reportPdfHref(form, "2026-11-01", "2026-11-30"),
    "/reports/print/form-accrual-marketing?start=2026-11-01&end=2026-11-30"
  )
  const v2 = REPORTS.find((r) => r.id === "rekap-produksi-v2")!
  assert.equal(
    reportPdfHref(v2, "2026-01-01", "2026-12-31"),
    "/reports/print/rekap-produksi-v2?start=2026-01-01&end=2026-12-31"
  )
  assert.equal(reportPdfHref(REPORTS[0], "2026-01-01", "2026-12-31"), null)
  for (const report of REPORTS.filter((r) => r.pdfPath)) {
    // Halaman cetaknya ada, dan alamatnya ikut hak akses menu report.
    const page = join(import.meta.dirname, "..", "app/(print)", report.pdfPath!, "page.tsx")
    assert.ok(existsSync(page), page)
    assert.ok(report.pdfPath!.startsWith(`${report.access}/`), report.id)
  }
})

test("Rekap Produksi bisa per akun di Excel dan PDF; semua akun bila akunnya kosong", () => {
  const withAccount = (...roles: string[]) =>
    visibleReports((path) => canAccess(roles, path), roles)
      .flatMap((g) => g.reports)
      .filter((r) => r.params?.includes("recapAccount"))
      .map((r) => [r.id, Boolean(r.printOnly)])
  assert.deepEqual(withAccount("report_full"), [
    ["rekap-produksi", false],
    ["rekap-produksi-v2", false],
  ])
  // Role lain memilih akun untuk PDF-nya, tanpa Excel.
  for (const role of ["admin", "marketing", "placement", "claim", "finance", "accounting", "direksi"]) {
    assert.deepEqual(withAccount(role), [["rekap-produksi-v2", true]], role)
  }
  // Akun Loss Ratio tetap wajib dan memakai daftar akunnya sendiri.
  assert.deepEqual(REPORTS.find((r) => r.id === "loss-ratio-akun")?.params, ["account"])

  const v2 = REPORTS.find((r) => r.id === "rekap-produksi-v2")!
  const href = reportPdfHref(v2, "2026-01-01", "2026-12-31", "GRUP D'ALFA & CO")!
  assert.equal(new URL(href, "http://localhost").searchParams.get("account"), "GRUP D'ALFA & CO")
  for (const account of [null, undefined, ""]) {
    assert.equal(
      reportPdfHref(v2, "2026-01-01", "2026-12-31", account),
      "/reports/print/rekap-produksi-v2?start=2026-01-01&end=2026-12-31"
    )
  }
})

test("nama file Rekap Produksi menyebut akunnya bila hanya satu akun", () => {
  const period = { start: "2026-11-01", end: "2026-11-30" }
  assert.equal(recapFileName("rekap-produksi", period), "rekap-produksi-2026-11-01-sd-2026-11-30")
  assert.equal(
    recapFileName("rekap-produksi-v2", { ...period, account: "GRUP D'ALFA" }),
    "rekap-produksi-v2-grup-d-alfa-2026-11-01-sd-2026-11-30"
  )
  assert.equal(fileSlug("···"), "akun")
})
