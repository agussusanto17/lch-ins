"use server"

import { revalidatePath } from "next/cache"
import { unstable_rethrow } from "next/navigation"
import { z } from "zod"

import { CLAIM_STATUSES } from "@/lib/data/reference"
import type { ClaimStatus } from "@/lib/data/types"
import {
  createClaim,
  deleteClaim,
  updateClaim,
  updateClaimStatus,
  unlockSettledClaim,
  listClaimDocuments,
  toggleClaimDocument,
  updateClaimDocument,
  addClaimDocument,
  attachClaimDocumentFile,
  deleteClaimDocument,
  listClaimFollowups,
  addClaimFollowup,
  deleteClaimFollowup,
  getClaimPolicyInfo,
  searchClaimPolicies,
  type ClaimPolicyInfo,
  type ClaimPolicyOption,
  type ClaimInput,
  type ClaimRecord,
  type ClaimDocumentRecord,
  type ClaimFollowupRecord,
} from "@/lib/server/claims"
import { getPolicyRoster, type PolicyRoster } from "@/lib/server/policies"
import { requireAccess, requireManage } from "@/lib/server/session"
import { discardOwnedUpload } from "@/lib/server/stored-files"

export interface ActionResponse<T = unknown> {
  ok: boolean
  data?: T
  error?: string
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD")
const isoDateNullable = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD")
  .nullable()
  .optional()

const claimInputSchema = z.object({
  claimNo: z.string().trim().optional(),
  policyId: z.string().min(1, "Polis wajib dipilih"),
  adjusterId: z.string().nullable().optional(),
  adjuster: z.string().optional(),
  lossDate: isoDate,
  reportedDate: isoDateNullable,
  documentCompleteDate: isoDateNullable,
  spkDate: isoDateNullable,
  lodDate: isoDateNullable,
  location: z.string().optional().default(""),
  lossDescription: z.string().trim().min(1, "Deskripsi kerugian wajib diisi"),
  assetDescription: z.string().optional().default(""),
  currencyCode: z.string().trim().min(1, "Mata uang wajib diisi"),
  estimatedLoss: z.coerce.number().nonnegative("Estimasi kerugian tidak boleh negatif"),
  claimedAmount: z.coerce.number().nonnegative("Nilai klaim tidak boleh negatif"),
  paidAmount: z.coerce.number().nonnegative("Nilai dibayar tidak boleh negatif"),
  deductibleAmount: z.coerce.number().nonnegative("Deductible tidak boleh negatif").optional().default(0),
  adjustmentAmount: z.coerce.number().nonnegative("Adjustment asuransi tidak boleh negatif").optional().default(0),
  salvageAmount: z.coerce.number().nonnegative("Nilai salvage tidak boleh negatif").optional().default(0),
  adjusterFeeAmount: z.coerce.number().nonnegative("Adjuster fee tidak boleh negatif").optional().default(0),
  status: z.enum(CLAIM_STATUSES as [ClaimStatus, ...ClaimStatus[]]).optional(),
  // Tahapan dari Master Data; server mencocokkan nama atau kodenya.
  stage: z.string().trim().min(1).max(100).optional(),
  notes: z.string().optional().default(""),
  participantId: z.uuid("Peserta tidak valid").nullable().optional(),
  paBenefitId: z.uuid("Jenis manfaat tidak valid").nullable().optional(),
  // Tanggal bayar klaim per asuransi polis, kunci id asuransi (Agus, 20 November 2026).
  insurerPaidDates: z.record(z.uuid("Asuransi tidak valid"), isoDate.nullable()).optional(),
})

/** Pilihan polis untuk klaim baru, dicari sambil mengetik. */
export async function searchClaimPoliciesAction(
  query: string
): Promise<ActionResponse<{ policies: ClaimPolicyOption[]; more: boolean }>> {
  try {
    await requireManage("/claims")
    const text = z.string().max(200).safeParse(query)
    if (!text.success) return { ok: false, error: "Pencarian polis tidak valid" }
    return { ok: true, data: await searchClaimPolicies(text.data) }
  } catch (err) {
    unstable_rethrow(err)
    return { ok: false, error: err instanceof Error ? err.message : "Gagal mencari polis" }
  }
}

/** Peserta dan limit manfaat polis untuk klaim PA grup. */
export async function getClaimRosterAction(
  policyId: string
): Promise<ActionResponse<PolicyRoster>> {
  try {
    await requireAccess("/claims")
    return { ok: true, data: await getPolicyRoster(policyId) }
  } catch (err) {
    unstable_rethrow(err)
    return { ok: false, error: err instanceof Error ? err.message : "Gagal memuat peserta polis" }
  }
}

/** Status premi, deductible, dan file polis untuk form dan detail klaim. */
export async function getClaimPolicyInfoAction(
  policyId: string
): Promise<ActionResponse<ClaimPolicyInfo>> {
  try {
    await requireAccess("/claims")
    if (!z.uuid().safeParse(policyId).success) {
      return { ok: false, error: "Polis tidak valid" }
    }
    const info = await getClaimPolicyInfo(policyId)
    if (!info) return { ok: false, error: "Polis tidak ditemukan" }
    return { ok: true, data: info }
  } catch (err) {
    unstable_rethrow(err)
    return { ok: false, error: err instanceof Error ? err.message : "Gagal memuat info polis" }
  }
}

export async function createClaimAction(
  rawInput: ClaimInput
): Promise<ActionResponse<ClaimRecord>> {
  try {
    const session = await requireManage("/claims")
    const parsed = claimInputSchema.safeParse(rawInput)

    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return { ok: false, error: issue?.message ?? "Data input klaim tidak valid" }
    }

    const record = await createClaim(parsed.data, session.id)
    revalidatePath("/claims")
    revalidatePath("/reports")
    revalidatePath("/", "layout")
    return { ok: true, data: record }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal menambahkan data klaim"
    return { ok: false, error: message }
  }
}

export async function updateClaimAction(
  id: string,
  rawInput: ClaimInput
): Promise<ActionResponse<ClaimRecord>> {
  try {
    const session = await requireManage("/claims")
    const parsed = claimInputSchema.safeParse(rawInput)

    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return { ok: false, error: issue?.message ?? "Data input klaim tidak valid" }
    }

    const record = await updateClaim(id, parsed.data, session.id)
    revalidatePath("/claims")
    revalidatePath("/reports")
    revalidatePath("/", "layout")
    return { ok: true, data: record }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal memperbarui data klaim"
    return { ok: false, error: message }
  }
}

export async function updateClaimStatusAction(
  id: string,
  status: ClaimStatus
): Promise<ActionResponse<ClaimRecord>> {
  try {
    const session = await requireManage("/claims")
    const record = await updateClaimStatus(id, status, session.id)
    revalidatePath("/claims")
    revalidatePath("/reports")
    revalidatePath("/", "layout")
    return { ok: true, data: record }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal mengubah status klaim"
    return { ok: false, error: message }
  }
}

const unlockSchema = z.object({
  status: z.enum(CLAIM_STATUSES as [ClaimStatus, ...ClaimStatus[]]),
  reason: z
    .string()
    .trim()
    .min(1, "Alasan membuka kunci wajib diisi")
    .max(1000, "Alasan maksimal 1000 karakter"),
})

/**
 * Buka kunci klaim Settled (MoM review Phase 1, poin 9): hanya Admin, dengan alasan yang
 * tercatat di Audit Trail.
 */
export async function unlockSettledClaimAction(
  id: string,
  input: { status: ClaimStatus; reason: string }
): Promise<ActionResponse<ClaimRecord>> {
  try {
    const session = await requireManage("/claims")
    if (!session.roles.includes("admin") && session.roleCode !== "admin") {
      return { ok: false, error: "Hanya Admin yang bisa membuka kunci klaim Settled." }
    }
    const parsed = unlockSchema.safeParse(input)
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Data tidak valid" }
    }
    const record = await unlockSettledClaim(id, parsed.data, session.id)
    revalidatePath("/claims")
    revalidatePath("/reports")
    revalidatePath("/", "layout")
    return { ok: true, data: record }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal membuka kunci klaim"
    return { ok: false, error: message }
  }
}

export async function deleteClaimAction(id: string): Promise<ActionResponse<void>> {
  try {
    const session = await requireManage("/claims")
    await deleteClaim(id, session.id)
    revalidatePath("/claims")
    revalidatePath("/reports")
    revalidatePath("/", "layout")
    return { ok: true }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal menghapus klaim"
    return { ok: false, error: message }
  }
}

export async function listClaimDocumentsAction(
  claimId: string
): Promise<ActionResponse<ClaimDocumentRecord[]>> {
  try {
    await requireAccess("/claims")
    const docs = await listClaimDocuments(claimId)
    return { ok: true, data: docs }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal memuat dokumen klaim"
    return { ok: false, error: message }
  }
}

export async function toggleClaimDocumentAction(
  documentId: string,
  isReceived: boolean,
  receivedDate?: string | null
): Promise<ActionResponse<ClaimDocumentRecord>> {
  try {
    const session = await requireManage("/claims")
    const doc = await toggleClaimDocument(documentId, isReceived, receivedDate, session.id)
    revalidatePath("/claims")
    revalidatePath("/")
    return { ok: true, data: doc }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal mengubah status penerimaan berkas"
    return { ok: false, error: message }
  }
}

export async function updateClaimDocumentAction(
  documentId: string,
  input: {
    notes?: string | null
    receivedDate?: string | null
  }
): Promise<ActionResponse<ClaimDocumentRecord>> {
  try {
    const session = await requireManage("/claims")
    // File paths only change through uploadClaimDocumentFileAction, which checks ownership.
    const doc = await updateClaimDocument(
      documentId,
      { notes: input.notes, receivedDate: input.receivedDate },
      session.id
    )
    revalidatePath("/claims")
    return { ok: true, data: doc }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal memperbarui informasi berkas klaim"
    return { ok: false, error: message }
  }
}

export async function uploadClaimDocumentFileAction(
  documentId: string,
  fileId: string
): Promise<ActionResponse<ClaimDocumentRecord>> {
  let userId: string | null = null
  try {
    const session = await requireManage("/claims")
    userId = session.id
    const doc = await attachClaimDocumentFile(documentId, fileId, session.id)
    revalidatePath("/claims")
    return { ok: true, data: doc }
  } catch (err) {
    unstable_rethrow(err)
    if (userId) await discardOwnedUpload(fileId, "claim_document", userId).catch(() => undefined)
    const message = err instanceof Error ? err.message : "Gagal mengunggah berkas klaim"
    return { ok: false, error: message }
  }
}

export async function addClaimDocumentAction(
  claimId: string,
  input: {
    name: string
    isRequired?: boolean
    notes?: string | null
  }
): Promise<ActionResponse<ClaimDocumentRecord>> {
  try {
    const session = await requireManage("/claims")
    if (!input.name || !input.name.trim()) {
      return { ok: false, error: "Nama dokumen wajib diisi" }
    }
    const doc = await addClaimDocument(claimId, input, session.id)
    revalidatePath("/claims")
    return { ok: true, data: doc }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal menambahkan dokumen klaim"
    return { ok: false, error: message }
  }
}

export async function deleteClaimDocumentAction(
  documentId: string
): Promise<ActionResponse<void>> {
  try {
    const session = await requireManage("/claims")
    await deleteClaimDocument(documentId, session.id)
    revalidatePath("/claims")
    return { ok: true }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal menghapus berkas klaim"
    return { ok: false, error: message }
  }
}

export async function listClaimFollowupsAction(
  claimId: string
): Promise<ActionResponse<ClaimFollowupRecord[]>> {
  try {
    await requireAccess("/claims")
    const list = await listClaimFollowups(claimId)
    return { ok: true, data: list }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal memuat catatan follow-up klaim"
    return { ok: false, error: message }
  }
}

export async function addClaimFollowupAction(
  claimId: string,
  input: {
    followupDate: string
    note: string
  }
): Promise<ActionResponse<ClaimFollowupRecord>> {
  try {
    const session = await requireManage("/claims")
    if (!input.note || !input.note.trim()) {
      return { ok: false, error: "Catatan tindak lanjut wajib diisi" }
    }
    const item = await addClaimFollowup(claimId, input, session.id)
    revalidatePath("/claims")
    return { ok: true, data: item }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal menyimpan catatan follow-up klaim"
    return { ok: false, error: message }
  }
}

export async function deleteClaimFollowupAction(
  followupId: string
): Promise<ActionResponse<void>> {
  try {
    const session = await requireManage("/claims")
    await deleteClaimFollowup(followupId, session.id)
    revalidatePath("/claims")
    return { ok: true }
  } catch (err) {
    unstable_rethrow(err)
    const message = err instanceof Error ? err.message : "Gagal menghapus tindak lanjut klaim"
    return { ok: false, error: message }
  }
}

