"use client"

import * as React from "react"
import { FileUp, Link2 } from "lucide-react"
import { toast } from "sonner"
import * as z from "zod"

import {
  attachPolicyFileAction,
  createPolicyAction,
  getPolicyFamilyAction,
  searchPolicyOptionsAction,
  updatePolicyAction,
} from "@/app/(app)/policies/actions"
import { usePermission } from "@/components/auth/permission-provider"
import { useToday } from "@/components/layout/today-provider"
import { FormDrawer } from "@/components/shared/form-drawer"
import { useFormOptions } from "@/components/shared/form-options-provider"
import {
  AsyncSearchSelect,
  NumberField,
  SearchSelect,
  SelectInput,
  TextField,
  type Option,
} from "@/components/shared/form-fields"
import { InstallmentEditor } from "@/components/shared/installment-editor"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field"
import { NumberInput } from "@/components/ui/number-input"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { EndorsementParticipants } from "@/components/policies/endorsement-participants"
import {
  additionalDiscountFor,
  additionalFeeBeforeVatFor,
  additionalFeeFor,
  brokerageCapFor,
  additionalFeeVatAddedFor,
  additionalFeeVatFor,
  beforeVat,
  brokerageVatInside,
  grossPremium,
  magCommissionVatFor,
  nettPremium,
  pph23,
  policyAdditionalDiscount,
  referralFeeFor,
  roundCents,
  sumPercent,
  sgCommissionShare,
  vatAdded,
  MAG_FEE_SUB_ACCOUNT,
  withFeeSubAccounts,
} from "@/lib/calc"
import {
  POLICY_TYPES,
  POLICY_TYPES_WITH_PARENT,
  type ClassOfBusiness,
  type PlacingSlip,
  type Policy,
  type PolicyFileKind,
  type PolicyType,
  type SecurityPanelRow,
  type SlipPart,
  type SlipParticipant,
} from "@/lib/data"
import { addMonths } from "@/lib/date"
import { cn } from "@/lib/utils"
import { isYearPart, policyParts, slipPartLabel } from "@/lib/policy-parts"
import {
  POLICY_TYPE_CODES,
  cobLabels,
  coversFor,
  fixedLookupItems,
  groupingInsuredItems,
} from "@/lib/form-options"
import { dateShort, money, num } from "@/lib/format"
import {
  DAYS_PER_YEAR,
  endorsementPremium,
  premiumBasis,
  prorataDays,
  totalPremium,
} from "@/lib/endorsement-premium"
import {
  declarationMargin,
  openCoverPremium,
  openCoverRateText,
  usesOpenCover,
} from "@/lib/open-cover"
import { parentPolicyIssue, parentPolicyLabel, unlinkedParentNo } from "@/lib/policy-parent"
import { cancellationSuggestion } from "@/lib/policy-cancellation"
import { isProvisionalPolicyNo, policyFieldsFromSlip } from "@/lib/policy-from-slip"
import {
  AFTER_CUTOFF_FIELDS,
  closedMonthText,
  cutoffDate,
  isMonthClosed,
  monthOf,
  productionMonthFor,
  productionMonthLabel,
} from "@/lib/production-cutoff"
import {
  installmentsError,
  policyInstallmentBase,
  policyInstallmentCharges,
} from "@/lib/premium-installments"
import {
  POLICY_FILE_KINDS,
  latestPolicyFile,
  policyFileKindsFor,
} from "@/lib/policy-files"
import type { ClientOption } from "@/lib/server/clients"
import type { PolicyFormOptions, PolicyInput } from "@/lib/server/policies"
import type { PolicyListRow, PolicyRef } from "@/lib/server/policy-list"
import type {
  PolicyFamily,
  PolicyOption,
  PolicyOptionUse,
  SlipUse,
} from "@/lib/server/policy-lookup"
import { newId } from "@/lib/store"
import { uploadInParts } from "@/lib/upload-client"
import {
  MAX_UPLOAD_BYTES,
  UPLOAD_HINT,
  UPLOAD_ACCEPT,
  uploadProblem,
} from "@/lib/uploads"
import { requiredText, validate, type FieldErrors } from "@/lib/validation"

type Draft = Omit<Policy, "id" | "files"> & { id: string | null }

function emptyDraft(): Draft {
  return {
    id: null,
    policyNo: "",
    clientId: null,
    placingSlipId: null,
    parentPolicyId: null,
    previousPolicyNo: null,
    insuredName: "",
    insurer: "",
    insurers: [],
    cob: "Property",
    typeOfCover: "",
    inceptionDate: "",
    expiryDate: "",
    currency: "IDR",
    sumInsured: 0,
    premium: 0,
    brokeragePct: 0,
    includeVat: false,
    additionalFee: 0,
    additionalFeePct: 0,
    additionalFeeIncludeVat: false,
    rate: null,
    premiumBasis: null,
    adminCost: 0,
    stampDuty: 0,
    slipPart: null,
    type: "Baru",
    riskLocation: "",
    cobOjkClassId: null,
    placementLocationId: null,
    sourceId: null,
    paymentModelId: null,
    efNotePolicyId: null,
    groupingInsured: "",
    premiumPaidDate: null,
    remarks: null,
  }
}

const parentItem = (p: PolicyOption): Option => ({
  value: p.id,
  label: `${p.policyNo} — ${p.insuredName}`,
})
const efNoteItem = (p: PolicyOption): Option => ({
  value: p.id,
  label: `${p.policyNo} · ${p.insuredName}`,
})

/** Polis induk beserta polis asal dan endorsement-nya; gagal ditampilkan sebagai toast. */
async function fetchFamily(parentId: string): Promise<PolicyFamily | null> {
  const res = await getPolicyFamilyAction(parentId).catch(() => null)
  if (res?.data) return res.data
  toast.error("Gagal memuat polis induk", {
    description: res?.error ?? "Server tidak menjawab. Coba lagi.",
  })
  return null
}

// Keeps a saved value selectable after it is deactivated or renamed in master data.
function withCurrent(items: Option[], value: string | null | undefined): Option[] {
  return value && !items.some((i) => i.value === value)
    ? [...items, { label: value, value }]
    : items
}

/**
 * Premi endorsement dengan rate dihitung dari sum insured × rate × hari
 * prorata / 365 (Harry, 11 November 2026). Tanpa rate, premi tetap manual.
 */
function withProrataPremium(d: Draft): Draft {
  const premium = endorsementPremium(d)
  return premium === null || premium === d.premium ? d : { ...d, premium }
}

const schema = z
  .object({
    id: z.string().nullable(),
    policyNo: requiredText("No. polis"),
    type: z.enum(POLICY_TYPES as [PolicyType, ...PolicyType[]]),
    parentPolicyId: z.string().nullable(),
    previousPolicyNo: z.string().nullable().optional(),
    clientId: z
      .string({ error: "Klien wajib dipilih" })
      .min(1, "Klien wajib dipilih"),
    insuredName: requiredText("Nama tertanggung"),
    insurer: requiredText("Asuransi"),
    cob: z.string().min(1),
    currency: z.string().min(1),
    inceptionDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal mulai wajib diisi"),
    expiryDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal berakhir wajib diisi"),
    // Endorsement mencatat selisih: pengurangan UP negatif, seperti premi dan fee.
    sumInsured: z.number(),
    premium: z.number(),
    discountAmount: z.number().optional(),
    // Additional discount Quotation (%), beban LCH (Agus, 25 November 2026).
    additionalDiscountPct: z
      .number()
      .min(0, "Additional discount tidak boleh negatif")
      .max(100, "Additional discount maksimal 100%")
      .optional(),
    brokeragePct: z
      .number()
      .min(0, "Brokerage tidak boleh negatif")
      .max(100, "Brokerage maksimal 100%"),
    // Additional fee berupa persen dari premi (Harry, 12 November 2026);
    // nominalnya dihitung server dan boleh negatif pada pembatalan.
    additionalFeePct: z
      .number()
      .min(0, "Additional fee tidak boleh negatif")
      .max(100, "Additional fee maksimal 100%")
      .optional(),
    rate: z.number().min(0, "Rate tidak boleh negatif").max(100, "Rate maksimal 100%").nullable().optional(),
    premiumBasis: z.number().nullable().optional(),
    adminCost: z.number().min(0, "Admin cost tidak boleh negatif").optional(),
    stampDuty: z.number().min(0, "Stamp duty tidak boleh negatif").optional(),
  })
  .superRefine((d, ctx) => {
    // Tanggal sama boleh: polis acara satu hari, misalnya Hole in One.
    if (d.expiryDate && d.inceptionDate && d.expiryDate < d.inceptionDate) {
      // Deklarasi tidak menampilkan Tanggal Berakhir; nilainya mengikuti polis MOP.
      const declaration = d.type === "Deklarasi"
      ctx.addIssue({
        code: "custom",
        path: [declaration ? "inceptionDate" : "expiryDate"],
        message: declaration
          ? "Date of Issue melewati akhir periode polis MOP"
          : "Tanggal berakhir tidak boleh sebelum tanggal mulai",
      })
    }
    // Renewal boleh tanpa polis di sistem asal nomornya diisi; begitu juga perubahan polis dari upload
    // yang polis induknya belum ada di sistem.
    const parentIssue = parentPolicyIssue(d, d.id != null)
    if (parentIssue) {
      ctx.addIssue({ code: "custom", path: ["parentPolicyId"], message: parentIssue })
    }
    if ((d.type === "Baru" || d.type === "Renewal") && d.premium <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["premium"],
        message: "Premi polis baru dan renewal harus lebih dari 0",
      })
    }
    if ((d.type === "Baru" || d.type === "Renewal") && d.sumInsured < 0) {
      ctx.addIssue({
        code: "custom",
        path: ["sumInsured"],
        message: "Sum insured polis baru dan renewal tidak boleh negatif",
      })
    }
    if (d.type === "Cancellation" && d.premium > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["premium"],
        message:
          "Pembatalan mencatat pengembalian premi, isi dengan nilai negatif",
      })
    }
    if (d.type === "Deklarasi" && !(d.sumInsured > 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["sumInsured"],
        message: "Nilai deklarasi harus lebih dari 0",
      })
    }
    // Diskon bertanda sama dengan premi dan tidak melebihinya (MoM review Phase 1, poin 19).
    const discount = d.discountAmount ?? 0
    if (
      discount !== 0 &&
      (Math.sign(discount) !== Math.sign(d.premium) || Math.abs(discount) > Math.abs(d.premium))
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["discountAmount"],
        message: "Diskon harus bertanda sama dengan premi dan tidak melebihi premi",
      })
    }
    if (d.type === "Deklarasi" && !(d.premium > 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["premium"],
        message: "Premi deklarasi harus lebih dari 0",
      })
    }
  })

export function PolicyForm({
  open,
  onOpenChange,
  policy,
  preset,
  parent,
  clientOptions,
  formOptions,
  slips,
  slipUses,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Polis yang diedit. Kosong berarti tambah polis baru. */
  policy?: PolicyListRow | null
  /** Isian awal, misalnya endorsement dari polis induk. */
  preset?: Partial<Draft>
  /** Polis induk di `preset`, untuk teks pilihannya. */
  parent?: PolicyRef
  clientOptions: ClientOption[]
  formOptions: PolicyFormOptions
  /** Slip berstatus Quoted atau Closed dari database. */
  slips: PlacingSlip[]
  /** Polis yang sudah memakai slip itu. */
  slipUses: SlipUse[]
}) {

  // Parent memberi `key` baru setiap drawer dibuka, jadi state awal cukup
  // diambil dari props di sini tanpa effect.
  const [draft, setDraft] = React.useState<Draft>(() =>
    policy ? { ...policy } : { ...emptyDraft(), ...preset }
  )
  const [errors, setErrors] = React.useState<FieldErrors>({})
  // Polis induk dan polis nota EF MAG dicari di server, jadi teks pilihannya disimpan di sini.
  const [parentOption, setParentOption] = React.useState<Option | null>(() => {
    const ref = policy ? policy.parentPolicy : parent
    return draft.parentPolicyId && ref ? parentItem({ id: draft.parentPolicyId, ...ref }) : null
  })
  const [efNoteOption, setEfNoteOption] = React.useState<Option | null>(() =>
    policy?.efNotePolicyId && policy.efNotePolicy
      ? efNoteItem({ id: policy.efNotePolicyId, ...policy.efNotePolicy })
      : null
  )
  // Polis induk yang pernah dipilih di form ini beserta keluarganya, per id polis.
  const [families, setFamilies] = React.useState<Record<string, PolicyFamily>>({})
  const [openedParentId] = React.useState(draft.parentPolicyId)
  React.useEffect(() => {
    if (!openedParentId) return
    let active = true
    void fetchFamily(openedParentId).then((loaded) => {
      if (active && loaded) setFamilies((all) => ({ ...all, [openedParentId]: loaded }))
    })
    return () => {
      active = false
    }
  }, [openedParentId])
  async function loadFamily(parentId: string) {
    const loaded = await fetchFamily(parentId)
    if (loaded) setFamilies((all) => ({ ...all, [parentId]: loaded }))
    return loaded
  }
  // Berkas yang dipilih per jenis: Polis, Premium Note, Commission Note.
  const [pickedFiles, setPickedFiles] = React.useState<
    Partial<Record<PolicyFileKind, File>>
  >({})
  // Kategori rate open cover dan jumlah unit untuk menghitung premi deklarasi.
  const [ocRateId, setOcRateId] = React.useState<string | null>(null)
  // Referral fee persen atau nominal (Agus, 4 Desember 2026). Sebelum dipilih, mengikuti isian polis.
  const [referralModeChoice, setReferralModeChoice] = React.useState<"pct" | "amount" | null>(null)
  const [ocUnits, setOcUnits] = React.useState<number | null>(null)
  // Perubahan peserta PA grup, hanya untuk endorsement baru.
  const [addedParticipants, setAddedParticipants] = React.useState<SlipParticipant[]>([])
  const [removedParticipantIds, setRemovedParticipantIds] = React.useState<string[]>([])

  // Endorsement dengan rate: premi ikut dihitung ulang setiap isian berubah.
  const set = (patch: Partial<Draft>) =>
    setDraft((d) => withProrataPremium({ ...d, ...patch }))
  // Pesan polis rujukan dari simpan sebelumnya tidak berlaku lagi setelah
  // tipe, polis rujukan, atau no. polis sebelumnya diubah.
  const setParent = (patch: Partial<Draft>) => {
    set(patch)
    setErrors((e) => {
      if (!e.parentPolicyId) return e
      const rest = { ...e }
      delete rest.parentPolicyId
      return rest
    })
  }

  const clientItems = clientOptions.map((c) => ({ label: c.name, value: c.id }))
  const clientOptionFor = (id: string | null) =>
    clientOptions.find((c) => c.id === id)
  // Grouping Insured ikut grup klien selama petugas belum memilih grup lain (Team LCH,
  // 4 Desember 2026).
  const groupingFor = (clientId: string | null): Partial<Draft> => {
    const current = draft.groupingInsured?.trim() ?? ""
    if (current && current !== (clientOptionFor(draft.clientId)?.groupingInsured ?? "")) return {}
    return { groupingInsured: clientOptionFor(clientId)?.groupingInsured ?? "" }
  }
  // Deklarasi hanya di bawah polis MOP; deklarasi sendiri tidak menjadi induk polis lain.
  const declaration = draft.type === "Deklarasi"
  const searchPolicies = async (
    use: PolicyOptionUse,
    query: string,
    /** Pilihan tersimpan pada record ini, misalnya induk yang sudah dibatalkan. */
    keepId: string | null,
    toItem: (p: PolicyOption) => Option
  ) => {
    const res = await searchPolicyOptionsAction({ use, query, excludeId: draft.id, keepId })
    if (!res.ok || !res.data) throw new Error(res.error)
    return { items: res.data.options.map(toItem), more: res.data.more }
  }
  // Slip yang sudah jadi polis tidak muncul lagi; slip PAR + EQVET dan Marine Hull 12 + 12 months
  // muncul sampai semua bagiannya berpolis (polis lama tanpa bagian = seluruh slip). Kosong berarti
  // habis; [null] berarti utuh.
  function freeSlipParts(slip: PlacingSlip): (SlipPart | null)[] {
    // Slip open cover: polis induk MOP tercatat dari Closing Instruction dan deklarasinya dari
    // menu Tambah deklarasi di polis itu, jadi slip-nya tidak dipilih di sini (Agus, 16 November 2026).
    if (usesOpenCover(slip)) return []
    const used = slipUses.filter((p) => p.placingSlipId === slip.id && p.id !== draft.id)
    const parts = policyParts(slip)
    if (!parts.length) return used.length ? [] : [null]
    if (used.some((p) => !p.slipPart)) return []
    return parts.filter((part) => !used.some((p) => p.slipPart === part))
  }
  const slipItems = slips
    .filter(
      (s) =>
        (s.status === "Quoted" || s.status === "Closed") &&
        (s.id === draft.placingSlipId || freeSlipParts(s).length > 0)
    )
    .map((s) => ({
      label: `${s.slipNo ?? "Draft"} — ${s.insuredName}`,
      value: s.id,
    }))
  const needsParent = POLICY_TYPES_WITH_PARENT.includes(draft.type)
  // Dari upload: no. polis induk yang belum ada di sistem (tim finance LCH, 23 Desember 2026).
  const unlinkedNo = policy ? unlinkedParentNo(draft) : null
  /** Nomor itu di polis yang tersimpan, juga setelah polis induknya dipilih di form ini. */
  const uploadedParentNo = policy ? unlinkedParentNo(policy) : null
  // Kosong selama polis induknya masih dimuat.
  const family = draft.parentPolicyId ? families[draft.parentPolicyId] : undefined
  // Daftar peserta dan rate milik polis asal, walau induknya endorsement lain.
  const rosterOwner = family?.roster ?? null
  const participantChangesOn =
    !policy && draft.type === "Endorsement" && rosterOwner?.cob === "General Accident"
  // Endorsement dan pembatalan: tanggal mulai adalah tanggal efektif perubahan.
  const changesParent = draft.type === "Endorsement" || draft.type === "Cancellation"
  // Premi prorata hari endorsement (Harry, 11 November 2026).
  const isEndorsement = draft.type === "Endorsement"
  const endorsementDays = prorataDays(draft.inceptionDate, draft.expiryDate)
  const prorataOn = isEndorsement && Boolean(draft.rate)
  // Usulan pengembalian premi prorata untuk pembatalan, dari polis asal beserta
  // endorsement-nya, seperti dokumen pembatalan asuransi dari Harry (10 November 2026).
  const cancellation =
    draft.type === "Cancellation" && family && /^\d{4}-\d{2}-\d{2}$/.test(draft.inceptionDate)
      ? cancellationSuggestion({
          policy: family.roster,
          endorsements: family.endorsements.filter((e) => e.id !== draft.id),
          effectiveDate: draft.inceptionDate,
        })
      : null
  // Polis dari placing slip: data penempatan ikut slip dan dikunci; periode slip TBA diisi di sini.
  // Polis baru bisa dilepas dari slip untuk diisi manual; setelah terbit, ubah lewat endorsement.
  const linkedSlip = draft.placingSlipId
    ? (slips.find((s) => s.id === draft.placingSlipId) ?? null)
    : null
  const slipLocked = Boolean(draft.placingSlipId)
  // Cut off produksi tanggal 5 bulan berikutnya (Harry dan Agus, 4 Desember 2026): polis yang bulan
  // produksinya sudah ditutup hanya bisa diubah isian administrasinya, kecuali oleh Admin. Server
  // menerapkan aturan yang sama.
  const permission = usePermission()
  const today = useToday()
  const savedMonth = policy?.productionMonth ?? null
  const productionLocked =
    savedMonth != null && !permission.roles.includes("admin") && isMonthClosed(savedMonth, today)
  // Bulan produksi setelah disimpan: tetap, kecuali tanggal mulai pindah ke bulan lain.
  const validStart = /^\d{4}-\d{2}-\d{2}$/.test(draft.inceptionDate)
  const nextMonth =
    savedMonth && (!validStart || monthOf(draft.inceptionDate) === monthOf(policy?.inceptionDate ?? ""))
      ? savedMonth
      : validStart
        ? productionMonthFor(draft.inceptionDate, today)
        : null
  const productionNote = nextMonth
    ? `Bulan produksi ${productionMonthLabel(nextMonth)}${
        isMonthClosed(nextMonth, today)
          ? " (sudah ditutup)."
          : `, bisa direvisi sampai ${dateShort(cutoffDate(nextMonth))}.`
      }`
    : null
  // Nominal brokerage dan additional fee dari premi, dengan status PPN-nya
  // (Harry, 12 November 2026: persen dan nominal Rupiah tampil bersama).
  const brokerageNominal = (draft.premium * (draft.brokeragePct || 0)) / 100
  // Sharing LCH Singapore dan referral fee dihitung dari brokerage sebelum PPN, sama dengan slip dan
  // Rekap Produksi.
  const brokerageBeforeVat = roundCents(beforeVat(brokerageNominal, draft.includeVat))
  const masterOptions = useFormOptions()
  // Co-insurance: fee (%) dan status PPN per asuransi dari slip (Harry,
  // 12 November 2026). Polis satu asuransi: dari isian form. Kode Sub akun EF
  // dari Master Data untuk aturan EF MAG.
  const panelRows: Pick<
    SecurityPanelRow,
    "insurer" | "share" | "additionalFeePct" | "additionalFeeIncludeVat"
  >[] =
    draft.insurers.length > 1
      ? draft.insurers
      : [
          {
            insurer: draft.insurer,
            share: 100,
            additionalFeePct: draft.additionalFeePct ?? 0,
            additionalFeeIncludeVat: draft.additionalFeeIncludeVat ?? false,
          },
        ]
  const feeRows = withFeeSubAccounts(panelRows, masterOptions.insurers)
  // EF MAG bisa dibayar sebagai komisi lewat nota manual atas nama polis lain (Rekap Produksi
  // versi 2, Harry dan Agus, 4 Desember 2026). Pilihan: polis Baru/Renewal lain yang memakai MAG.
  const efMag = feeRows.some((r) => r.feeSubAccountCode === MAG_FEE_SUB_ACCOUNT && (r.additionalFeePct ?? 0) > 0)
  const feeNominal = additionalFeeFor(draft.premium, feeRows)
  const feeVat = additionalFeeVatFor(draft.premium, feeRows)
  // Excl. VAT: PPN 2,2% ditambahkan di atas brokerage dan fee (Agus, 20 November 2026).
  const brokerageVatOnTop = vatAdded(brokerageNominal, draft.includeVat)
  // PPh 23 2% dari brokerage sebelum PPN, dipotong asuransi (Harry, 4 Desember 2026).
  const brokeragePph23 = pph23(
    brokerageNominal - brokerageVatInside(brokerageNominal, draft.includeVat)
  )
  const feeVatOnTop = additionalFeeVatAddedFor(draft.premium, feeRows)
  // EF MAG: PPN komisi diambil dari EF incl. VAT, tidak ditambahkan di atas brokerage (sheet TARIF
  // EF Team LCH, "ef (sesuai prod mag)", 23 November 2026).
  const brokerageTerms = { pct: draft.brokeragePct, includeVat: draft.includeVat }
  const magVat = magCommissionVatFor(draft.premium, feeRows, brokerageTerms)
  const feeBeforeVatTotal = additionalFeeBeforeVatFor(draft.premium, feeRows, brokerageTerms)
  // Polis dibayar penuh LCH: admin cost dan stamp duty ikut beban LCH (Harry, 26 November 2026).
  const lchCharges = roundCents(
    policyAdditionalDiscount(draft) -
      additionalDiscountFor(draft.premium, draft.additionalDiscountPct)
  )
  // Nominal ditulis sebelum PPN: brokerage incl. VAT = nominal ÷ 1,022 (15% = 14,6771% + PPN), fee
  // incl. VAT = nominal × 97,8% (sheet TARIF EF Team LCH); excl. VAT: PPN ditambahkan di atasnya.
  const chargeText = (amount: number, vat: number, added = 0) => {
    const totalVat = Math.round((vat + added) * 100) / 100
    if (!totalVat) return money(amount, draft.currency)
    const mode = vat && added ? "incl. dan excl. VAT" : vat ? "incl. VAT" : "excl. VAT"
    return `${money(amount - vat, draft.currency)} + PPN 2,2% ${money(totalVat, draft.currency)} (${mode})`
  }
  const feeText = magVat
    ? `${money(feeBeforeVatTotal, draft.currency)} + PPN komisi ${money(magVat, draft.currency)}${
        feeVat + feeVatOnTop
          ? ` + PPN 2,2% ${money(Math.round((feeVat + feeVatOnTop) * 100) / 100, draft.currency)}`
          : ""
      } (EF MAG, sesuai produksi MAG)`
    : chargeText(feeNominal, feeVat, feeVatOnTop)
  // Polis induk MOP dan deklarasinya menautkan slip open cover. Nilai, premi, dan periode
  // deklarasi diisi per pengiriman; data lain ikut polis MOP.
  const openCoverSlip = linkedSlip ? usesOpenCover(linkedSlip) : false
  // Referral fee polis MOP hanya persen: brokerage dan referral fee-nya dihitung per deklarasi.
  const referralPctOnly = openCoverSlip && !declaration
  const savedReferralMode = draft.referralFeeAmount ? "amount" : "pct"
  // Polis dari slip mengikuti isian slip; pilihan petugas hanya untuk polis tanpa slip.
  const referralMode: "pct" | "amount" = referralPctOnly
    ? "pct"
    : slipLocked
      ? savedReferralMode
      : (referralModeChoice ?? savedReferralMode)
  const referralFee = referralPctOnly ? 0 : referralFeeFor(brokerageBeforeVat, draft)
  const referralOverBrokerage = referralFee > 0 && referralFee > brokerageBeforeVat
  const referralError =
    errors.referralFeePct ??
    errors.referralFeeAmount ??
    ((draft.referralFeePct ?? 0) < 0 || (draft.referralFeePct ?? 0) > 100
      ? "Referral fee 0–100% dari brokerage"
      : null)
  const ocRates =
    declaration && linkedSlip
      ? (linkedSlip.openCoverRates ?? []).filter((r) => r.rate != null && r.rate > 0)
      : []
  const ocRate = ocRates.find((r) => r.id === ocRateId) ?? null
  // Additional discount: polis MOP tanpa premi deposit hanya menyimpan persen untuk deklarasinya,
  // deklarasi menghitungnya dari premi ke asuransi (Agus, 4 Desember 2026).
  const additionalBase = declaration ? "Premi ke Asuransi" : "Gross Premium"
  const additionalTail = `Ditanggung LCH, tidak mengurangi ${
    openCoverSlip ? "premi" : "Nett Premium"
  } ke asuransi.`
  const additionalDiscountNote =
    openCoverSlip && !declaration && !draft.premium
      ? `Persen dari premi tiap deklarasi; deklarasi baru di bawah polis MOP ini memakai persen ini. ${additionalTail}`
      : draft.additionalDiscountPct
        ? `${money(
            additionalDiscountFor(draft.premium, draft.additionalDiscountPct),
            draft.currency
          )} dari ${additionalBase}${
            lchCharges
              ? ` + admin cost dan stamp duty ${money(lchCharges, draft.currency)} (polis dibayar penuh LCH)`
              : ""
          }. ${additionalTail}`
        : `Diskon tambahan LCH dari Quotation Internal, persen dari ${additionalBase}. ${additionalTail}`
  const periodLocked =
    Boolean(linkedSlip?.inceptionDate && linkedSlip.expiryDate) && !openCoverSlip
  // COB dan type of cover dari master data. Nilai polis lama yang sudah tidak
  // ada di master tetap tampil supaya tidak hilang saat diedit.
  const cobItems = withCurrent(
    cobLabels(masterOptions).map((c) => ({ label: c, value: c })),
    draft.cob
  ).map((i) => i.value)
  const coverItems = withCurrent(
    coversFor(masterOptions, draft.cob).map((c) => ({
      label: c.name,
      value: c.name,
    })),
    draft.typeOfCover
  ).map((i) => i.value)
  // Type of cover tanpa tarif OJK, misalnya Heavy Equipment, tanpa batas brokerage.
  const brokerageCap = brokerageCapFor(
    draft.cob,
    coversFor(masterOptions, draft.cob).find((c) => c.name === draft.typeOfCover)
      ?.ojkTariff
  )
  const insurerItems = withCurrent(
    formOptions.insurers.map((name) => ({ label: name, value: name })),
    draft.insurer
  )
  const currencyItems = withCurrent(
    formOptions.currencies.map((c) => ({ label: `${c.code} — ${c.name}`, value: c.code })),
    draft.currency
  )
  const placementItems = formOptions.placementLocations
    .filter((l) => l.isActive || l.id === draft.placementLocationId)
    .map((l) => ({ label: l.name, value: l.id }))
  const paymentModelItems = formOptions.paymentModels
    .filter((m) => m.isActive || m.id === draft.paymentModelId)
    .map((m) => ({ label: m.name, value: m.id }))
  const ojkClassItems = formOptions.cobOjkClasses
    .filter((c) => c.isActive || c.id === draft.cobOjkClassId)
    .map((c) => ({ label: c.name, value: c.id }))

  // Aturan salin sama dengan polis otomatis saat Closing Instruction terbit.
  function slipPatch(slip: PlacingSlip, part: SlipPart | null): Partial<Draft> {
    return {
      ...policyFieldsFromSlip(slip, part, clientOptionFor(slip.clientId)),
      ...groupingFor(slip.clientId),
    }
  }

  function fromSlip(slipId: string | null) {
    const slip = slipId ? slips.find((s) => s.id === slipId) : null
    if (!slip) {
      set({ placingSlipId: null, slipPart: null })
      return
    }
    set(slipPatch(slip, freeSlipParts(slip)[0] ?? null))
  }

  /** Isian yang ikut polis induk. */
  function parentFields(d: Draft, parent: Policy): Partial<Draft> {
    const renewal = d.type === "Renewal"
    return {
      // Deklarasi ikut slip open cover, additional discount, dan referral fee persen serta penerimanya
      // dari polis MOP-nya (4 Desember 2026).
      ...(d.type === "Deklarasi"
        ? {
            placingSlipId: parent.placingSlipId,
            additionalDiscountPct: parent.additionalDiscountPct ?? 0,
            referralFeePct: parent.referralFeePct ?? 0,
            referralFeeAmount: 0,
            referralFeeRecipient: parent.referralFeeRecipient ?? null,
          }
        : {}),
      clientId: parent.clientId,
      insuredName: parent.insuredName,
      insurer: parent.insurer,
      insurers: parent.insurers,
      cob: parent.cob,
      typeOfCover: parent.typeOfCover ?? "",
      currency: parent.currency,
      riskLocation: parent.riskLocation,
      brokeragePct: parent.brokeragePct,
      includeVat: parent.includeVat ?? false,
      additionalFeePct: parent.additionalFeePct ?? 0,
      additionalFeeIncludeVat: parent.additionalFeeIncludeVat ?? false,
      cobOjkClassId: parent.cobOjkClassId,
      placementLocationId: parent.placementLocationId,
      sourceId: parent.sourceId ?? null,
      paymentModelId: parent.paymentModelId ?? null,
      groupingInsured: parent.groupingInsured,
      sumInsured: renewal ? parent.sumInsured : d.sumInsured,
      // Renewal melanjutkan periode; endorsement dan pembatalan ikut sisa periode induk.
      inceptionDate: renewal ? parent.expiryDate : d.inceptionDate,
      expiryDate: renewal
        ? addMonths(parent.expiryDate, 12)
        : parent.expiryDate,
    }
  }

  async function fromParent(option: Option | null) {
    setParentOption(option)
    if (!option) {
      setParent({
        parentPolicyId: null,
        ...(uploadedParentNo ? { previousPolicyNo: uploadedParentNo } : {}),
      })
      return
    }
    // Polis sebelumnya dari sistem menggantikan nomor yang diketik.
    const typedNo = draft.previousPolicyNo
    setParent({ parentPolicyId: option.value, previousPolicyNo: null })
    const loaded = await loadFamily(option.value)
    // Pilihan bisa sudah diganti selama polis induknya dimuat, jadi dicocokkan dengan isian terbaru.
    if (!loaded) {
      setParentOption((current) => (current?.value === option.value ? null : current))
      setDraft((d) =>
        d.parentPolicyId === option.value
          ? { ...d, parentPolicyId: null, previousPolicyNo: typedNo }
          : d
      )
      return
    }
    // Polis dari slip hanya menautkan polis induk; datanya tetap dari slip. Begitu juga perubahan
    // dari upload yang polis induknya baru tercatat belakangan: komisi dan EF-nya dari file. Deklarasi
    // lain mengikuti polis MOP-nya, termasuk slip open cover tempat rate-nya.
    if (uploadedParentNo) return
    setDraft((d) =>
      d.parentPolicyId !== option.value || (d.placingSlipId && d.type !== "Deklarasi")
        ? d
        : withProrataPremium({ ...d, ...parentFields(d, loaded.parent) })
    )
  }

  async function submit() {
    const result = validate(schema, draft)
    const errs = { ...result.errors }
    // Polis induk MOP boleh tanpa premi: produksinya dari deklarasi (Agus, 16 November 2026).
    if (openCoverSlip && (draft.type === "Baru" || draft.type === "Renewal")) {
      delete errs.premium
    }
    setErrors(errs)
    if (Object.keys(errs).length > 0) return false
    // Isian peserta endorsement PA grup baru tampil setelah polis induknya dimuat.
    if (!policy && draft.type === "Endorsement" && draft.parentPolicyId && !family) {
      void loadFamily(draft.parentPolicyId)
      toast.error("Polis induk belum selesai dimuat", {
        description: "Tunggu sebentar, periksa isiannya, lalu simpan lagi.",
      })
      return false
    }
    const installmentIssue =
      draft.type === "Baru" || draft.type === "Renewal"
        ? installmentsError(draft.premiumInstallments)
        : null
    if (installmentIssue) {
      toast.error("Premi installment belum lengkap", { description: installmentIssue })
      return false
    }
    const incomplete = participantChangesOn
      ? addedParticipants.findIndex((p) => !p.name.trim() || !(p.sumInsured > 0))
      : -1
    if (incomplete >= 0) {
      toast.error("Peserta tambahan belum lengkap", {
        description: `Isi nama dan sum insured peserta tambahan nomor ${incomplete + 1}.`,
      })
      return false
    }

    const listed =
      draft.insurers.length &&
      draft.insurers.some((r) => r.insurer === draft.insurer)
        ? draft.insurers
        : [
            {
              id: newId("pi"),
              insurer: draft.insurer,
              share: 100,
              role: "As Leader" as const,
            },
          ]
    // Polis satu asuransi: fee (%) dari isian Additional Fee (%). Co-insurance
    // memakai fee (%) per asuransi dari slip.
    const insurers =
      listed.length === 1
        ? [
            {
              ...listed[0],
              additionalFeePct: draft.additionalFeePct ?? 0,
              additionalFeeIncludeVat: draft.additionalFeeIncludeVat ?? false,
            },
          ]
        : listed
    const { id, ...fields } = draft
    const input: PolicyInput = {
      ...fields,
      policyNo: draft.policyNo.trim(),
      insuredName: draft.insuredName.trim(),
      insurers,
      participantChanges: participantChangesOn
        ? { added: addedParticipants, removedIds: removedParticipantIds }
        : undefined,
    }
    const res = id ? await updatePolicyAction(id, input) : await createPolicyAction(input)
    if (!res.ok || !res.data) {
      // Nomor yang sudah terdaftar diperiksa server; pesannya tampil di isiannya.
      if (res.field) setErrors({ [res.field]: res.error ?? "Isian ini belum benar" })
      else toast.error("Gagal menyimpan polis", { description: res.error })
      return false
    }

    let record: Policy = res.data
    for (const { kind, label } of POLICY_FILE_KINDS) {
      const picked = pickedFiles[kind]
      if (!picked) continue
      // Polis sudah tersimpan; berkas yang gagal bisa diunggah ulang dari
      // menu Berkas polis.
      const progress = toast.loading(`Mengunggah ${label}…`, { description: picked.name })
      const staged = await uploadInParts(picked, "policy_file", (sent, total) => {
        if (total > 1) {
          toast.loading(`Mengunggah ${label} ${Math.round((sent / total) * 100)}%…`, {
            id: progress,
            description: picked.name,
          })
        }
      })
      const attached =
        staged.ok && staged.data
          ? await attachPolicyFileAction(record.id, staged.data.id, kind)
          : { ok: false as const, error: staged.error, data: undefined }
      toast.dismiss(progress)
      if (attached.ok && attached.data) {
        record = attached.data
      } else {
        toast.error(`${label} ${picked.name} gagal diunggah`, {
          description: attached.error,
        })
      }
    }
    toast.success(id ? (productionLocked ? "Isian administrasi polis diperbarui" : "Polis diperbarui") : "Polis tersimpan", {
      description: `${record.policyNo} · ${record.insuredName}`,
    })
    onOpenChange(false)
  }

  const coShare = sumPercent(draft.insurers.map((r) => r.share))

  return (
    <FormDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        declaration
          ? policy
            ? "Edit Deklarasi"
            : "Tambah Deklarasi"
          : policy
            ? "Edit Polis"
            : "Tambah Polis"
      }
      description={
        declaration
          ? "Satu deklarasi pengiriman di bawah polis MOP. Field bertanda * wajib diisi."
          : "Data polis yang sudah terbit dari perusahaan asuransi. Field bertanda * wajib diisi."
      }
      onSubmit={submit}
    >
      <FieldGroup>
        {productionLocked && savedMonth ? (
          <p role="note" className="rounded-lg bg-warning/10 px-4 py-3 text-sm text-warning">
            {closedMonthText(savedMonth)}. Nilai polis dikunci; yang masih bisa diubah:{" "}
            {AFTER_CUTOFF_FIELDS.join(", ")}. Koreksi nilai lewat endorsement, atau minta Admin.
          </p>
        ) : null}
        {declaration ? (
          linkedSlip ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Link2 className="size-3.5" />
              Deklarasi dari slip open cover {linkedSlip.slipNo}. Tertanggung, asuransi, dan
              brokerage ikut polis MOP; rate dari slip ini.
            </p>
          ) : null
        ) : !policy ? (
          <SearchSelect
            label="Ambil dari placing slip"
            items={slipItems}
            value={draft.placingSlipId}
            onValueChange={fromSlip}
            placeholder="Pilih slip Quoted atau Closed (opsional)"
            emptyMessage="Tidak ada slip Quoted atau Closed yang belum menjadi polis"
            description={
              slipLocked
                ? "Data dari slip dikunci. Kosongkan pilihan slip untuk mengisi manual."
                : "Tertanggung, COB, periode, nilai, dan panel asuransi terisi dari slip."
            }
          />
        ) : draft.placingSlipId ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Link2 className="size-3.5" />
            Terhubung ke placing slip{" "}
            {linkedSlip?.slipNo ?? policy.placingSlipNo}
            {draft.slipPart ? `, bagian ${slipPartLabel(draft.slipPart)}` : ""}. Data dari
            slip dikunci; perubahan sesudah polis terbit lewat endorsement.
          </p>
        ) : null}

        {!policy && linkedSlip && policyParts(linkedSlip).length ? (
          <SelectInput
            label="Bagian Slip"
            required
            items={freeSlipParts(linkedSlip)
              .filter((p): p is SlipPart => p !== null)
              .map((p) => ({ label: slipPartLabel(p), value: p }))}
            value={draft.slipPart ?? ""}
            onValueChange={(v) => set(slipPatch(linkedSlip, v as SlipPart))}
            description={
              policyParts(linkedSlip).some(isYearPart)
                ? "Slip Marine Hull 12 + 12 months terbit sebagai satu polis per periode. Periode, premium, dan cicilan terisi sesuai periodenya."
                : "Slip PAR + EQVET terbit sebagai dua polis. Premium terisi sesuai bagian; additional fee ikut polis PAR."
            }
          />
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label={declaration ? "No. Sertifikat / Deklarasi" : "No. Polis"}
            required
            value={draft.policyNo}
            onChange={(v) => set({ policyNo: v })}
            placeholder={declaration ? "Nomor dari asuransi" : "PAR/2026/JKT/…"}
            error={errors.policyNo}
            description={
              declaration
                ? "Ditulis di Rekap Produksi sebagai nomor sertifikat, di bawah nomor polis MOP."
                : isProvisionalPolicyNo(draft.policyNo)
                  ? "Nomor sementara dari Closing Instruction. Ganti dengan nomor polis dari asuransi."
                  : undefined
            }
          />
          <fieldset disabled={productionLocked} className="contents">
          <SelectInput
            label="Tipe Polis"
            required
            items={fixedLookupItems(
              masterOptions.systemLookups.policy_type,
              POLICY_TYPE_CODES,
              draft.type
            )}
            value={draft.type}
            onValueChange={(v) => setParent({ type: v as PolicyType })}
            error={errors.type}
            description={
              draft.type !== "Endorsement"
                ? undefined
                : policy?.endorsementSeq && policy.parentPolicyId === draft.parentPolicyId
                  ? `Endorsement ke-${policy.endorsementSeq} pada polis yang di-endorse.`
                  : "Nomor urut endorsement diisi otomatis saat disimpan."
            }
          />
          {needsParent ? (
            <AsyncSearchSelect
              // Pilihan deklarasi berbeda dari tipe lain, jadi daftarnya dimuat ulang.
              key={declaration ? "declaration" : "parent"}
              className="sm:col-span-2"
              label={parentPolicyLabel(draft.type)}
              // Renewal boleh diganti nomor polis sebelumnya di bawah.
              required={draft.type !== "Renewal" && !unlinkedNo}
              search={(query) =>
                searchPolicies(
                  declaration ? "declaration" : "parent",
                  query,
                  policy?.parentPolicyId ?? null,
                  parentItem
                )
              }
              value={parentOption}
              onValueChange={(option) => void fromParent(option)}
              placeholder="Cari no. polis atau tertanggung"
              error={errors.parentPolicyId}
              description={
                draft.type === "Renewal"
                  ? "Data dan periode baru mengikuti polis sebelumnya. Belum ada di sistem? Isi nomornya di bawah."
                  : unlinkedNo
                    ? `No. polis induk dari upload: ${unlinkedNo}, belum ada di sistem. Pilih polisnya bila sudah tercatat.`
                    : "Tertanggung, asuransi, dan share mengikuti polis ini."
              }
            />
          ) : null}
          {draft.type === "Renewal" && !draft.parentPolicyId ? (
            <TextField
              className="sm:col-span-2"
              label="No. Polis Sebelumnya"
              value={draft.previousPolicyNo ?? ""}
              onChange={(v) => setParent({ previousPolicyNo: v })}
              placeholder="PAR/2025/JKT/…"
              description="Isi bila polis sebelumnya belum ada di sistem. Data polis diisi manual."
            />
          ) : null}
          </fieldset>
          {declaration ? (
            <TextField
              className="sm:col-span-2"
              label="Keterangan"
              multiline
              rows={3}
              value={draft.remarks ?? ""}
              onChange={(v) => set({ remarks: v })}
              placeholder="Contoh: KACA packed in Container 1X20 · Sea SUNGAI MAS V. 53 · Jakarta - Medan · B/L BL-9"
              description="Barang, kapal, rute, B/L, dan invoice. Terisi otomatis dari upload Excel."
            />
          ) : null}
          {draft.type === "Endorsement" || draft.type === "Cancellation" ? (
            <TextField
              className="sm:col-span-2"
              label="Remarks"
              multiline
              rows={3}
              value={draft.remarks ?? ""}
              onChange={(v) => set({ remarks: v })}
              // Kalimat contoh mengikuti dokumen endorsement/pembatalan dari Harry (10 November 2026),
              // dalam bahasa Inggris seperti cetakan slip (Harry, 12 November 2026).
              placeholder={
                draft.type === "Endorsement"
                  ? "Example: effective from inception, the sum insured is amended from IDR 223,500,000 to IDR 200,000,000 and the TPL rate from 0.75% to 1.125%."
                  : "Example: effective 22 May 2026, this policy is cancelled on a pro-rata basis. Subject to no claim."
              }
              description={
                draft.type === "Endorsement"
                  ? "Uraian perubahan pada endorsement ini, dicetak di endorsement slip (bahasa Inggris)."
                  : "Alasan dan ketentuan pembatalan, dicetak di cancellation slip (bahasa Inggris)."
              }
            />
          ) : null}
        </div>

        <FieldSeparator />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <fieldset disabled={slipLocked || productionLocked} className="contents">
            <SearchSelect
              className="sm:col-span-2"
              label="Klien"
              required
              disabled={slipLocked || productionLocked}
              items={clientItems}
              value={draft.clientId}
              onValueChange={(id) => {
                const client = clientOptions.find((c) => c.id === id)
                set({
                  clientId: id,
                  insuredName: client?.name ?? draft.insuredName,
                  ...groupingFor(id),
                })
              }}
              placeholder="Cari nama klien"
              emptyMessage="Klien belum terdaftar. Tambahkan dulu di menu Marketing."
              error={errors.clientId}
            />
            <TextField
              className="sm:col-span-2"
              label="Nama Tertanggung"
              required
              placeholder="PT Nama Klien / Perorangan"
              value={draft.insuredName}
              onChange={(v) => set({ insuredName: v })}
              description={
                slipLocked
                  ? undefined
                  : "Disalin dari klien, boleh ditambah misalnya “and/or Subsidiary Companies”."
              }
              error={errors.insuredName}
            />
            {/* Bisa diketik untuk mencari, seperti panel security di slip. */}
            <SearchSelect
              className="sm:col-span-2"
              label="Asuransi (Leader)"
              required
              items={insurerItems}
              value={draft.insurer || null}
              onValueChange={(v) => set({ insurer: v ?? "" })}
              placeholder="Ketik atau pilih asuransi…"
              emptyMessage="Asuransi tidak ada di Master Data."
              error={errors.insurer}
            />
            {draft.insurers.length > 1 ? (
              <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs sm:col-span-2">
                <p className="mb-1 font-medium">
                  Co-insurance dari slip · total {coShare}%
                </p>
                {draft.insurers.map((r) => (
                  <p key={r.id} className="flex justify-between gap-3">
                    <span className="truncate">{r.insurer}</span>
                    <span className="tabular shrink-0">
                      {r.share}% · {r.role.replace("As ", "")}
                      {r.additionalFeePct
                        ? ` · fee ${num(r.additionalFeePct, 0, 4)}%${r.additionalFeeIncludeVat ? " incl. VAT" : ""}`
                        : ""}
                    </span>
                  </p>
                ))}
              </div>
            ) : null}
            <SelectInput
              label="Class of Business"
              required
              items={cobItems}
              value={draft.cob}
              onValueChange={(v) =>
                set({ cob: v as ClassOfBusiness, typeOfCover: "" })
              }
            />
            <SelectInput
              label="Type of Cover"
              items={coverItems}
              value={draft.typeOfCover ?? ""}
              onValueChange={(v) => set({ typeOfCover: v })}
            />
          </fieldset>
          <fieldset disabled={periodLocked || productionLocked} className="contents">
            <TextField
              label={
                changesParent
                  ? "Tanggal Efektif"
                  : declaration
                    ? "Tanggal Deklarasi (Date of Issue)"
                    : "Tanggal Mulai"
              }
              required
              type="date"
              value={draft.inceptionDate}
              onChange={(v) => set({ inceptionDate: v })}
              error={errors.inceptionDate}
              description={
                [
                  draft.type === "Cancellation"
                    ? "Polis dibatalkan terhitung sejak tanggal ini."
                    : draft.type === "Endorsement"
                      ? "Perubahan berlaku terhitung sejak tanggal ini."
                      : declaration
                        ? "Date of Issue sertifikat."
                        : null,
                  // Bulan produksi dengan cut off tanggal 5, sama dengan hitungan server.
                  productionNote,
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
            {/* Deklarasi MOP: ETD menggantikan Tanggal Berakhir, yang tetap mengikuti polis MOP
                (Agus, 23 November 2026). */}
            {declaration ? (
              <TextField
                label="Tanggal ETD"
                type="date"
                value={draft.etdDate ?? ""}
                onChange={(v) => set({ etdDate: v || null })}
                error={errors.etdDate}
                description="Estimated Time of Departure dari kolom ETD General Marine Report."
              />
            ) : (
              <TextField
                label="Tanggal Berakhir"
                required
                type="date"
                value={draft.expiryDate}
                onChange={(v) => set({ expiryDate: v })}
                error={errors.expiryDate}
              />
            )}
          </fieldset>
        </div>

        <FieldSeparator />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <fieldset disabled={slipLocked || productionLocked} className="contents">
            <SelectInput
              label="Mata Uang"
              required
              items={currencyItems}
              value={draft.currency}
              onValueChange={(v) => set({ currency: v })}
              description={
                policy?.exchangeRate && draft.currency === policy.currency
                  ? `Kurs di report ${num(policy.exchangeRate, 0, 6)}, dari upload.`
                  : undefined
              }
            />
          </fieldset>
          <fieldset disabled={(slipLocked && !openCoverSlip) || productionLocked} className="contents">
            <NumberField
              label={declaration ? "Nilai Deklarasi" : "Total Sum Insured"}
              value={draft.sumInsured}
              onValueChange={(v) =>
                set({
                  sumInsured: v ?? 0,
                  ...(ocRate?.basis === "percent"
                    ? { premium: openCoverPremium(ocRate, v ?? 0) }
                    : {}),
                })
              }
              error={errors.sumInsured}
              description={
                draft.type === "Endorsement" || draft.type === "Cancellation"
                  ? "Tambahan UP positif, pengurangan UP negatif."
                  : declaration
                    ? "Nilai barang yang dikirim pada deklarasi ini."
                    : openCoverSlip
                      ? "Polis MOP: nilai dan premi dicatat per deklarasi."
                      : undefined
              }
            />
            {declaration && ocRates.length ? (
              <>
                <SelectInput
                  label="Kategori Rate"
                  items={ocRates.map((r) => ({
                    label: `${r.label} · ${openCoverRateText(r, draft.currency)}`,
                    value: r.id,
                  }))}
                  value={ocRateId ?? ""}
                  onValueChange={(v) => {
                    const rate = ocRates.find((r) => r.id === v) ?? null
                    setOcRateId(rate?.id ?? null)
                    if (rate) {
                      const ratePremium = openCoverPremium(
                        rate,
                        rate.basis === "percent" ? draft.sumInsured : (ocUnits ?? 0)
                      )
                      set({ premium: ratePremium })
                    }
                  }}
                  description="Rate MOP ke asuransi. Premi ke asuransi dihitung otomatis dan tetap bisa diubah."
                />
                {ocRate?.basis === "per_unit" ? (
                  <NumberField
                    label={`Jumlah ${ocRate.unit?.trim() || "unit"}`}
                    preset="integer"
                    min={0}
                    value={ocUnits}
                    onValueChange={(v) => {
                      setOcUnits(v)
                      set({ premium: openCoverPremium(ocRate, v ?? 0) })
                    }}
                  />
                ) : null}
              </>
            ) : null}
            {isEndorsement ? (
              <>
                <NumberField
                  label="TSI Dasar Premi"
                  value={draft.premiumBasis ?? null}
                  onValueChange={(v) => set({ premiumBasis: v })}
                  error={errors.premiumBasis}
                  description="Kosongkan kalau sama dengan Total Sum Insured. Isi UP penuh kalau rate atau jaminan berubah tanpa mengubah UP."
                />
                <NumberField
                  label="Rate (%)"
                  preset="rate"
                  min={0}
                  max={100}
                  value={draft.rate ?? null}
                  onValueChange={(v) => set({ rate: v })}
                  error={errors.rate}
                  description="Isi untuk menghitung premi prorata. Kosongkan kalau premi diisi manual."
                />
                <NumberField
                  label="Prorata Hari"
                  preset="integer"
                  readOnly
                  value={endorsementDays}
                  onValueChange={() => {}}
                  description={`Tanggal efektif s/d tanggal berakhir, dibagi ${DAYS_PER_YEAR} hari.`}
                />
              </>
            ) : null}
            <NumberField
              label={declaration ? "Premi ke Asuransi" : "Premium"}
              required
              readOnly={prorataOn}
              value={draft.premium}
              onValueChange={(v) => set({ premium: v ?? 0 })}
              error={errors.premium}
              description={
                prorataOn
                  ? `${money(premiumBasis(draft), draft.currency)} × ${num(draft.rate ?? 0, 0, 6)}% × ${endorsementDays}/${DAYS_PER_YEAR} = ${money(draft.premium, draft.currency)}`
                  : draft.type === "Endorsement" || draft.type === "Cancellation"
                  ? "Tambahan premi positif, pengembalian premi negatif."
                  : declaration && ocRate
                    ? ocRate.basis === "percent"
                      ? `${money(draft.sumInsured, draft.currency)} × ${openCoverRateText(ocRate, draft.currency)} = ${money(openCoverPremium(ocRate, draft.sumInsured), draft.currency)}`
                      : `${num(ocUnits ?? 0, 0, 0)} × ${openCoverRateText(ocRate, draft.currency)} = ${money(openCoverPremium(ocRate, ocUnits ?? 0), draft.currency)}`
                    : openCoverSlip && linkedSlip && declaration
                      ? `Rate MOP: ${(linkedSlip.openCoverRates ?? [])
                          .filter((r) => r.rate != null)
                          .map((r) => `${r.label} ${openCoverRateText(r, draft.currency)}`)
                          .join(" · ")}.`
                      : openCoverSlip
                        ? "Polis MOP: premi masuk lewat deklarasi. Isi hanya bila ada premi deposit."
                        : money(draft.premium, draft.currency)
              }
            />
            {declaration ? (
              // Premi ke klien mengikuti rate yang diupload (misalnya 0,12% dari polis Merimen),
              // premi deklarasi di atas adalah premi ke asuransi menurut rate MOP; selisihnya
              // margin LCH (Agus, 22 November 2026).
              <>
                <NumberField
                  label="Premi Tagihan ke Klien"
                  min={0}
                  value={draft.clientPremium ?? null}
                  onValueChange={(v) => set({ clientPremium: v })}
                  error={errors.clientPremium}
                  description={
                    draft.clientPremium != null && draft.sumInsured > 0
                      ? `Rate ke klien ${num((draft.clientPremium / draft.sumInsured) * 100, 0, 4)}% dari nilai deklarasi.`
                      : "Premi menurut rate ke klien yang diupload, misalnya 0,12% dari nilai deklarasi."
                  }
                />
                <NumberField
                  label="Margin"
                  readOnly
                  value={declarationMargin(draft)}
                  onValueChange={() => {}}
                  description="Premi tagihan ke klien − premi ke asuransi. Masuk Excel Rekap Produksi sebagai O/I-MARGIN."
                />
              </>
            ) : null}
            {declaration ? null : (
              // Gross Premium = premi sebelum diskon; Nett = gross − diskon − brokerage − fee (Team LCH, 19 November 2026).
              <NumberField
                label="Diskon"
                value={draft.discountAmount ?? 0}
                onValueChange={(v) => set({ discountAmount: v ?? 0 })}
                error={errors.discountAmount}
                description={`Nominal, bertanda sama dengan premi. Gross Premium ${money(
                  grossPremium(draft),
                  draft.currency
                )} · Nett Premium ${money(
                  nettPremium({
                    ...draft,
                    additionalFee: feeNominal,
                    vatAdded: brokerageVatOnTop + feeVatOnTop - magVat,
                    pph23: brokeragePph23,
                  }),
                  draft.currency
                )} (gross − diskon − brokerage − additional fee${
                  brokerageVatOnTop + feeVatOnTop - magVat ? " − PPN excl. VAT" : ""
                }${brokeragePph23 ? " + PPh 23" : ""}).`}
              />
            )}
            {draft.type === "Baru" || draft.type === "Renewal" || declaration ? (
              // Additional discount Quotation ikut dari slip, ditanggung LCH: tidak mengurangi
              // Nett Premium ke asuransi (Agus, 25 November 2026). Deklarasi MOP memakai persen
              // polis MOP, dihitung dari premi deklarasi (Agus, 4 Desember 2026).
              <NumberField
                label="Additional Discount (%)"
                preset="percent"
                min={0}
                max={100}
                value={draft.additionalDiscountPct || null}
                onValueChange={(v) => set({ additionalDiscountPct: v ?? 0 })}
                error={errors.additionalDiscountPct}
                description={additionalDiscountNote}
              />
            ) : null}
            {isEndorsement ? (
              <>
                <NumberField
                  label="Admin Cost"
                  min={0}
                  value={draft.adminCost ?? 0}
                  onValueChange={(v) => set({ adminCost: v ?? 0 })}
                  error={errors.adminCost}
                />
                <NumberField
                  label="Stamp Duty"
                  min={0}
                  value={draft.stampDuty ?? 0}
                  onValueChange={(v) => set({ stampDuty: v ?? 0 })}
                  error={errors.stampDuty}
                />
                <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2.5 text-sm sm:col-span-2">
                  <p>
                    Total Premi
                    <span className="block text-xs text-muted-foreground">
                      Premi + Admin Cost + Stamp Duty
                    </span>
                  </p>
                  <span className="tabular font-semibold">
                    {money(totalPremium(draft), draft.currency)}
                  </span>
                </div>
              </>
            ) : null}
            {(draft.type === "Baru" || draft.type === "Renewal") && !openCoverSlip ? (
              // Biaya polis dan meterai, ditagih bersama cicilan pertama premi installment
              // (Agus, 22 November 2026). Polis dari CI mengikuti isian slip.
              <>
                <NumberField
                  label="Admin Cost"
                  min={0}
                  value={draft.adminCost ?? 0}
                  onValueChange={(v) => set({ adminCost: v ?? 0 })}
                  error={errors.adminCost}
                  description="Biaya polis; ikut cicilan pertama bila premi dicicil."
                />
                <NumberField
                  label="Stamp Duty"
                  min={0}
                  value={draft.stampDuty ?? 0}
                  onValueChange={(v) => set({ stampDuty: v ?? 0 })}
                  error={errors.stampDuty}
                  description="Bea meterai; ikut cicilan pertama bila premi dicicil."
                />
              </>
            ) : null}
            {declaration ? (
              // Admin Fee dari asuransi per sertifikat (General Marine Report), di luar premi produksi.
              <NumberField
                label="Admin Fee"
                min={0}
                value={draft.adminCost ?? 0}
                onValueChange={(v) => set({ adminCost: v ?? 0 })}
                error={errors.adminCost}
                description="Biaya admin dari asuransi per sertifikat; tidak menambah premi produksi."
              />
            ) : null}
          </fieldset>
          {/* Premi installment dari slip, atau diisi di sini untuk polis tanpa slip (Agus, 20 November 2026). */}
          {(draft.type === "Baru" || draft.type === "Renewal") && !openCoverSlip ? (
            <div className="rounded-lg border bg-muted/40 p-3 sm:col-span-2">
              <InstallmentEditor
                value={draft.premiumInstallments}
                onChange={(rows) => set({ premiumInstallments: rows })}
                base={policyInstallmentBase(draft)}
                charges={policyInstallmentCharges(draft)}
                currency={draft.currency}
                inceptionDate={draft.inceptionDate}
                expiryDate={draft.expiryDate}
                disabled={slipLocked || productionLocked}
                note={
                  slipLocked
                    ? "Jadwal dari placing slip. Ubah lewat revisi slip."
                    : undefined
                }
              />
            </div>
          ) : null}
          {cancellation ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/60 px-3 py-2.5 text-sm sm:col-span-2">
              <p className="mr-auto">
                Usulan pengembalian premi prorata{" "}
                <span className="tabular font-medium">
                  {money(cancellation.premium, draft.currency)}
                </span>
                <span className="block text-xs text-muted-foreground">
                  Premi {money(cancellation.basePremium, draft.currency)} × sisa{" "}
                  {cancellation.remainingDays}/{cancellation.periodDays} hari, seperti
                  perhitungan pembatalan asuransi. Biaya pembatalan dari asuransi, kalau
                  ada, ditambahkan sendiri.
                </span>
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  set({
                    premium: cancellation.premium,
                    sumInsured: cancellation.sumInsured,
                  })
                }
              >
                Pakai usulan
              </Button>
            </div>
          ) : null}
          <fieldset disabled={slipLocked || productionLocked} className="contents">
            {/* Setiap persen bersama saklar PPN-nya, mengikuti slip (Harry, 12 November 2026). */}
            <div className="flex flex-col gap-3">
              <NumberField
                label="Brokerage (%)"
                preset="percent"
                value={draft.brokeragePct}
                onValueChange={(v) => set({ brokeragePct: v ?? 0 })}
                error={errors.brokeragePct}
                description={
                  brokerageCap != null && draft.brokeragePct > brokerageCap
                    ? `Melebihi batas biaya akuisisi OJK ${brokerageCap}% untuk ${draft.cob}.`
                    : `${chargeText(
                        brokerageNominal,
                        brokerageVatInside(brokerageNominal, draft.includeVat),
                        brokerageVatOnTop
                      )}${
                        brokeragePph23
                          ? ` · PPh 23 2% ${money(brokeragePph23, draft.currency)} dipotong asuransi`
                          : ""
                      }`
                }
              />
              <Field orientation="horizontal">
                <Switch
                  id="policy-brokerage-vat"
                  checked={draft.includeVat ?? false}
                  onCheckedChange={(v) => set({ includeVat: Boolean(v) })}
                />
                <FieldLabel htmlFor="policy-brokerage-vat" className="font-normal">
                  Brokerage include VAT (PPN 2,2%)
                </FieldLabel>
              </Field>
              {/* Sharing brokerage ke kantor LCH Singapore (Agus, 22 November 2026). */}
              <NumberField
                label="Sharing Komisi LCH Singapore (%)"
                preset="percent"
                min={0}
                max={100}
                value={draft.commissionShareSgPct || null}
                onValueChange={(v) => set({ commissionShareSgPct: v ?? 0 })}
                error={errors.commissionShareSgPct}
                description={
                  draft.commissionShareSgPct
                    ? `Ke LCH Singapore ${money(
                        sgCommissionShare(brokerageBeforeVat, draft.commissionShareSgPct),
                        draft.currency
                      )} · LCH Indonesia ${money(
                        brokerageBeforeVat -
                          sgCommissionShare(brokerageBeforeVat, draft.commissionShareSgPct),
                        draft.currency
                      )}`
                    : "Persen dari brokerage; kosong bila tidak ada sharing."
                }
              />
              {/* Referral fee dari brokerage, persen atau nominal (Agus, 4 Desember 2026). */}
              <Field data-invalid={Boolean(referralError) || undefined}>
                <FieldLabel htmlFor="policy-referral-fee">Referral Fee</FieldLabel>
                <div className="flex items-center gap-2">
                  <ToggleGroup
                    value={[referralMode]}
                    aria-label="Referral fee dalam persen atau nominal"
                    onValueChange={(v) => {
                      const next = (v as string[])[0] as "pct" | "amount" | undefined
                      if (!next || next === referralMode) return
                      setReferralModeChoice(next)
                      set({ referralFeePct: 0, referralFeeAmount: 0 })
                    }}
                  >
                    <ToggleGroupItem value="pct" aria-label="Persen dari brokerage">
                      %
                    </ToggleGroupItem>
                    <ToggleGroupItem
                      value="amount"
                      disabled={referralPctOnly}
                      aria-label={`Nominal ${draft.currency || "IDR"}`}
                    >
                      {draft.currency || "IDR"}
                    </ToggleGroupItem>
                  </ToggleGroup>
                  {referralMode === "amount" ? (
                    <NumberInput
                      id="policy-referral-fee"
                      preset="money"
                      invalid={Boolean(referralError)}
                      value={draft.referralFeeAmount || null}
                      onValueChange={(v) => set({ referralFeeAmount: v ?? 0, referralFeePct: 0 })}
                    />
                  ) : (
                    <NumberInput
                      id="policy-referral-fee"
                      preset="percent"
                      min={0}
                      max={100}
                      invalid={Boolean(referralError)}
                      value={draft.referralFeePct || null}
                      onValueChange={(v) => set({ referralFeePct: v ?? 0, referralFeeAmount: 0 })}
                    />
                  )}
                </div>
                {referralError ? (
                  <FieldError>{referralError}</FieldError>
                ) : (
                  <FieldDescription className={cn(referralOverBrokerage && "text-destructive")}>
                    {referralOverBrokerage
                      ? `Referral fee ${money(referralFee, draft.currency)} melebihi brokerage ${money(
                          brokerageBeforeVat,
                          draft.currency
                        )}.`
                      : referralFee && !referralPctOnly
                      ? `Referral fee ${money(referralFee, draft.currency)} · brokerage LCH setelah referral fee ${money(
                          brokerageBeforeVat - referralFee,
                          draft.currency
                        )}`
                      : referralPctOnly
                        ? "Polis MOP: persen dari brokerage tiap deklarasi."
                        : "Persen dari brokerage sebelum PPN, atau nominal; kosong bila tidak ada."}
                  </FieldDescription>
                )}
              </Field>
            </div>
            <div className="flex flex-col gap-3">
              {draft.insurers.length > 1 ? (
                <div className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">Additional Fee</span>
                  <span className="tabular">
                    {feeText}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Persen dan status PPN per asuransi dari slip, lihat daftar
                    co-insurance.
                  </span>
                </div>
              ) : (
                <NumberField
                  label="Additional Fee (%)"
                  preset="percent"
                  value={draft.additionalFeePct ?? 0}
                  onValueChange={(v) => set({ additionalFeePct: v ?? 0 })}
                  error={errors.additionalFeePct}
                  description={
                    feeNominal
                      ? feeText
                      : "Opsional, fee di luar brokerage: persen dari premi."
                  }
                />
              )}
              {draft.insurers.length > 1 ? null : (
                <Field orientation="horizontal">
                  <Switch
                    id="policy-fee-vat"
                    checked={draft.additionalFeeIncludeVat ?? false}
                    onCheckedChange={(v) => set({ additionalFeeIncludeVat: Boolean(v) })}
                  />
                  <FieldLabel htmlFor="policy-fee-vat" className="font-normal">
                    Additional fee include VAT (PPN 2,2%)
                  </FieldLabel>
                </Field>
              )}
            </div>
            <TextField
              className="sm:col-span-2"
              label="Risk Location"
              multiline
              rows={2}
              placeholder="Alamat objek / lokasi pertanggungan"
              value={draft.riskLocation}
              onChange={(v) => set({ riskLocation: v })}
            />
          </fieldset>
        </div>

        {participantChangesOn && rosterOwner ? (
          <>
            <FieldSeparator />
            <EndorsementParticipants
              parent={rosterOwner}
              effectiveDate={draft.inceptionDate}
              currency={draft.currency}
              added={addedParticipants}
              removedIds={removedParticipantIds}
              onAddedChange={setAddedParticipants}
              onRemovedChange={setRemovedParticipantIds}
              onApply={(v) => set(v)}
            />
          </>
        ) : null}

        <FieldSeparator />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectInput
            label="Klasifikasi OJK"
            items={ojkClassItems}
            value={draft.cobOjkClassId}
            onValueChange={(v) => set({ cobOjkClassId: v || null })}
            placeholder={ojkClassItems.length ? "Pilih klasifikasi" : "Belum ada data"}
            description={
              ojkClassItems.length
                ? "Untuk laporan produksi OJK, terpisah dari COB internal."
                : "Isi daftarnya di Master Data, tab Klasifikasi OJK."
            }
          />
          <SelectInput
            label="Lokasi Penempatan"
            items={placementItems}
            value={draft.placementLocationId}
            onValueChange={(v) => set({ placementLocationId: v || null })}
          />
          {/* Polis dari slip memakai Source slipnya (tim finance LCH, 23 Desember 2026). */}
          {draft.placingSlipId ? null : (
            <SelectInput
              className="sm:col-span-2"
              label="Source"
              items={masterOptions.sources.map((s) => ({ label: s.name, value: s.id }))}
              value={draft.sourceId ?? null}
              onValueChange={(v) => set({ sourceId: v || null })}
              placeholder="Ikut cabang klien"
              description="Entitas LCH di Rekap Produksi dan Laporan MOM."
            />
          )}
          {/* Daftar grup dari Master Data; isian awal dari grup klien (Team LCH, 4 Desember 2026). */}
          <SearchSelect
            className="sm:col-span-2"
            label="Grouping Insured"
            items={groupingInsuredItems(masterOptions, draft.groupingInsured)}
            value={draft.groupingInsured ?? ""}
            onValueChange={(v) => set({ groupingInsured: v ?? "" })}
            placeholder="Cari grup"
            emptyMessage="Grup tidak ada. Tambahkan di Master Data."
            description="Pengelompokan klien untuk Rekap Produksi dan Loss Ratio. Kosong berarti ikut grup klien."
          />
          {/* Endorsement, pembatalan, dan deklarasi mengikuti polis induk (Harry, 4 Desember 2026). */}
          {draft.type === "Baru" || draft.type === "Renewal" ? (
            <SelectInput
              label="Model Pembayaran Premi"
              items={paymentModelItems}
              value={draft.paymentModelId ?? null}
              onValueChange={(v) => set({ paymentModelId: v || null })}
              placeholder="Pilih model"
              description="Premi dibayar klien lewat rekening LCH atau langsung ke asuransi. Tampil di Excel Rekap Produksi."
            />
          ) : null}
          <TextField
            label="Tanggal Premi Dibayar"
            type="date"
            value={draft.premiumPaidDate ?? ""}
            onChange={(v) => set({ premiumPaidDate: v || null })}
            description="Kosongkan kalau premi belum dibayar. Tampil sebagai info saat klaim dicatat."
          />
          {/* Nama penerima referral fee, isian bebas (Agus, 4 Desember 2026). Bisa dikoreksi kapan
              saja, juga untuk polis dari slip dan setelah cut off, karena tidak mengubah nilai. */}
          {draft.referralFeePct || draft.referralFeeAmount || draft.referralFeeRecipient ? (
            <TextField
              id="policy-referral-fee-recipient"
              label="Penerima Referral Fee"
              maxLength={200}
              value={draft.referralFeeRecipient ?? ""}
              onChange={(v) => set({ referralFeeRecipient: v })}
              placeholder="Nama orang atau perusahaan"
              error={errors.referralFeeRecipient}
              description={
                draft.placingSlipId
                  ? "Dari slip, bisa dikoreksi di sini. Ditulis di kolom sub akun comm exp baris MARKETING-REFERRAL FEE Excel Rekap Produksi."
                  : "Isian bebas. Ditulis di kolom sub akun comm exp baris MARKETING-REFERRAL FEE Excel Rekap Produksi."
              }
            />
          ) : null}
          {efMag || draft.efNotePolicyId ? (
            <AsyncSearchSelect
              className="sm:col-span-2"
              label="Polis Nota EF MAG"
              search={(query) =>
                searchPolicies("efNote", query, policy?.efNotePolicyId ?? null, efNoteItem)
              }
              value={efNoteOption}
              onValueChange={(option) => {
                setEfNoteOption(option)
                set({ efNotePolicyId: option?.value ?? null })
              }}
              placeholder="Cari no. polis atau tertanggung"
              emptyMessage="Polis tidak ada. Pilihan: polis Baru atau Renewal lain dengan asuransi MAG."
              description={
                draft.type === "Baru" || draft.type === "Renewal"
                  ? "EF MAG polis ini dibayar sebagai komisi lewat nota manual atas nama polis lain. PDF Rekap Produksi menulisnya sebagai COMM atas nama polis yang dipilih. Boleh diisi belakangan."
                  : "Kosong berarti ikut polis nota EF MAG polis induk. Dipakai PDF Rekap Produksi."
              }
            />
          ) : null}
        </div>

        <FieldSeparator />

        <div className="flex flex-col gap-3">
          <div>
            <p className="text-sm font-medium">Berkas Polis</p>
            <p className="text-xs text-muted-foreground">
              {UPLOAD_HINT} File baru disimpan sebagai versi berikutnya.
              {draft.placingSlipId
                ? null
                : " Slip diisi dokumen slip kalau slipnya dibuat di luar sistem."}
            </p>
          </div>
          {policyFileKindsFor({
            placingSlipId: draft.placingSlipId,
            files: policy?.files,
          }).map(({ kind, label }) => {
            const picked = pickedFiles[kind]
            const latest = policy ? latestPolicyFile(policy.files, kind) : undefined
            return (
              <div
                key={kind}
                className="grid grid-cols-1 gap-1 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-3"
              >
                <p className="text-sm sm:pt-1.5">{label}</p>
                <div className="flex min-w-0 flex-col gap-1">
                  <label className="flex w-fit max-w-full cursor-pointer items-center gap-2 rounded-lg has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/30">
                    <input
                      type="file"
                      accept={UPLOAD_ACCEPT}
                      className="sr-only"
                      aria-label={`Pilih file ${label}`}
                      onChange={(e) => {
                        const next = e.target.files?.[0] ?? null
                        const problem = next
                          ? uploadProblem(next, MAX_UPLOAD_BYTES)
                          : null
                        if (problem) {
                          toast.error(problem, { description: next?.name })
                          e.target.value = ""
                          return
                        }
                        setPickedFiles((f) => ({ ...f, [kind]: next ?? undefined }))
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      render={<span />}
                      nativeButton={false}
                    >
                      <FileUp data-icon="inline-start" />
                      {picked ? "Ganti file" : "Pilih file"}
                    </Button>
                    <span className="min-w-0 truncate text-xs text-muted-foreground">
                      {picked ? picked.name : "Belum ada file dipilih"}
                    </span>
                  </label>
                  {latest ? (
                    <p className="truncate text-xs text-muted-foreground">
                      Tersimpan v{latest.version} · {latest.fileName} ·{" "}
                      {dateShort(latest.uploadedAt)}
                    </p>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      </FieldGroup>
    </FormDrawer>
  )
}
