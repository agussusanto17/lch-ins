import assert from "node:assert/strict"
import test from "node:test"

import {
  ALL_CREATED,
  createdPeriodItems,
  createdPeriodText,
  inCreatedPeriod,
} from "../lib/created-period"
import { wibDate } from "../lib/date"

/** Filter bulan dan tahun dibuat di Policy Database (Agus, 3 Desember 2026). */

test("pilihan hanya bulan yang ada datanya, terbaru dulu, dengan pilihan setahun", () => {
  const items = createdPeriodItems(["2026-11-17", "2026-12-02", "2025-12-30", "2026-12-01", undefined, null])
  assert.deepEqual(
    items.map((i) => [i.label, i.value]),
    [
      ["Semua bulan dibuat", ALL_CREATED],
      ["Tahun 2026", "2026"],
      ["Desember 2026", "2026-12"],
      ["November 2026", "2026-11"],
      ["Tahun 2025", "2025"],
      ["Desember 2025", "2025-12"],
    ]
  )
  assert.deepEqual(createdPeriodItems([]), [{ label: "Semua bulan dibuat", value: ALL_CREATED }])
})

test("saring per bulan, per tahun, atau semua; data tanpa tanggal hanya ikut Semua", () => {
  assert.equal(inCreatedPeriod("2026-12-02", "2026-12"), true)
  assert.equal(inCreatedPeriod("2026-12-02", "2026-11"), false)
  assert.equal(inCreatedPeriod("2026-12-02", "2026"), true)
  // Desember tahun lain tidak ikut.
  assert.equal(inCreatedPeriod("2025-12-30", "2026-12"), false)
  assert.equal(inCreatedPeriod(undefined, ALL_CREATED), true)
  assert.equal(inCreatedPeriod(undefined, "2026"), false)
})

test("tombol filter menulis Dibuat, supaya tidak terbaca periode polis", () => {
  assert.equal(createdPeriodText(ALL_CREATED), "Semua bulan dibuat")
  assert.equal(createdPeriodText("2026-12"), "Dibuat Des 2026")
  assert.equal(createdPeriodText("2026"), "Dibuat 2026")
})

test("tanggal dibuat dihitung di WIB, bukan UTC", () => {
  // 1 Desember 2026 00.30 WIB masih 30 November di UTC.
  assert.equal(wibDate(new Date("2026-11-30T17:30:00Z")), "2026-12-01")
  assert.equal(wibDate(new Date("2026-11-30T16:59:59Z")), "2026-11-30")
  // 1 Januari 2027 dini hari WIB pindah tahun.
  assert.equal(wibDate(new Date("2026-12-31T17:00:00Z")), "2027-01-01")
})
