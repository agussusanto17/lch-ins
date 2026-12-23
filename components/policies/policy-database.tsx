"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Printer,
  RefreshCcw,
  Trash2,
  Upload,
  Users,
} from "lucide-react"
import { toast } from "sonner"

import { deletePolicyAction } from "@/app/(app)/policies/actions"
import { useToday } from "@/components/layout/today-provider"
import { PageHeader } from "@/components/layout/page-header"
import { DeclarationUpload } from "@/components/policies/declaration-upload"
import { PolicyFilesSheet } from "@/components/policies/policy-files-sheet"
import { PolicyParticipantsSheet } from "@/components/policies/policy-participants-sheet"
import { PolicyForm } from "@/components/policies/policy-form"
import { PolicyUpload } from "@/components/policies/policy-upload"
import {
  ACTION_COL_CLASS,
  RowActions,
  type RowAction,
} from "@/components/shared/row-actions"
import { StatusBadge } from "@/components/shared/status-badge"
import { TableEmpty } from "@/components/shared/table-empty"
import { TablePagination, usePagination } from "@/components/shared/table-pagination"
import { ExportButtons, SearchInput } from "@/components/shared/table-toolbar"
import { usePermission } from "@/components/auth/permission-provider"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  useCobFilterItems,
  useFormOptions,
} from "@/components/shared/form-options-provider"
import {
  POLICY_TYPE_CODES,
  fixedLookupItems,
  fixedLookupLabel,
} from "@/lib/form-options"
import {
  POLICY_TYPES,
  policyStatus,
  premiumIdr,
  type PlacingSlip,
  type Policy,
  type PolicyType,
} from "@/lib/data"
import { addMonths } from "@/lib/date"
import type { ExportSpec } from "@/lib/export"
import { grossPremium, policyAdditionalDiscount } from "@/lib/calc"
import { dateShort, money, rupiah } from "@/lib/format"
import type { ClientOption } from "@/lib/server/clients"
import { MAIN_POLICY_FILE_KINDS, latestPolicyFile } from "@/lib/policy-files"
import { parentPolicyNote } from "@/lib/policy-parent"
import { InstallmentSchedule } from "@/components/policies/installment-schedule"
import { installmentLabel, installmentScheduleText } from "@/lib/premium-installments"
import { declarationMargin, declarationPreset, isOpenCoverMaster } from "@/lib/open-cover"
import {
  ALL_CREATED,
  createdPeriodItems,
  createdPeriodText,
  inCreatedPeriod,
} from "@/lib/created-period"
import { isRenewable } from "@/lib/renewal"
import type { PolicyFormOptions } from "@/lib/server/policies"
import { store } from "@/lib/store"

/**
 * Renewal dan endorsement diproses di Placement (Agus, 13 November 2026); aksi pintasnya di menu
 * baris disembunyikan, belum dihapus, kalau LCH memintanya lagi. Polis luar sistem: Tambah Polis.
 */
const SHOW_RENEWAL_ENDORSEMENT_ACTIONS = false

const STATUS_ITEMS = [
  { label: "Semua status", value: "all" },
  { label: "Active", value: "Active" },
  { label: "Expiring", value: "Expiring" },
  { label: "Expired", value: "Expired" },
  // Label sama dengan badge status Cancelled.
  { label: "Dibatalkan", value: "Cancelled" },
]

/** File jenis Polis dari asuransi sudah diunggah atau belum (meeting LCH, 10 November 2026). */
const POLICY_FILE_ITEMS = [
  { label: "Semua berkas", value: "all" },
  { label: "Polis sudah diunggah", value: "uploaded" },
  { label: "Polis belum diunggah", value: "missing" },
]

type FormState = {
  key: number
  policy: Policy | null
  preset?: Partial<Policy>
}

/** Status PPN additional fee untuk export: Ya, Tidak, atau Sebagian. */
function feeVatLabel(insurers: Policy["insurers"]) {
  const withFee = insurers.filter((r) => (r.additionalFeePct ?? 0) > 0)
  const included = withFee.filter((r) => r.additionalFeeIncludeVat).length
  if (!withFee.length || !included) return "Tidak"
  return included === withFee.length ? "Ya" : "Sebagian"
}

export function PolicyDatabase({
  initialPolicies,
  clientOptions,
  formOptions,
  slips,
  claimCounts,
}: {
  initialPolicies: Policy[]
  clientOptions: ClientOption[]
  formOptions: PolicyFormOptions
  /** Slip yang bisa ditautkan ke polis. */
  slips: PlacingSlip[]
  /** Jumlah klaim per id polis. */
  claimCounts: Record<string, number>
}) {
  const cobItems = useCobFilterItems()
  // Nama tipe polis dari Master Data.
  const masterOptions = useFormOptions()
  const today = useToday()
  const permission = usePermission()
  const canManage = permission.canManage("/policies")
  const [, startDelete] = React.useTransition()

  const policies = initialPolicies

  // Downstream modules (dashboard, renewal notice, claims) still read the store.
  React.useEffect(() => {
    store.replace("policies", initialPolicies)
  }, [initialPolicies])

  // /policies?policy=<id>, misalnya dari detail client (MoM review Phase 1, 17 November 2026):
  // tabel disaring ke nomor polisnya, dan role yang boleh kelola langsung melihat form polisnya.
  const searchParams = useSearchParams()
  const linkedId = searchParams.get("policy")
  const linked = linkedId ? (initialPolicies.find((p) => p.id === linkedId) ?? null) : null

  const [query, setQuery] = React.useState(linked?.policyNo ?? "")
  const [cob, setCob] = React.useState("all")
  const [status, setStatus] = React.useState("all")
  const [fileFilter, setFileFilter] = React.useState("all")
  // Bulan atau tahun polis dicatat di sistem (Agus, 3 Desember 2026).
  const [created, setCreated] = React.useState(ALL_CREATED)
  const createdItems = React.useMemo(
    () => createdPeriodItems(policies.map((p) => p.createdDate)),
    [policies]
  )
  // Bulan yang polis terakhirnya baru dihapus tidak lagi ada di pilihan.
  const createdPeriod = createdItems.some((i) => i.value === created) ? created : ALL_CREATED
  const [tab, setTab] = React.useState<"all" | PolicyType>("all")
  const [form, setForm] = React.useState<FormState | null>(() =>
    linked && canManage ? { key: 1, policy: linked } : null
  )
  const [filesFor, setFilesFor] = React.useState<string | null>(null)
  const [participantsFor, setParticipantsFor] = React.useState<string | null>(null)
  const [uploadFor, setUploadFor] = React.useState<string | null>(null)
  // Upload polis format Per Polis (Agus dan Harry, 2 Desember 2026).
  const [importOpen, setImportOpen] = React.useState(false)
  const importContext = React.useMemo(
    () => ({
      cobs: masterOptions.cobs,
      insurers: formOptions.insurers,
      currencies: formOptions.currencies.map((c) => c.code),
      paymentModels: formOptions.paymentModels,
      cobOjkClasses: formOptions.cobOjkClasses.filter((c) => c.isActive),
      placementLocations: formOptions.placementLocations.filter((l) => l.isActive),
      sources: masterOptions.sources,
      clients: clientOptions,
      policies,
      // NEW bersertifikat di bawah polis MOP adalah deklarasi; di polis lain, bagian polis.
      mopPolicyNos: policies
        .filter((p) => isOpenCoverMaster(p, (id) => slips.find((s) => s.id === id)))
        .map((p) => p.policyNo),
      // Bulan produksi yang sudah ditutup hanya untuk Admin (cut off tanggal 5).
      today,
      admin: permission.roles.includes("admin"),
    }),
    [masterOptions.cobs, masterOptions.sources, formOptions, clientOptions, policies, slips, today, permission.roles]
  )

  const uploadMaster = uploadFor ? (policies.find((p) => p.id === uploadFor) ?? null) : null
  const existingNos = React.useMemo(
    () => new Set(policies.map((p) => p.policyNo.toLowerCase())),
    [policies]
  )
  const savedNos = React.useMemo(
    () =>
      new Set(
        policies
          .filter((p) => uploadFor && p.parentPolicyId === uploadFor && p.type === "Deklarasi")
          .map((p) => p.policyNo.toLowerCase())
      ),
    [policies, uploadFor]
  )

  const openForm = (policy: Policy | null, preset?: Partial<Policy>) =>
    // Key baru setiap kali form dibuka supaya isiannya selalu mulai dari data terbaru.
    setForm((prev) => ({ key: (prev?.key ?? 0) + 1, policy, preset }))

  const base = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    return policies.filter((p) => {
      if (cob !== "all" && p.cob !== cob) return false
      if (status !== "all" && policyStatus(p, today) !== status) return false
      if (
        fileFilter !== "all" &&
        (fileFilter === "uploaded") !== Boolean(latestPolicyFile(p.files, "Policy"))
      )
        return false
      if (!inCreatedPeriod(p.createdDate, createdPeriod)) return false
      if (!q) return true
      // No. polis sebelumnya atau no. polis induk yang belum ada di sistem ikut dicari.
      return [p.policyNo, p.insuredName, p.insurer, p.riskLocation, p.previousPolicyNo ?? ""].some(
        (v) => v.toLowerCase().includes(q)
      )
    })
  }, [policies, query, cob, status, fileFilter, createdPeriod, today])

  const rows = tab === "all" ? base : base.filter((p) => p.type === tab)
  const totalPremium = rows.reduce((a, p) => a + premiumIdr(p), 0)
  const policyNoById = new Map(policies.map((p) => [p.id, p.policyNo]))
  const policyById = new Map(policies.map((p) => [p.id, p]))
  const paymentModelName = new Map(formOptions.paymentModels.map((m) => [m.id, m.name]))
  // Model pembayaran premi diisi di polis Baru dan Renewal; endorsement, pembatalan, dan deklarasi
  // mengikuti polis induknya (Harry, 4 Desember 2026).
  const paymentModelOf = (p: Policy) => {
    let current: Policy | undefined = p
    for (let depth = 0; current && depth < 3; depth++) {
      if (current.type === "Baru" || current.type === "Renewal") {
        return current.paymentModelId ? (paymentModelName.get(current.paymentModelId) ?? "") : ""
      }
      current = current.parentPolicyId ? policyById.get(current.parentPolicyId) : undefined
    }
    return ""
  }
  // Polis nota EF MAG; perubahan dan deklarasi yang kosong ikut polis induk (4 Desember 2026).
  const efNoteOf = (p: Policy) => {
    const parent = p.parentPolicyId ? policyById.get(p.parentPolicyId) : undefined
    const id =
      p.efNotePolicyId ||
      (p.type !== "Baru" && p.type !== "Renewal" ? parent?.efNotePolicyId : null)
    return id ? (policyNoById.get(id) ?? "") : ""
  }
  // "renewal dari …", "endorsement …", atau "pembatalan …" di bawah no. polis.
  const parentNote = (p: Policy) =>
    parentPolicyNote({
      type: p.type,
      previousPolicyNo: p.previousPolicyNo,
      parentPolicyNo: p.parentPolicyId ? (policyNoById.get(p.parentPolicyId) ?? "—") : null,
    })

  const {
    page,
    pageSize,
    totalItems,
    paginatedItems: paginatedRows,
    setPage,
    setPageSize,
  } = usePagination(rows, 10)

  function actionsFor(p: Policy): RowAction[] {
    // Peserta PA grup: polis General Accident, termasuk endorsement-nya.
    const participantsAction: RowAction[] =
      p.cob === "General Accident"
        ? [
            {
              label: p.participantCount
                ? `Peserta (${p.participantCount.toLocaleString("id-ID")})`
                : "Peserta",
              icon: Users,
              onSelect: () => setParticipantsFor(p.id),
            },
          ]
        : []
    // Cetak endorsement dan pembatalan mengikuti contoh EDM 01 (10 November 2026).
    const printAction: RowAction[] =
      p.type === "Endorsement" || p.type === "Cancellation"
        ? [
            {
              label: p.type === "Cancellation" ? "Cetak cancellation slip" : "Cetak endorsement slip",
              icon: Printer,
              render: <Link href={`/policies/endorsement/${p.id}`} />,
            },
          ]
        : []
    if (!canManage) {
      return [
        ...printAction,
        {
          label: "Berkas polis",
          icon: FileText,
          onSelect: () => setFilesFor(p.id),
        },
        ...participantsAction,
      ]
    }

    const claimCount = claimCounts[p.id] ?? 0
    const childCount = policies.filter((x) => x.parentPolicyId === p.id).length
    const blocked = claimCount > 0 || childCount > 0
    // Polis yang sudah dibatalkan tidak di-renew atau di-endorse lagi.
    const renewable = SHOW_RENEWAL_ENDORSEMENT_ACTIONS && isRenewable(p)
    const actions: RowAction[] = [
      { label: "Edit polis", icon: Pencil, onSelect: () => openForm(p) },
      ...printAction,
      {
        label: "Berkas polis",
        icon: FileText,
        onSelect: () => setFilesFor(p.id),
      },
      ...participantsAction,
    ]
    if (renewable) {
      actions.push(
        {
          label: "Buat renewal",
          icon: RefreshCcw,
          onSelect: () =>
            openForm(null, {
              type: "Renewal",
              parentPolicyId: p.id,
              clientId: p.clientId,
              insuredName: p.insuredName,
              insurer: p.insurer,
              insurers: p.insurers,
              cob: p.cob,
              typeOfCover: p.typeOfCover,
              currency: p.currency,
              riskLocation: p.riskLocation,
              brokeragePct: p.brokeragePct,
              cobOjkClassId: p.cobOjkClassId,
              placementLocationId: p.placementLocationId,
              sourceId: p.sourceId ?? null,
              paymentModelId: p.paymentModelId ?? null,
              groupingInsured: p.groupingInsured,
              sumInsured: p.sumInsured,
              inceptionDate: p.expiryDate,
              expiryDate: addMonths(p.expiryDate, 12),
            }),
        },
        {
          label: "Buat endorsement",
          icon: FilePlus2,
          onSelect: () =>
            openForm(null, {
              type: "Endorsement",
              parentPolicyId: p.id,
              clientId: p.clientId,
              insuredName: p.insuredName,
              insurer: p.insurer,
              insurers: p.insurers,
              cob: p.cob,
              typeOfCover: p.typeOfCover,
              currency: p.currency,
              riskLocation: p.riskLocation,
              brokeragePct: p.brokeragePct,
              cobOjkClassId: p.cobOjkClassId,
              placementLocationId: p.placementLocationId,
              sourceId: p.sourceId ?? null,
              groupingInsured: p.groupingInsured,
              expiryDate: p.expiryDate,
            }),
        }
      )
    }
    // Deklarasi MOP dicatat di bawah polis induknya (Agus, 16 November 2026).
    if (!p.cancelled && isOpenCoverMaster(p, (id) => slips.find((s) => s.id === id))) {
      actions.push(
        {
          label: "Tambah deklarasi",
          icon: FilePlus2,
          onSelect: () => openForm(null, { ...declarationPreset(p), inceptionDate: today }),
        },
        // Banyak pengiriman sekaligus dari Excel (Agus, 17 November 2026).
        {
          label: "Upload deklarasi (Excel)",
          icon: FileSpreadsheet,
          onSelect: () => setUploadFor(p.id),
        }
      )
    }
    actions.push({
      label: blocked ? "Hapus (masih dipakai)" : "Hapus polis",
      icon: Trash2,
      destructive: true,
      disabled: blocked,
      confirm: {
        title: `Hapus polis ${p.policyNo}?`,
        description:
          "Polis dan riwayat softcopy-nya dihapus dari database. Tindakan ini tidak bisa dibatalkan.",
        actionLabel: "Hapus",
      },
      onSelect: () =>
        startDelete(async () => {
          const res = await deletePolicyAction(p.id)
          if (!res.ok) {
            toast.error("Gagal menghapus polis", { description: res.error })
            return
          }
          store.remove("policies", p.id)
          toast.success("Polis dihapus", { description: p.policyNo })
        }),
    })
    return actions
  }

  const exportSpec: ExportSpec<Policy> = {
    filename: "polis-lch",
    sheet: "Polis",
    rows,
    columns: [
      { header: "No. Polis", value: (p) => p.policyNo },
      { header: "Tipe", value: (p) => p.type },
      { header: "Endorsement Ke", value: (p) => p.endorsementSeq ?? "" },
      {
        header: "Polis Sebelumnya / Induk",
        value: (p) =>
          (p.parentPolicyId ? policyNoById.get(p.parentPolicyId) : p.previousPolicyNo) ?? "",
      },
      { header: "Tertanggung", value: (p) => p.insuredName, width: 36 },
      { header: "Asuransi", value: (p) => p.insurer, width: 36 },
      { header: "COB", value: (p) => p.cob },
      { header: "Mulai", value: (p) => p.inceptionDate, type: "date" },
      { header: "Berakhir", value: (p) => p.expiryDate, type: "date" },
      // Dasar Rekap Produksi, cut off tanggal 5 bulan berikutnya (4 Desember 2026).
      { header: "Bulan Produksi", value: (p) => p.productionMonth ?? "" },
      { header: "Mata Uang", value: (p) => p.currency },
      { header: "Sum Insured", value: (p) => p.sumInsured, type: "money" },
      { header: "Gross Premium", value: (p) => grossPremium(p), type: "money" },
      { header: "Diskon", value: (p) => p.discountAmount ?? 0, type: "money" },
      // Additional discount Quotation, beban LCH (Agus, 25 November 2026).
      {
        header: "Additional Discount (%)",
        value: (p) => (p.additionalDiscountPct ? p.additionalDiscountPct / 100 : null),
        type: "number",
        numFmt: "0.00%",
      },
      {
        header: "Additional Discount",
        // Termasuk admin cost dan stamp duty bila polis dibayar penuh LCH (26 November 2026).
        value: (p) => (p.additionalDiscountPct ? policyAdditionalDiscount(p) : null),
        type: "money",
      },
      // Premi installment (Agus, 20 November 2026).
      { header: "Pembayaran Premi", value: (p) => installmentLabel(p.premiumInstallments) },
      {
        header: "Jadwal Cicilan",
        value: (p) => installmentScheduleText(p),
        width: 48,
      },
      // Via rekening LCH atau langsung ke asuransi (Harry, 4 Desember 2026).
      { header: "Model Pembayaran Premi", value: (p) => paymentModelOf(p), width: 24 },
      // EF MAG yang dibayar lewat nota manual atas nama polis lain (Rekap Produksi versi 2).
      { header: "Polis Nota EF MAG", value: (p) => efNoteOf(p), width: 30 },
      // Deklarasi MOP: premi tagihan ke klien dan margin (Agus, 22 November 2026).
      { header: "Premi Tagihan ke Klien", value: (p) => p.clientPremium ?? null, type: "money" },
      { header: "Margin", value: (p) => declarationMargin(p), type: "money" },
      {
        header: "Brokerage (%)",
        value: (p) => p.brokeragePct,
        type: "percent",
      },
      { header: "Brokerage incl. VAT", value: (p) => (p.includeVat ? "Ya" : "Tidak") },
      // Sharing brokerage ke LCH Singapore (Agus, 22 November 2026).
      {
        header: "Sharing Komisi LCH SG (%)",
        value: (p) => p.commissionShareSgPct || null,
        type: "percent",
      },
      // Referral fee dari brokerage, persen atau nominal (Agus, 4 Desember 2026).
      {
        header: "Referral Fee (%)",
        value: (p) => p.referralFeePct || null,
        type: "percent",
      },
      {
        header: "Referral Fee",
        value: (p) => p.referralFeeAmount || null,
        type: "money",
      },
      { header: "Penerima Referral Fee", value: (p) => p.referralFeeRecipient ?? "" },
      // Persen per asuransi tertimbang share; nominal = premi × persen (Harry, 12 November 2026).
      {
        header: "Additional Fee (%)",
        value: (p) => p.additionalFeePct ?? 0,
        type: "percent",
      },
      {
        header: "Additional Fee",
        value: (p) => p.additionalFee ?? 0,
        type: "money",
      },
      // Status PPN fee per asuransi: Sebagian kalau berbeda antar asuransi.
      { header: "Fee incl. VAT", value: (p) => feeVatLabel(p.insurers) },
      { header: "Status", value: (p) => policyStatus(p, today) },
      { header: "Lokasi Risiko", value: (p) => p.riskLocation, width: 40 },
      { header: "Remarks", value: (p) => p.remarks ?? "", width: 40 },
      {
        header: "Berkas Polis",
        value: (p) => (latestPolicyFile(p.files, "Policy") ? "Sudah diunggah" : "Belum diunggah"),
      },
    ],
  }

  const filesPolicy = filesFor
    ? (policies.find((p) => p.id === filesFor) ?? null)
    : null

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Policy Database"
        description="Database polis asuransi beserta softcopy dokumen"
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload data-icon="inline-start" />
                Upload Excel
              </Button>
              <Button onClick={() => openForm(null)}>
                <Plus data-icon="inline-start" />
                Tambah Polis
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-4">
        <div className="no-print flex flex-wrap items-center gap-2">
          <SearchInput
            value={query}
            onValueChange={setQuery}
            placeholder="Cari no. polis, tertanggung, asuransi…"
          />
          <Select
            items={cobItems}
            value={cob}
            onValueChange={(v) => setCob(v as string)}
          >
            <SelectTrigger
              size="sm"
              className="w-42"
              aria-label="Filter COB"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {cobItems.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select
            items={STATUS_ITEMS}
            value={status}
            onValueChange={(v) => setStatus(v as string)}
          >
            <SelectTrigger
              size="sm"
              className="w-37.5"
              aria-label="Filter status"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {STATUS_ITEMS.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select
            items={POLICY_FILE_ITEMS}
            value={fileFilter}
            onValueChange={(v) => setFileFilter(v as string)}
          >
            <SelectTrigger
              size="sm"
              className="w-50"
              aria-label="Filter berkas polis"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {POLICY_FILE_ITEMS.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select
            items={createdItems}
            value={createdPeriod}
            onValueChange={(v) => setCreated(v as string)}
          >
            <SelectTrigger
              size="sm"
              className="w-48"
              aria-label="Filter bulan dan tahun dibuat"
            >
              <SelectValue>{createdPeriodText(createdPeriod)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {createdItems.map((i) => (
                  <SelectItem key={i.value} value={i.value}>
                    {i.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <ExportButtons className="ml-auto" spec={exportSpec} />
        </div>

        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as "all" | PolicyType)}
          className="flex flex-col gap-4"
        >
          <TabsList className="no-print max-w-full overflow-x-auto">
            <TabsTrigger value="all">Semua ({base.length})</TabsTrigger>
            {fixedLookupItems(masterOptions.systemLookups.policy_type, POLICY_TYPE_CODES)
              // Tipe yang dinonaktifkan tetap tampil selama masih ada polisnya.
              .concat(
                POLICY_TYPES.filter(
                  (t) =>
                    base.some((p) => p.type === t) &&
                    !masterOptions.systemLookups.policy_type.some(
                      (r) => r.code === POLICY_TYPE_CODES[t]
                    ) &&
                    masterOptions.systemLookups.policy_type.length > 0
                ).map((t) => ({ label: t, value: t }))
              )
              .map((t) => (
                <TabsTrigger key={t.value} value={t.value}>
                  {t.label} ({base.filter((p) => p.type === t.value).length})
                </TabsTrigger>
              ))}
          </TabsList>

          <TabsContent value={tab}>
            <Card className="gap-0 overflow-hidden py-0">
              <Table className="min-w-[840px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className={ACTION_COL_CLASS}>
                      <span className="sr-only">Aksi</span>
                    </TableHead>
                    <TableHead>No. Polis</TableHead>
                    <TableHead>Tertanggung</TableHead>
                    <TableHead>COB</TableHead>
                    <TableHead>Periode</TableHead>
                    <TableHead className="text-right">Gross Premium</TableHead>
                    <TableHead>Tipe</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="pr-4">Berkas</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.length === 0 ? (
                    <TableEmpty
                      colSpan={9}
                      message="Tidak ada polis yang cocok"
                    />
                  ) : (
                    paginatedRows.map((p) => {
                      // Kelengkapan dihitung dari tiga jenis utama; Slip dari luar
                      // sistem hanya disebut di keterangan.
                      const kinds = MAIN_POLICY_FILE_KINDS.map((k) => ({
                        ...k,
                        latest: latestPolicyFile(p.files, k.kind),
                      }))
                      const uploaded = kinds.filter((k) => k.latest)
                      const slipFile = latestPolicyFile(p.files, "Slip")
                      return (
                        <TableRow key={p.id}>
                          <TableCell className={ACTION_COL_CLASS}>
                            <RowActions actions={actionsFor(p)} />
                          </TableCell>
                          <TableCell className="tabular font-medium">
                            {p.policyNo}
                            {parentNote(p) ? (
                              <span className="block text-xs font-normal text-muted-foreground">
                                {parentNote(p)}
                              </span>
                            ) : null}
                            {p.remarks ? (
                              <span
                                className="block max-w-56 truncate text-xs font-normal text-muted-foreground"
                                title={p.remarks}
                              >
                                {p.remarks}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="max-w-50">
                            <p className="truncate">{p.insuredName}</p>
                            <p className="truncate text-xs text-muted-foreground">
                              {p.insurer}
                            </p>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {p.cob}
                          </TableCell>
                          <TableCell className="tabular">
                            {dateShort(p.inceptionDate)}
                            <span className="block text-xs text-muted-foreground">
                              s/d {dateShort(p.expiryDate)}
                            </span>
                          </TableCell>
                          {/* Gross Premium = premi sebelum diskon; diskon tampil di bawahnya (Team LCH, 19 November 2026). */}
                          <TableCell
                            className={
                              grossPremium(p) < 0
                                ? "tabular text-right font-medium text-destructive"
                                : "tabular text-right font-medium"
                            }
                          >
                            {money(grossPremium(p), p.currency)}
                            {p.discountAmount ? (
                              <span className="block text-xs font-normal text-muted-foreground">
                                Diskon {money(p.discountAmount, p.currency)}
                              </span>
                            ) : null}
                            {/* Margin deklarasi MOP: premi tagihan ke klien − premi ke asuransi. */}
                            {declarationMargin(p) ? (
                              <span className="block text-xs font-normal text-muted-foreground">
                                Margin {money(declarationMargin(p)!, p.currency)}
                              </span>
                            ) : null}
                            <InstallmentSchedule policy={p} today={today} />
                          </TableCell>
                          <TableCell>
                            <StatusBadge
                              status={p.type}
                              label={fixedLookupLabel(
                                masterOptions.systemLookups.policy_type,
                                POLICY_TYPE_CODES,
                                p.type
                              )}
                            />
                            {p.endorsementSeq ? (
                              <span className="tabular ml-1.5 text-xs text-muted-foreground">
                                ke-{p.endorsementSeq}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <StatusBadge status={policyStatus(p, today)} />
                          </TableCell>
                          <TableCell className="pr-4">
                            {uploaded.length ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="-mx-2 h-7 text-primary"
                                onClick={() => setFilesFor(p.id)}
                                title={[
                                  ...kinds.map((k) =>
                                    k.latest
                                      ? `${k.label} v${k.latest.version}`
                                      : `${k.label} belum ada`
                                  ),
                                  ...(slipFile ? [`Slip v${slipFile.version}`] : []),
                                ].join(" · ")}
                              >
                                <FileText data-icon="inline-start" />
                                {uploaded.length}/{kinds.length}
                              </Button>
                            ) : (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="-mx-2 h-7 text-muted-foreground"
                                onClick={() => setFilesFor(p.id)}
                              >
                                Upload
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </Card>

            <div className="mt-3">
              <TablePagination
                page={page}
                pageSize={pageSize}
                totalItems={totalItems}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                itemName="polis"
              />
            </div>
          </TabsContent>
        </Tabs>

        <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
          <span>
            Total Gross Premium (setara IDR):{" "}
            <span className="tabular font-medium text-foreground">
              {rupiah(totalPremium)}
            </span>
          </span>
        </div>
      </div>

      {form ? (
        <PolicyForm
          key={form.key}
          open
          onOpenChange={(open) => {
            if (!open) {
              setForm(null)
              // Parameter policy dibuang supaya refresh tidak membuka form lagi; saringannya tetap.
              if (linkedId) window.history.replaceState(null, "", "/policies")
            }
          }}
          policy={form.policy}
          preset={form.preset}
          clientOptions={clientOptions}
          formOptions={formOptions}
          policies={policies}
          slips={slips}
        />
      ) : null}
      <PolicyFilesSheet
        policy={filesPolicy}
        onOpenChange={(open) => {
          if (!open) setFilesFor(null)
        }}
      />
      <PolicyParticipantsSheet
        policy={participantsFor ? (policies.find((p) => p.id === participantsFor) ?? null) : null}
        onOpenChange={(open) => {
          if (!open) setParticipantsFor(null)
        }}
      />
      {importOpen ? (
        <PolicyUpload context={importContext} open onOpenChange={setImportOpen} />
      ) : null}
      {uploadMaster ? (
        <DeclarationUpload
          key={uploadMaster.id}
          master={uploadMaster}
          slip={slips.find((s) => s.id === uploadMaster.placingSlipId) ?? null}
          existingNos={existingNos}
          savedNos={savedNos}
          open
          onOpenChange={(open) => {
            if (!open) setUploadFor(null)
          }}
        />
      ) : null}
    </div>
  )
}
