import assert from "node:assert/strict"
import test from "node:test"

import {
  customRange,
  parseReportFilter,
  periodSlug,
  rangeDays,
  reportFilterQuery,
  reportRange,
  type ReportFilter,
} from "../lib/report-range"

test("rentang tanggal bebas: satu tahun, tiga bulan, dan beberapa bulan", () => {
  assert.deepEqual(customRange("2025-01-01", "2025-12-31", "2026-11-13"), {
    start: "2025-01-01",
    end: "2025-12-31",
    label: "01 Jan 2025 s/d 31 Des 2025",
  })
  assert.equal(rangeDays(customRange("2025-01-01", "2025-12-31", "2026-11-13")), 365)
  assert.equal(rangeDays(customRange("2026-01-01", "2026-03-31", "2026-11-13")), 90)
  assert.equal(rangeDays(customRange("2025-11-01", "2026-02-28", "2026-11-13")), 120)
  assert.equal(rangeDays(customRange("2026-11-13", "2026-11-13", "2026-11-13")), 1)
})

test("isian tertukar dibalik, isian kosong memakai tanggal lain", () => {
  assert.deepEqual(
    [customRange("2026-03-31", "2026-01-01", "x").start, customRange("2026-03-31", "2026-01-01", "x").end],
    ["2026-01-01", "2026-03-31"]
  )
  const onlyFrom = customRange("2026-02-01", "", "2026-11-13")
  assert.deepEqual([onlyFrom.start, onlyFrom.end], ["2026-02-01", "2026-02-01"])
  const empty = customRange("", "", "2026-11-13")
  assert.deepEqual([empty.start, empty.end], ["2026-11-13", "2026-11-13"])
})

/** Periode Report Operational di URL, dihitung server (23 Desember 2026). */
const TODAY = "2026-12-23"
const parse = (query: string) =>
  parseReportFilter(Object.fromEntries(new URLSearchParams(query)), TODAY)

test("tanpa isian URL, report memakai tahun berjalan", () => {
  const filter = parse("")
  assert.deepEqual(filter, { period: "yearly", month: "2026-12", from: "", to: "", page: 1, pageSize: 10 })
  assert.deepEqual(reportRange(filter, TODAY), { start: "2026-01-01", end: "2026-12-31", label: "Tahun 2026" })
  assert.equal(periodSlug(filter, reportRange(filter, TODAY)), "yearly-2026-12")
  assert.equal(reportFilterQuery(filter, TODAY), "")
})

test("periode bulanan, kuartalan, dan rentang tanggal dari URL", () => {
  const range = (query: string) => {
    const { start, end, label } = reportRange(parse(query), TODAY)
    return [start, end, label]
  }
  assert.deepEqual(range("period=monthly&month=2026-02"), ["2026-02-01", "2026-02-28", "Februari 2026"])
  assert.deepEqual(range("period=quarterly&month=2026-05"), ["2026-04-01", "2026-06-30", "Kuartal 2 2026"])
  const custom = parse("period=custom&from=2026-03-31&to=2026-01-01")
  // Tanggal tertukar dibalik, juga di nama file export.
  assert.equal(periodSlug(custom, reportRange(custom, TODAY)), "2026-01-01-sd-2026-03-31")
})

test("isian URL yang tidak sah kembali ke bawaannya", () => {
  // Bulan acuan hanya 12 bulan terakhir, sama dengan pilihannya.
  assert.equal(parse("period=monthly&month=2025-12").month, "2026-12")
  assert.equal(parse("period=monthly&month=2026-01").month, "2026-01")
  const broken = parse("period=mingguan&from=2026-02-30&to=31/12/2026&page=0&size=9")
  assert.deepEqual(broken, parse(""))
})

test("filter report ditulis ke URL dan dibaca kembali sama", () => {
  const cases: ReportFilter[] = [
    { period: "monthly", month: "2026-03", from: "", to: "", page: 2, pageSize: 25 },
    { period: "custom", month: "2026-12", from: "2026-01-01", to: "2026-03-31", page: 1, pageSize: 10 },
    { period: "custom", month: "2026-12", from: "2026-01-01", to: "", page: 1, pageSize: 100 },
  ]
  for (const filter of cases) assert.deepEqual(parse(reportFilterQuery(filter, TODAY)), filter)
  // Tanggal rentang tidak ikut terbawa ke periode lain.
  assert.equal(
    reportFilterQuery({ ...cases[1], period: "quarterly" }, TODAY),
    "period=quarterly"
  )
})
