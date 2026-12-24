import assert from "node:assert/strict"
import test from "node:test"

import {
  EMPTY_POLICY_FILTER,
  escapeLike,
  parsePolicyFilter,
  policyFilterHref,
  policyFilterQuery,
  splitPolicyLabel,
  type PolicyFilter,
} from "../lib/policy-filter"

/** Filter Policy Database di URL, dihitung server (23 Desember 2026). */

const parse = (query: string) => parsePolicyFilter(Object.fromEntries(new URLSearchParams(query)))

test("filter ditulis ke URL dan dibaca kembali sama; nilai bawaan tidak ditulis", () => {
  const filter: PolicyFilter = {
    search: "PAR/2026 & Co 100%",
    cob: "Marine Cargo",
    status: "Expiring",
    file: "missing",
    created: "2026-12",
    tab: "Deklarasi",
    page: 3,
    pageSize: 50,
  }
  assert.deepEqual(parse(policyFilterQuery(filter)), filter)
  assert.equal(policyFilterQuery(EMPTY_POLICY_FILTER), "")
  assert.equal(policyFilterHref(EMPTY_POLICY_FILTER), "/policies")
  assert.equal(policyFilterHref({ ...EMPTY_POLICY_FILTER, created: "2026" }), "/policies?created=2026")
})

test("nilai URL yang tidak dikenal kembali ke bawaannya", () => {
  assert.deepEqual(
    parse("status=Lunas&file=ada&created=2026-13&type=Polis&page=-2&size=7"),
    EMPTY_POLICY_FILTER
  )
  assert.equal(parse("page=abc").page, 1)
  assert.equal(parse("page=2.9").page, 2)
  assert.equal(parse("size=100").pageSize, 100)
  // Kunci yang ditulis dua kali memakai yang pertama.
  assert.equal(parsePolicyFilter({ q: ["PAR/1", "PAR/2"] }).search, "PAR/1")
  // Teks yang sangat panjang dipotong, di URL maupun saat dibaca.
  const long = "x".repeat(500)
  assert.equal(parse(`q=${long}`).search.length, 200)
  assert.equal(policyFilterQuery({ ...EMPTY_POLICY_FILTER, search: long }).length, "q=".length + 200)
})

test("persen dan garis bawah di pencarian dicari apa adanya", () => {
  assert.equal(escapeLike("PAR_01"), "PAR\\_01")
  assert.equal(escapeLike("100%"), "100\\%")
  assert.equal(escapeLike("A\\B"), "A\\\\B")
  assert.equal(escapeLike("PAR/2026-01"), "PAR/2026-01")
})

test("teks pilihan polis yang disunting dipisah jadi nomor dan nama", () => {
  assert.deepEqual(splitPolicyLabel("PAR/01 — PT Contoh Jaya (1 endorsement)"), {
    policyNo: "PAR/01",
    insuredName: "PT Contoh Jaya",
  })
  assert.deepEqual(splitPolicyLabel("PAR/01 · PT Contoh"), { policyNo: "PAR/01", insuredName: "PT Contoh" })
  // Namanya sudah dihapus: tinggal nomornya yang dicari.
  assert.deepEqual(splitPolicyLabel("PAR/01 — "), { policyNo: "PAR/01", insuredName: "" })
  // Tanda hubung biasa bagian dari nomor atau nama.
  assert.deepEqual(splitPolicyLabel(" PAR-01 - contoh "), { policyNo: "PAR-01 - contoh", insuredName: null })
})
