"use client"

import * as React from "react"
import { TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import * as z from "zod"

import {
  createClaimAction,
  getClaimRosterAction,
  searchClaimPoliciesAction,
  updateClaimAction,
} from "@/app/(app)/claims/actions"
import {
  ClaimPolicyInfoPanel,
  useClaimPolicyInfo,
} from "@/components/claims/claim-policy-info"
import { LossRatioPanel } from "@/components/claims/loss-ratio-panel"
import { FormDrawer } from "@/components/shared/form-drawer"
import {
  AsyncSearchSelect,
  NumberField,
  SearchSelect,
  SelectInput,
  TextField,
  type Option,
} from "@/components/shared/form-fields"
import { FieldGroup, FieldSeparator } from "@/components/ui/field"
import {
  LOD_PAYMENT_DAYS,
  lodPaymentDueDate,
  payingInsurers,
  paymentSpeed,
  paymentSpeedText,
} from "@/lib/claim-detail"
import { claimPolicyLabel } from "@/lib/claim-policy-files"
import {
  CLAIM_STAGES,
  type Claim,
  type ClaimStage,
  type ClaimStatus,
} from "@/lib/data"
import { dateShort, money, num } from "@/lib/format"
import {
  paBenefitLimitText,
  paClaimWarnings,
  type PaBenefitLimits,
} from "@/lib/pa-benefits"
import {
  participantActiveOn,
  type PolicyParticipant,
} from "@/lib/policy-participants"
import type {
  ClaimFormOptions,
  ClaimInput,
  ClaimPolicyOption,
  ClaimRecord,
} from "@/lib/server/claims"
import { useFormOptions } from "@/components/shared/form-options-provider"
import {
  CLAIM_STATUS_CODES,
  dynamicLookupItems,
  fixedLookupItems,
} from "@/lib/form-options"
import { store } from "@/lib/store"
import { requiredText, validate, type FieldErrors } from "@/lib/validation"

type Draft = Omit<Claim, "id" | "claimNo"> & {
  id: string | null
  claimNo: string
  /** Tanggal bayar klaim per asuransi polis, kunci id asuransi. */
  insurerPaidDates: Record<string, string | null>
}

/** Tanggal bayar yang sudah tercatat, kunci id asuransi. */
function paidDatesOf(insurers: Claim["insurers"]): Draft["insurerPaidDates"] {
  return Object.fromEntries(
    (insurers ?? []).flatMap((i) => (i.insurerId && i.paidDate ? [[i.insurerId, i.paidDate]] : []))
  )
}

const EMPTY: Draft = {
  id: null,
  claimNo: "",
  insurerPaidDates: {},
  policyId: null,
  policyNo: "",
  insuredName: "",
  insurer: "",
  cob: "Property",
  currency: "IDR",
  lossDate: "",
  reportedDate: null,
  documentCompleteDate: null,
  spkDate: null,
  lodDate: null,
  location: "",
  lossDescription: "",
  assetDescription: "",
  estimatedLoss: 0,
  claimedAmount: 0,
  paidAmount: 0,
  deductibleAmount: 0,
  adjustmentAmount: 0,
  salvageAmount: 0,
  adjusterFeeAmount: 0,
  adjuster: "",
  status: "Outstanding",
  stage: "Tunggu Dokumen",
  notes: "",
  participantId: null,
  participantName: "",
  paBenefitId: null,
  paBenefitName: "",
}

/** Label pilihan peserta: nama, lalu identitas, level, dan lokasi kerja. */
function participantLabel(p: PolicyParticipant) {
  const details = [p.idNumber, p.level, p.workLocation].filter(Boolean)
  return details.length ? `${p.name} — ${details.join(" · ")}` : p.name
}

interface PolicyItem extends Option {
  policy: ClaimPolicyOption
}

const policyItem = (policy: ClaimPolicyOption): PolicyItem => ({
  value: policy.id,
  label: claimPolicyLabel(policy),
  policy,
})

async function searchPolicies(query: string) {
  const res = await searchClaimPoliciesAction(query)
  if (!res.ok || !res.data) throw new Error(res.error)
  return { items: res.data.policies.map(policyItem), more: res.data.more }
}

const dateOrEmpty = z.string().nullable()

const schema = z
  .object({
    policyId: z
      .string({ error: "Polis wajib dipilih" })
      .min(1, "Polis wajib dipilih"),
    lossDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal kejadian wajib diisi"),
    reportedDate: dateOrEmpty,
    documentCompleteDate: dateOrEmpty,
    spkDate: dateOrEmpty,
    lodDate: dateOrEmpty.optional(),
    lossDescription: requiredText("Deskripsi kerugian"),
    estimatedLoss: z.number().nonnegative("Tidak boleh negatif"),
    claimedAmount: z.number().nonnegative("Tidak boleh negatif"),
    paidAmount: z.number().nonnegative("Tidak boleh negatif"),
    deductibleAmount: z.number().nonnegative("Tidak boleh negatif").optional(),
    adjustmentAmount: z.number().nonnegative("Tidak boleh negatif").optional(),
    salvageAmount: z.number().nonnegative("Tidak boleh negatif").optional(),
    adjusterFeeAmount: z.number().nonnegative("Tidak boleh negatif").optional(),
  })
  .refine(
    (d) => !d.reportedDate || d.reportedDate >= d.lossDate,
    {
      message: "Tanggal lapor tidak boleh mendahului tanggal kejadian",
      path: ["reportedDate"],
    }
  )
  .refine(
    (d) =>
      !d.documentCompleteDate ||
      !d.reportedDate ||
      d.documentCompleteDate >= d.reportedDate,
    {
      message: "Dokumen lengkap tidak boleh mendahului tanggal lapor",
      path: ["documentCompleteDate"],
    }
  )
  .refine(
    (d) =>
      !d.spkDate ||
      !d.documentCompleteDate ||
      d.spkDate >= d.documentCompleteDate,
    {
      message: "SPK/SPGR tidak boleh mendahului dokumen lengkap",
      path: ["spkDate"],
    }
  )
  .refine((d) => !d.lodDate || d.lodDate >= d.lossDate, {
    message: "Tanggal LOD tidak boleh mendahului tanggal kejadian",
    path: ["lodDate"],
  })

export interface ClaimFormProps {
  claim?: Claim | ClaimRecord | null
  open?: boolean
  onOpenChange?: (open: boolean) => void
  formOptions: ClaimFormOptions
  onSaved?: (savedClaim: ClaimRecord) => void
}

export function ClaimForm({
  claim,
  open,
  onOpenChange,
  formOptions,
  onSaved,
}: ClaimFormProps) {
  const [draft, setDraft] = React.useState<Draft>(() =>
    claim
      ? { ...claim, id: claim.id, insurerPaidDates: paidDatesOf(claim.insurers) }
      : { ...EMPTY }
  )
  const [errors, setErrors] = React.useState<FieldErrors>({})
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))

  // Status dan tahapan klaim dari Master Data.
  const masterOptions = useFormOptions()
  const [policy, setPolicy] = React.useState<ClaimPolicyOption | null>(
    () => formOptions.policies.find((p) => p.id === claim?.policyId) ?? null
  )
  // Asuransi polis untuk tanggal bayar per asuransi (Agus, 20 November 2026).
  const payers = payingInsurers(policy?.insurers).filter((i) => i.insurerId)
  // Status premi dan deductible polis yang dipilih (meeting LCH, 10 November 2026).
  const { info: policyInfo, loading: policyInfoLoading } = useClaimPolicyInfo(
    policy?.id
  )

  // Peserta PA grup: dimuat per polis karena satu polis bisa ribuan peserta.
  const usesRoster = policy?.cob === "General Accident"
  const [roster, setRoster] = React.useState<{
    policyId: string
    list: PolicyParticipant[]
    limits: PaBenefitLimits
  } | null>(null)
  const isNew = !draft.id
  React.useEffect(() => {
    const policyId = draft.policyId
    if (!policyId || !usesRoster) return
    let active = true
    getClaimRosterAction(policyId).then((res) => {
      if (!active) return
      const list = res.ok ? (res.data?.participants ?? []) : []
      if (!res.ok)
        toast.error("Gagal memuat peserta polis", { description: res.error })
      setRoster({ policyId, list, limits: res.data?.benefitLimits ?? {} })
      // PA perorangan: satu-satunya peserta langsung terpilih.
      if (isNew && list.length === 1) {
        setDraft((d) =>
          d.policyId === policyId && !d.participantId
            ? { ...d, participantId: list[0].id, participantName: list[0].name }
            : d
        )
      }
    })
    return () => {
      active = false
    }
  }, [draft.policyId, usesRoster, isNew])

  const rosterList =
    usesRoster && roster?.policyId === draft.policyId ? roster.list : null
  const rosterLoading = usesRoster && rosterList === null
  const needsParticipant = (rosterList?.length ?? 0) > 0
  const selectedParticipant =
    rosterList?.find((p) => p.id === draft.participantId) ?? null
  const participantCandidates = (rosterList ?? []).filter((p) =>
    draft.lossDate ? participantActiveOn(p, draft.lossDate) : p.endDate == null
  )
  const participantItems = [
    ...participantCandidates,
    ...(selectedParticipant &&
    !participantCandidates.includes(selectedParticipant)
      ? [selectedParticipant]
      : []),
  ].map((p) => ({ label: participantLabel(p), value: p.id }))
  const participantInactive =
    selectedParticipant != null &&
    /^\d{4}-\d{2}-\d{2}$/.test(draft.lossDate) &&
    !participantActiveOn(selectedParticipant, draft.lossDate)

  // Jenis manfaat dan limitnya untuk peringatan nilai klaim (Harry, 7 November 2026).
  const benefits = formOptions.paBenefits
  const selectedBenefit = benefits.find((b) => b.id === draft.paBenefitId) ?? null
  const benefitItems = [
    ...benefits.map((b) => ({ label: b.name, value: b.id })),
    // Jenis manfaat yang sudah dinonaktifkan tetap tampil di klaim lamanya.
    ...(draft.paBenefitId && !selectedBenefit
      ? [{ label: draft.paBenefitName || "Jenis manfaat lama", value: draft.paBenefitId }]
      : []),
  ]
  const limitPct =
    selectedBenefit && roster?.policyId === draft.policyId
      ? (roster.limits[selectedBenefit.code] ?? null)
      : null
  const claimWarnings = selectedParticipant
    ? paClaimWarnings(draft, {
        sumInsured: selectedParticipant.sumInsured,
        limitPct,
        benefitName: selectedBenefit?.name ?? null,
      })
    : []

  const adjusterOptions = formOptions.adjusters.map((a) => a.name)
  const adjusterItems =
    draft.adjuster && !adjusterOptions.includes(draft.adjuster)
      ? [draft.adjuster, ...adjusterOptions]
      : adjusterOptions

  function pickPolicy(p: ClaimPolicyOption | null) {
    setPolicy(p)
    set(
      p
        ? {
            policyId: p.id,
            policyNo: p.policyNo,
            insuredName: p.insuredName,
            insurer: p.insurer,
            cob: p.cob,
            currency: p.currency,
            location: draft.location || "",
            participantId: null,
            participantName: "",
            paBenefitId: null,
            paBenefitName: "",
            insurerPaidDates: {},
          }
        : {
            policyId: null,
            policyNo: "",
            insuredName: "",
            insurer: "",
            participantId: null,
            participantName: "",
            paBenefitId: null,
            paBenefitName: "",
            insurerPaidDates: {},
          }
    )
  }

  const paidDateKey = (insurerId: string) => `insurerPaidDate:${insurerId}`
  function setPaidDate(insurerId: string, value: string) {
    setDraft((d) => ({
      ...d,
      insurerPaidDates: { ...d.insurerPaidDates, [insurerId]: value || null },
    }))
  }
  /** Keterangan di bawah tanggal bayar: kecepatan bayar sejak LOD. */
  function paidDateHint(paidDate: string | null | undefined) {
    const speed = paymentSpeed(draft.lodDate, paidDate)
    if (speed) return paymentSpeedText(speed)
    return paidDate ? "Isi Tanggal LOD ke Asuransi untuk menghitung kecepatan bayar." : undefined
  }

  async function submit() {
    const result = validate(schema, draft)
    const errs = { ...result.errors }
    if (needsParticipant && !draft.participantId) {
      errs.participantId = "Pilih peserta yang mengalami kejadian"
    } else if (participantInactive) {
      errs.participantId = "Peserta ini tidak dijamin pada tanggal kejadian"
    }
    if (needsParticipant && !draft.paBenefitId) {
      errs.paBenefitId = "Pilih jenis manfaat klaim"
    }
    let paidDateInvalid = false
    for (const i of payers) {
      const paidDate = draft.insurerPaidDates[i.insurerId!]
      if (paidDate && draft.lossDate && paidDate < draft.lossDate) {
        errs[paidDateKey(i.insurerId!)] = "Tanggal bayar tidak boleh mendahului tanggal kejadian"
        paidDateInvalid = true
      }
    }
    setErrors(errs)
    if (!result.ok || errs.participantId || errs.paBenefitId || paidDateInvalid) return false

    const matchedAdjuster = formOptions.adjusters.find(
      (a) => a.name.toLowerCase() === draft.adjuster?.toLowerCase()
    )

    const payload: ClaimInput = {
      policyId: draft.policyId!,
      claimNo: draft.claimNo || undefined,
      adjusterId: matchedAdjuster?.id ?? null,
      adjuster: draft.adjuster || undefined,
      lossDate: draft.lossDate,
      reportedDate: draft.reportedDate || null,
      documentCompleteDate: draft.documentCompleteDate || null,
      spkDate: draft.spkDate || null,
      lodDate: draft.lodDate || null,
      location: draft.location || "",
      lossDescription: draft.lossDescription || "",
      assetDescription: draft.assetDescription || "",
      currencyCode: draft.currency || "IDR",
      estimatedLoss: draft.estimatedLoss || 0,
      claimedAmount: draft.claimedAmount || 0,
      paidAmount: draft.paidAmount || 0,
      deductibleAmount: draft.deductibleAmount || 0,
      adjustmentAmount: draft.adjustmentAmount || 0,
      salvageAmount: draft.salvageAmount || 0,
      adjusterFeeAmount: draft.adjusterFeeAmount || 0,
      status: draft.status,
      stage: draft.stage,
      notes: draft.notes || "",
      // Daftar yang sudah termuat dan kosong berarti polis tanpa peserta.
      participantId:
        rosterList && !rosterList.length ? null : (draft.participantId ?? null),
      paBenefitId:
        rosterList && !rosterList.length ? null : (draft.paBenefitId ?? null),
      // Semua asuransi polis dikirim; yang kosong berarti belum dibayar.
      insurerPaidDates: Object.fromEntries(
        payers.map((i) => [i.insurerId!, draft.insurerPaidDates[i.insurerId!] || null])
      ),
    }

    if (draft.id) {
      const res = await updateClaimAction(draft.id, payload)
      if (!res.ok || !res.data) {
        toast.error(res.error ?? "Gagal memperbarui data klaim")
        return false
      }
      store.upsert("claims", res.data)
      onSaved?.(res.data)
      toast.success("Klaim berhasil diperbarui", {
        description: `${res.data.claimNo} · ${res.data.insuredName}`,
      })
    } else {
      const res = await createClaimAction(payload)
      if (!res.ok || !res.data) {
        toast.error(res.error ?? "Gagal mencatat klaim")
        return false
      }
      store.upsert("claims", res.data)
      onSaved?.(res.data)
      toast.success("Klaim berhasil dicatat", {
        description: `${res.data.claimNo} · ${res.data.insuredName}`,
      })
    }

    onOpenChange?.(false)
    return true
  }

  return (
    <FormDrawer
      title={draft.id ? "Edit Klaim" : "Catat Klaim Baru"}
      description="Pencatatan awal kerugian, status penanganan, dan tahapan dokumen klaim."
      open={open}
      onOpenChange={onOpenChange}
      onSubmit={submit}
      submitLabel={draft.id ? "Simpan Perubahan" : "Simpan Klaim"}
    >
      <div className="flex flex-col gap-6">
        <FieldGroup title="Informasi Polis & Tertanggung">
          <TextField
            label="Nomor Klaim"
            value={draft.claimNo}
            onChange={(v) => set({ claimNo: v })}
            placeholder="Otomatis dibuat sistem jika kosong"
            error={errors.claimNo}
            readOnly={!!draft.id}
          />
          <AsyncSearchSelect
            label="Polis Asuransi"
            value={policy ? policyItem(policy) : null}
            onValueChange={(item) => pickPolicy(item?.policy ?? null)}
            search={searchPolicies}
            placeholder="Cari no. polis atau tertanggung"
            error={errors.policyId}
            required
            disabled={!!draft.id}
          />
          {policy ? (
            <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/40 p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="text-muted-foreground">Tertanggung</span>
                <p className="font-medium text-foreground">{policy.insuredName}</p>
              </div>
              <div>
                <span className="text-muted-foreground">Leader</span>
                <p className="font-medium text-foreground">{policy.insurer}</p>
              </div>
              <div>
                <span className="text-muted-foreground">COB</span>
                <p className="font-medium text-foreground">{policy.cob}</p>
              </div>
              <div>
                <span className="text-muted-foreground">Mata Uang</span>
                <p className="font-medium text-foreground">{policy.currency}</p>
              </div>
            </div>
          ) : null}
          {policy ? (
            <ClaimPolicyInfoPanel
              info={policyInfo}
              loading={policyInfoLoading}
              lossDate={draft.lossDate}
            />
          ) : null}
          {rosterLoading || needsParticipant ? (
            <SearchSelect
              label="Peserta"
              required
              value={draft.participantId ?? null}
              onValueChange={(v) =>
                set({
                  participantId: v,
                  participantName:
                    rosterList?.find((p) => p.id === v)?.name ?? "",
                })
              }
              items={participantItems}
              limit={50}
              disabled={rosterLoading}
              placeholder={
                rosterLoading
                  ? "Memuat peserta…"
                  : "Cari nama, identitas, level, atau lokasi…"
              }
              emptyMessage={
                draft.lossDate
                  ? "Tidak ada peserta cocok yang dijamin pada tanggal kejadian"
                  : "Tidak ada peserta yang cocok"
              }
              error={
                errors.participantId ??
                (participantInactive
                  ? "Peserta ini tidak dijamin pada tanggal kejadian"
                  : undefined)
              }
              description={
                selectedParticipant
                  ? `UP ${money(selectedParticipant.sumInsured, draft.currency)} · dijamin sejak ${dateShort(selectedParticipant.startDate)}${
                      selectedParticipant.endDate
                        ? `, berhenti ${dateShort(selectedParticipant.endDate)}`
                        : ""
                    }`
                  : draft.lossDate
                    ? `${participantCandidates.length.toLocaleString("id-ID")} peserta dijamin pada tanggal kejadian.`
                    : "Isi tanggal kejadian untuk menyaring peserta yang dijamin pada tanggal itu."
              }
            />
          ) : null}
          {needsParticipant ? (
            <SelectInput
              label="Jenis Manfaat"
              required
              value={draft.paBenefitId ?? ""}
              onValueChange={(v) =>
                set({
                  paBenefitId: v || null,
                  paBenefitName: benefitItems.find((b) => b.value === v)?.label ?? "",
                })
              }
              items={benefitItems}
              placeholder={benefits.length ? "Pilih jenis manfaat…" : "Belum ada data"}
              error={errors.paBenefitId}
              description={
                selectedParticipant && limitPct != null
                  ? `Limit ${paBenefitLimitText(selectedParticipant.sumInsured, limitPct, draft.currency)}.`
                  : benefits.length
                    ? "Limit manfaat dipakai untuk peringatan nilai klaim."
                    : "Isi daftarnya di Master Data, Jenis Manfaat PA."
              }
            />
          ) : null}
        </FieldGroup>

        <FieldSeparator />

        <FieldGroup title="Rincian Kerugian">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              label="Tanggal Kejadian"
              type="date"
              value={draft.lossDate}
              onChange={(v) => set({ lossDate: v })}
              placeholder="YYYY-MM-DD"
              error={errors.lossDate}
              required
            />
            <TextField
              label="Tanggal Dilaporkan"
              type="date"
              value={draft.reportedDate ?? ""}
              onChange={(v) => set({ reportedDate: v || null })}
              placeholder="YYYY-MM-DD"
              error={errors.reportedDate}
            />
          </div>

          <TextField
            label="Lokasi Kejadian"
            value={draft.location}
            onChange={(v) => set({ location: v })}
            placeholder="Lokasi terjadinya kerugian"
            error={errors.location}
          />

          <TextField
            label="Deskripsi Kejadian / Kronologi"
            value={draft.lossDescription}
            onChange={(v) => set({ lossDescription: v })}
            placeholder="Jelaskan kronologi dan penyebab kerugian..."
            multiline
            rows={3}
            error={errors.lossDescription}
            required
          />

          <TextField
            label="Objek / Aset Terdampak"
            value={draft.assetDescription}
            onChange={(v) => set({ assetDescription: v })}
            placeholder="Rincian aset yang terdampak kerugian..."
            error={errors.assetDescription}
          />
        </FieldGroup>

        <FieldSeparator />

        <FieldGroup title="Nilai Kerugian & Klaim">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <NumberField
              label={`Estimasi Kerugian (${draft.currency})`}
              value={draft.estimatedLoss}
              onValueChange={(v) => set({ estimatedLoss: v ?? 0 })}
              placeholder="0"
              error={errors.estimatedLoss}
            />
            <NumberField
              label={`Nilai Diajukan (${draft.currency})`}
              value={draft.claimedAmount}
              onValueChange={(v) => set({ claimedAmount: v ?? 0 })}
              placeholder="0"
              error={errors.claimedAmount}
            />
            <NumberField
              label={`Nilai Disetujui/Dibayar (${draft.currency})`}
              value={draft.paidAmount}
              onValueChange={(v) => set({ paidAmount: v ?? 0 })}
              placeholder="0"
              error={errors.paidAmount}
            />
          </div>
          {/* Potongan dan biaya dalam nilai klaim, pengertiannya dari Team LCH (18 November 2026). */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <NumberField
              label={`Adjustment Asuransi (${draft.currency})`}
              description="Pengurangan oleh asuransi karena tidak dijamin polis."
              value={draft.adjustmentAmount ?? 0}
              onValueChange={(v) => set({ adjustmentAmount: v ?? 0 })}
              placeholder="0"
              error={errors.adjustmentAmount}
            />
            <NumberField
              label={`Deductible (${draft.currency})`}
              description="Risiko sendiri sesuai ketentuan polis, bisa berbeda per penyebab kejadian."
              value={draft.deductibleAmount ?? 0}
              onValueChange={(v) => set({ deductibleAmount: v ?? 0 })}
              placeholder="0"
              error={errors.deductibleAmount}
            />
            <NumberField
              label={`Nilai Salvage (${draft.currency})`}
              description="Nilai jual kembali barang yang rusak."
              value={draft.salvageAmount ?? 0}
              onValueChange={(v) => set({ salvageAmount: v ?? 0 })}
              placeholder="0"
              error={errors.salvageAmount}
            />
            <NumberField
              label={`Adjuster Fee (${draft.currency})`}
              description="Biaya jasa adjuster yang dicatat asuransi dalam nilai klaim."
              value={draft.adjusterFeeAmount ?? 0}
              onValueChange={(v) => set({ adjusterFeeAmount: v ?? 0 })}
              placeholder="0"
              error={errors.adjusterFeeAmount}
            />
          </div>
          {claimWarnings.length ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl bg-warning/10 px-3 py-2.5 text-sm text-warning"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <ul className="flex flex-col gap-1">
                {claimWarnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {/* Loss ratio polis, ikut isian di atas dan status klaim (MoM review Phase 1, poin 13). */}
          {policyInfo ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Loss Ratio Polis</p>
              <LossRatioPanel data={policyInfo.lossRatio} claimId={draft.id} claim={draft} />
            </div>
          ) : null}
        </FieldGroup>

        <FieldSeparator />

        <FieldGroup title="Status & Penanganan Dokumen">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectInput
              label="Status Klaim"
              value={draft.status}
              onValueChange={(v) => set({ status: v as ClaimStatus })}
              items={fixedLookupItems(
                masterOptions.systemLookups.claim_status,
                CLAIM_STATUS_CODES,
                draft.status
              )}
              placeholder="Pilih status klaim..."
              error={errors.status}
              description={
                draft.status === "Settled"
                  ? "Settled mengunci klaim: data, dokumen, dan tindak lanjut tidak bisa diubah lagi kecuali kuncinya dibuka Admin."
                  : draft.status === "Partial Settle"
                    ? "Diselesaikan sebagian; tetap dihitung klaim berjalan."
                    : undefined
              }
            />
            <SelectInput
              label="Tahapan Dokumen"
              value={draft.stage}
              onValueChange={(v) => set({ stage: v as ClaimStage })}
              items={dynamicLookupItems(
                masterOptions.systemLookups.claim_stage,
                CLAIM_STAGES,
                draft.stage
              )}
              placeholder="Pilih tahapan dokumen..."
              error={errors.stage}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectInput
              label="Adjuster yang Ditunjuk"
              value={draft.adjuster}
              onValueChange={(v) => set({ adjuster: v })}
              items={adjusterItems}
              placeholder="Pilih adjuster..."
              error={errors.adjuster}
            />
            <TextField
              label="Tanggal Dokumen Lengkap"
              type="date"
              value={draft.documentCompleteDate ?? ""}
              onChange={(v) => set({ documentCompleteDate: v || null })}
              placeholder="YYYY-MM-DD"
              error={errors.documentCompleteDate}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              label="Tanggal Terbit SPK / SPGR"
              type="date"
              value={draft.spkDate ?? ""}
              onChange={(v) => set({ spkDate: v || null })}
              placeholder="YYYY-MM-DD"
              error={errors.spkDate}
            />
            <TextField
              label="Tanggal LOD ke Asuransi"
              type="date"
              value={draft.lodDate ?? ""}
              onChange={(v) => set({ lodDate: v || null })}
              placeholder="YYYY-MM-DD"
              error={errors.lodDate}
              description={
                draft.lodDate
                  ? `Batas bayar asuransi ${dateShort(lodPaymentDueDate(draft.lodDate))}, ${LOD_PAYMENT_DAYS} hari kalender sejak LOD dikirim.`
                  : `Letter of Discharge yang ditandatangani tertanggung. Asuransi umumnya membayar paling lambat ${LOD_PAYMENT_DAYS} hari kalender sejak LOD dikirim.`
              }
            />
          </div>

          {/* Tanggal bayar per asuransi untuk review kecepatan bayar (Agus, 20 November 2026). */}
          {payers.length === 1 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField
                label="Tanggal Bayar Asuransi"
                type="date"
                value={draft.insurerPaidDates[payers[0].insurerId!] ?? ""}
                onChange={(v) => setPaidDate(payers[0].insurerId!, v)}
                placeholder="YYYY-MM-DD"
                error={errors[paidDateKey(payers[0].insurerId!)]}
                description={
                  paidDateHint(draft.insurerPaidDates[payers[0].insurerId!]) ??
                  "Tanggal klaim dibayar asuransi, untuk review kecepatan bayar."
                }
              />
            </div>
          ) : payers.length > 1 ? (
            <div className="flex flex-col gap-3">
              <div>
                <p className="text-sm font-medium">Tanggal Bayar Klaim per Asuransi</p>
                <p className="text-sm text-muted-foreground">
                  Co-insurance: isi saat tiap asuransi membayar bagiannya. Kecepatan bayar dihitung
                  dari Tanggal LOD ke Asuransi.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {payers.map((i) => (
                  <TextField
                    key={i.insurerId}
                    label={`${i.insurer} (${i.leader ? "Leader" : "Member"} ${num(i.sharePct, 2)}%)`}
                    type="date"
                    value={draft.insurerPaidDates[i.insurerId!] ?? ""}
                    onChange={(v) => setPaidDate(i.insurerId!, v)}
                    placeholder="YYYY-MM-DD"
                    error={errors[paidDateKey(i.insurerId!)]}
                    description={paidDateHint(draft.insurerPaidDates[i.insurerId!])}
                  />
                ))}
              </div>
            </div>
          ) : null}

          <TextField
            label="Catatan Tambahan"
            value={draft.notes ?? ""}
            onChange={(v) => set({ notes: v })}
            placeholder="Catatan tambahan penanganan klaim..."
            multiline
            rows={2}
            error={errors.notes}
          />
        </FieldGroup>
      </div>
    </FormDrawer>
  )
}
