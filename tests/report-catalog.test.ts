import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"

import { canAccess } from "../lib/access"
import {
  defaultReportPeriod,
  REPORTS,
  reportPdfHref,
  reportPeriodError,
  visibleReports,
} from "../lib/report-catalog"

test("report tampil dalam kelompok Produksi, Klaim, Finance & Accounting, dan Marketing", () => {
  const all = visibleReports(() => true, ["admin"])
  assert.deepEqual(
    all.map((g) => [g.division, g.reports.map((r) => r.id)]),
    [
      ["Produksi", ["rekap-produksi", "rekap-produksi-v2"]],
      ["Klaim", ["statistik-klaim", "loss-ratio-asuransi", "loss-ratio-akun"]],
      ["Finance & Accounting", ["reserve-basis", "laporan-mom", "produksi-ojk"]],
      ["Marketing", ["form-accrual-marketing"]],
    ]
  )
  assert.deepEqual(visibleReports((path) => path !== "/reports", ["admin"]), [])
})

test("report klaim hanya untuk role yang melihat bagian Klaim di Report Operational", () => {
  const ids = (roles: string[]) =>
    visibleReports(() => true, roles).flatMap((g) => g.reports.map((r) => r.id))
  for (const role of ["admin", "marketing", "claim", "direksi"]) {
    assert.ok(ids([role]).includes("statistik-klaim"), role)
    assert.ok(ids([role]).includes("loss-ratio-akun"), role)
  }
  // Loss ratio memuat nilai klaim, jadi ikut aturan report klaim.
  assert.deepEqual(ids(["placement"]), [
    "rekap-produksi",
    "rekap-produksi-v2",
    "form-accrual-marketing",
  ])
})

test("kelompok Finance & Accounting tampil untuk Admin, Finance, Accounting, dan Direksi", () => {
  const divisions = (...roles: string[]) =>
    visibleReports((path) => canAccess(roles, path), roles).map((g) => g.division)
  const semua = ["Produksi", "Klaim", "Finance & Accounting", "Marketing"]
  assert.deepEqual(divisions("admin"), semua)
  assert.deepEqual(divisions("direksi"), semua)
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
    // Halaman cetaknya ada, dan hak aksesnya sama dengan unduhan Excel.
    const page = join(import.meta.dirname, "..", "app/(print)", report.pdfPath!, "page.tsx")
    assert.ok(existsSync(page), page)
    assert.ok(report.pdfPath!.startsWith(`${report.access}/`), report.id)
  }
})
