import assert from "node:assert/strict"
import test from "node:test"

import {
  closedMonthText,
  cutoffDate,
  earliestOpenMonth,
  isMonthClosed,
  parseProductionMonth,
  productionMonthFor,
  productionMonthLabel,
} from "../lib/production-cutoff"

test("cut off: produksi bulan N bisa direvisi sampai tanggal 5 bulan berikutnya", () => {
  assert.equal(cutoffDate("2026-11"), "2026-12-05")
  assert.equal(cutoffDate("2026-12"), "2027-01-05")
  assert.equal(isMonthClosed("2026-11", "2026-12-04"), false)
  assert.equal(isMonthClosed("2026-11", "2026-12-05"), false)
  assert.equal(isMonthClosed("2026-11", "2026-12-06"), true)
  assert.equal(isMonthClosed("2026-12", "2026-12-06"), false)
  assert.equal(closedMonthText("2026-11"), "Bulan produksi November 2026 sudah ditutup (cut off 5 Desember 2026)")
})

test("bulan terbuka paling awal: bulan lalu sampai tanggal 5, sesudahnya bulan berjalan", () => {
  assert.equal(earliestOpenMonth("2026-12-01"), "2026-11")
  assert.equal(earliestOpenMonth("2026-12-05"), "2026-11")
  assert.equal(earliestOpenMonth("2026-12-06"), "2026-12")
  assert.equal(earliestOpenMonth("2027-01-03"), "2026-12")
  assert.equal(earliestOpenMonth("2027-01-31"), "2027-01")
})

test("bulan produksi polis: bulan mulai, atau bulan terbuka paling awal kalau sudah ditutup", () => {
  // Dicatat tepat waktu.
  assert.equal(productionMonthFor("2026-11-20", "2026-12-04"), "2026-11")
  // Dicatat sesudah cut off November: masuk Desember.
  assert.equal(productionMonthFor("2026-11-20", "2026-12-06"), "2026-12")
  // Polis lama yang baru dicatat masuk bulan terbuka paling awal.
  assert.equal(productionMonthFor("2025-07-31", "2026-12-04"), "2026-11")
  // Polis yang mulai bulan depan tetap di bulan mulainya.
  assert.equal(productionMonthFor("2027-02-01", "2026-12-10"), "2027-02")
  // Pergantian tahun.
  assert.equal(productionMonthFor("2026-12-28", "2027-01-05"), "2026-12")
  assert.equal(productionMonthFor("2026-12-28", "2027-01-06"), "2027-01")
  assert.equal(productionMonthLabel("2027-01"), "Januari 2027")
})

test("kolom year's dan bulan prod LCH: kosong keduanya otomatis, selain itu harus lengkap", () => {
  assert.deepEqual(parseProductionMonth("", ""), { month: null })
  assert.deepEqual(parseProductionMonth("2026", "1"), { month: "2026-01" })
  assert.deepEqual(parseProductionMonth(" 2026 ", "12"), { month: "2026-12" })
  const half = parseProductionMonth("2026", "")
  assert.ok("error" in half && /bersamaan/.test(half.error))
  for (const [y, m] of [
    ["2026", "13"],
    ["2026", "0"],
    ["26", "1"],
    ["2026", "Jan"],
    ["2026", "1.5"],
  ]) {
    const r = parseProductionMonth(y, m)
    assert.ok("error" in r, `${y}-${m} harus ditolak`)
  }
})
