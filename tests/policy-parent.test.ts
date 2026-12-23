import assert from "node:assert/strict"
import test from "node:test"

import {
  parentPolicyIssue,
  parentPolicyLabel,
  parentPolicyNote,
  storedPreviousPolicyNo,
  unlinkedParentNo,
} from "../lib/policy-parent"

test("label polis rujukan sesuai tipe polis", () => {
  assert.equal(parentPolicyLabel("Renewal"), "Polis Sebelumnya")
  assert.equal(parentPolicyLabel("Endorsement"), "Polis yang Di-endorse")
  assert.equal(parentPolicyLabel("Cancellation"), "Polis yang Dibatalkan")
})

test("renewal cukup dengan nomor polis sebelumnya bila polisnya belum ada di sistem", () => {
  assert.equal(parentPolicyIssue({ type: "Baru", parentPolicyId: null }), null)
  assert.equal(parentPolicyIssue({ type: "Renewal", parentPolicyId: "p1" }), null)
  assert.equal(parentPolicyIssue({ type: "Renewal", parentPolicyId: null, previousPolicyNo: "PAR/2025/JKT/0871" }), null)
  assert.match(parentPolicyIssue({ type: "Renewal", parentPolicyId: null, previousPolicyNo: "  " }) ?? "", /isi nomornya/)
  // Endorsement dan pembatalan tetap harus memilih polisnya.
  assert.equal(
    parentPolicyIssue({ type: "Endorsement", parentPolicyId: null, previousPolicyNo: "X" }),
    "Polis yang Di-endorse wajib dipilih"
  )
  assert.equal(parentPolicyIssue({ type: "Cancellation", parentPolicyId: null }), "Polis yang Dibatalkan wajib dipilih")
})

test("perubahan dari upload dengan no. polis induk sebagai teks tetap bisa diedit", () => {
  const change = { type: "Endorsement", parentPolicyId: null, previousPolicyNo: "PAR/2025/1" } as const
  assert.equal(parentPolicyIssue(change, true), null)
  assert.equal(parentPolicyIssue({ ...change, type: "Deklarasi" }, true), null)
  assert.equal(parentPolicyIssue({ ...change, previousPolicyNo: null }, true), "Polis yang Di-endorse wajib dipilih")
  assert.equal(unlinkedParentNo(change), "PAR/2025/1")
  assert.equal(unlinkedParentNo({ ...change, parentPolicyId: "p1" }), null)
  // Nomor di renewal adalah polis tahun lalu, bukan induk.
  assert.equal(unlinkedParentNo({ ...change, type: "Renewal" }), null)
})

test("nomor polis rujukan disimpan sebagai teks hanya bila polisnya tidak ditautkan", () => {
  assert.equal(storedPreviousPolicyNo({ type: "Renewal", parentPolicyId: null, previousPolicyNo: " PAR/2025/1 " }), "PAR/2025/1")
  assert.equal(storedPreviousPolicyNo({ type: "Renewal", parentPolicyId: "p1", previousPolicyNo: "PAR/2025/1" }), null)
  assert.equal(storedPreviousPolicyNo({ type: "Endorsement", parentPolicyId: null, previousPolicyNo: "PAR/2025/1" }), "PAR/2025/1")
  assert.equal(storedPreviousPolicyNo({ type: "Endorsement", parentPolicyId: "p1", previousPolicyNo: "PAR/2025/1" }), null)
  assert.equal(storedPreviousPolicyNo({ type: "Baru", parentPolicyId: null, previousPolicyNo: "PAR/2025/1" }), null)
  assert.equal(storedPreviousPolicyNo({ type: "Renewal", parentPolicyId: null, previousPolicyNo: "" }), null)
})

test("keterangan polis rujukan di daftar polis", () => {
  assert.equal(parentPolicyNote({ type: "Renewal", parentPolicyNo: null, previousPolicyNo: "PAR/2025/1" }), "renewal dari PAR/2025/1")
  assert.equal(parentPolicyNote({ type: "Renewal", parentPolicyNo: "PAR/2025/2", previousPolicyNo: null }), "renewal dari PAR/2025/2")
  assert.equal(parentPolicyNote({ type: "Endorsement", parentPolicyNo: "PAR/2026/3" }), "endorsement PAR/2026/3")
  assert.equal(parentPolicyNote({ type: "Cancellation", parentPolicyNo: "PAR/2026/3" }), "pembatalan PAR/2026/3")
  assert.equal(parentPolicyNote({ type: "Baru", parentPolicyNo: null }), null)
})

test("deklarasi wajib menunjuk polis MOP", () => {
  assert.equal(parentPolicyLabel("Deklarasi"), "Polis MOP")
  assert.equal(parentPolicyIssue({ type: "Deklarasi", parentPolicyId: null }), "Polis MOP wajib dipilih")
  assert.equal(parentPolicyIssue({ type: "Deklarasi", parentPolicyId: "mop" }), null)
  assert.equal(
    parentPolicyNote({ type: "Deklarasi", parentPolicyNo: "007/LCH-PLCMT/CI-MOP/XI/2026" }),
    "deklarasi 007/LCH-PLCMT/CI-MOP/XI/2026"
  )
})
