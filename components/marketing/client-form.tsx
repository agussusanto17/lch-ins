"use client"

import * as React from "react"
import { FileUp, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import * as z from "zod"

import {
  createClientAction,
  discardClientUploadAction,
  updateClientAction,
} from "@/app/(app)/marketing/actions"
import { uploadInParts } from "@/lib/upload-client"
import { FormDrawer } from "@/components/shared/form-drawer"
import { SearchSelect, SelectInput, TextField } from "@/components/shared/form-fields"
import { useFormOptions } from "@/components/shared/form-options-provider"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  CLIENT_STATUSES,
  type Client,
  type ClientAddress,
  type ClientBranch,
  type ClientDocument,
  type ClientStatus,
  type ClientType,
} from "@/lib/data"
import { todayIso } from "@/lib/date"
import {
  CLIENT_BRANCH_CODES,
  CLIENT_TYPE_CODES,
  cobLabels,
  dynamicLookupItems,
  fixedLookupItems,
  groupingInsuredItems,
  withCurrent,
  type FormOptions,
} from "@/lib/form-options"
import { newId, store } from "@/lib/store"
import { compressImage } from "@/lib/image-compress"
import { UPLOAD_ACCEPT, UPLOAD_HINT, uploadProblem } from "@/lib/uploads"
import {
  email,
  nik,
  npwp,
  requiredText,
  validate,
  type FieldErrors,
} from "@/lib/validation"

type Draft = Omit<Client, "id" | "createdAt"> & {
  id: string | null
  createdAt: string
}

/**
 * Nilai bawaan form. Pilihan yang diminta dipakai bila masih ada di master
 * (tanpa membedakan huruf besar-kecil), kalau tidak pilihan pertama.
 */
function pick(values: string[], preferred: string) {
  return (
    values.find((v) => v.toLowerCase() === preferred.toLowerCase()) ??
    values[0] ??
    preferred
  )
}

function emptyDraft(options: FormOptions): Draft {
  return {
    id: null,
    clientType: "Korporasi",
    name: "",
    npwp: "",
    idType: pick(options.lookups.id_type, "KTP"),
    idNumber: "",
    birthPlace: "",
    birthDate: "",
    contactPerson: "",
    contactPersonIdNumber: "",
    email: "",
    phone: "",
    incomeSource: "",
    insurancePurpose: "",
    insurancePurposeNote: "",
    kycDate: todayIso(),
    cob: pick(cobLabels(options), "Property"),
    branch: "Jakarta",
    spilProgram: false,
    status: "Prospect",
    addresses: [
      {
        id: newId("a"),
        label: pick(options.lookups.address_type, "Alamat Korespondensi"),
        value: "",
        isPrimary: true,
      },
    ],
    documents: [],
    notes: "",
    createdAt: todayIso(),
  }
}

const schema = z
  .object({
    clientType: z.enum(["Korporasi", "Perorangan"]),
    name: requiredText("Nama"),
    npwp,
    idNumber: z.string().optional(),
    idType: z.string().optional(),
    contactPerson: z.string(),
    contactPersonIdNumber: z.string().optional(),
    email,
    phone: z
      .string()
      .trim()
      .refine(
        (v) => v === "" || /^[+\d][\d\s()-]{6,}$/.test(v),
        "Format telepon tidak valid"
      ),
    insurancePurpose: z.string().optional(),
    insurancePurposeNote: z.string().optional(),
    businessLine: z.string().optional(),
    addresses: z
      .array(
        z.object({
          label: requiredText("Jenis alamat"),
          value: requiredText("Alamat"),
        })
      )
      .min(1, "Minimal satu alamat"),
    documents: z.array(
      z.object({ type: requiredText("Jenis berkas"), fileName: z.string() })
    ),
  })
  .superRefine((d, ctx) => {
    if (d.clientType === "Korporasi" && !d.contactPerson.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["contactPerson"],
        message: "Nama PIC wajib diisi untuk klien korporasi",
      })
    }
    // KTP PIC opsional dan hanya diperiksa untuk korporasi: klien lama mengirim undefined dan di
    // perorangan isiannya tersembunyi, jadi error di situ menggagalkan simpan tanpa pesan.
    if (
      d.clientType === "Korporasi" &&
      !nik.safeParse(d.contactPersonIdNumber ?? "").success
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["contactPersonIdNumber"],
        message: "Nomor KTP harus 16 digit angka",
      })
    }
    if (
      d.clientType === "Perorangan" &&
      d.idType === "KTP" &&
      d.idNumber &&
      !/^\d{16}$/.test(d.idNumber.replace(/\s/g, ""))
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["idNumber"],
        message: "Nomor KTP harus 16 digit angka",
      })
    }
    if (d.clientType === "Korporasi" && !d.businessLine?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["businessLine"],
        message: "Pilih occupation / bisnis utama perusahaan",
      })
    }
    if (d.insurancePurpose === "Lain-lain" && !d.insurancePurposeNote?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["insurancePurposeNote"],
        message: "Jelaskan tujuan menutup asuransi",
      })
    }
  })

export function ClientForm({
  open,
  onOpenChange,
  client,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  client?: Client | null
  onSaved?: (client: Client) => void
}) {
  const options = useFormOptions()
  const { lookups } = options
  const [draft, setDraft] = React.useState<Draft>(() =>
    client ? { ...client } : emptyDraft(options)
  )
  const [errors, setErrors] = React.useState<FieldErrors>({})
  // File yang dipilih tapi belum dikirim, per id baris berkas. Dikirim saat Simpan.
  const [pendingFiles, setPendingFiles] = React.useState<Record<string, File>>({})
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const corporate = draft.clientType === "Korporasi"

  function dropPendingFile(id: string) {
    setPendingFiles((files) => {
      const next = { ...files }
      delete next[id]
      return next
    })
  }

  function removeDocument(id: string) {
    const fileId = draft.documents.find((d) => d.id === id)?.fileId
    if (fileId) void discardClientUploadAction(fileId)
    dropPendingFile(id)
    set({ documents: draft.documents.filter((d) => d.id !== id) })
  }

  function patchAddress(id: string, patch: Partial<ClientAddress>) {
    set({
      addresses: draft.addresses.map((a) =>
        a.id === id
          ? { ...a, ...patch }
          : patch.isPrimary
            ? { ...a, isPrimary: false }
            : a
      ),
    })
  }

  function patchDocument(id: string, patch: Partial<ClientDocument>) {
    set({
      documents: draft.documents.map((d) =>
        d.id === id ? { ...d, ...patch } : d
      ),
    })
  }

  async function submit() {
    // Duplicate names are rejected by the server, which checks the real client table.
    const result = validate(schema, draft)
    setErrors(result.errors)
    if (!result.ok) return false

    // Upload KYC per potongan; file staged dibuang jika penyimpanan klien gagal.
    const fileIds: Record<string, string> = {}
    const staged: Array<{ documentId: string; fileId: string }> = []
    const discardStaged = async () => {
      await Promise.all(
        staged.map(({ fileId }) => discardClientUploadAction(fileId).catch(() => undefined))
      )
      const ids = new Set(staged.map(({ documentId }) => documentId))
      setDraft((dr) => ({
        ...dr,
        documents: dr.documents.map((x) =>
          ids.has(x.id) ? { ...x, fileId: undefined } : x
        ),
      }))
    }
    for (const d of draft.documents) {
      const file = pendingFiles[d.id]
      if (!file) continue
      const res = await uploadInParts(file, "client_document")
      if (!res.ok || !res.data) {
        await discardStaged()
        toast.error(`Gagal mengunggah ${file.name}`, { description: res.error })
        return false
      }
      const fileId = res.data.id
      fileIds[d.id] = fileId
      staged.push({ documentId: d.id, fileId })
      setDraft((dr) => ({
        ...dr,
        documents: dr.documents.map((x) =>
          x.id === d.id ? { ...x, fileId } : x
        ),
      }))
    }

    const addresses = draft.addresses.some((a) => a.isPrimary)
      ? draft.addresses
      : draft.addresses.map((a, i) => ({ ...a, isPrimary: i === 0 }))

    const payload = {
      clientType: draft.clientType,
      name: draft.name.trim(),
      npwp: draft.npwp || null,
      idType: corporate ? null : draft.idType || null,
      idNumber: corporate ? null : draft.idNumber || null,
      birthPlace: corporate ? null : draft.birthPlace || null,
      birthDate: !corporate && draft.birthDate ? draft.birthDate : null,
      contactPerson: corporate
        ? draft.contactPerson || null
        : draft.contactPerson || draft.name.trim(),
      contactPersonIdNumber: corporate
        ? draft.contactPersonIdNumber || null
        : null,
      email: draft.email || null,
      phone: draft.phone || null,
      incomeSource: corporate ? null : draft.incomeSource || null,
      insurancePurpose: draft.insurancePurpose || null,
      insurancePurposeNote: draft.insurancePurposeNote || null,
      kycDate: draft.kycDate || null,
      businessLine: draft.businessLine || null,
      groupingInsured: draft.groupingInsured || null,
      // Perorangan selalu Jakarta; server memakai aturan yang sama.
      branch: corporate ? (draft.branch ?? "Jakarta") : "Jakarta",
      spilProgram: Boolean(draft.spilProgram),
      status: draft.status,
      notes: draft.notes || null,
      addresses: addresses.map((a) => ({
        id: a.id,
        label: a.label,
        value: a.value,
        isPrimary: a.isPrimary,
      })),
      documents: draft.documents
        .filter((d) => d.fileName)
        .map((d) => ({
          id: d.id,
          type: d.type,
          fileName: d.fileName,
          fileId: fileIds[d.id] ?? d.fileId,
        })),
    }

    if (draft.id) {
      const res = await updateClientAction(draft.id, payload)
      if (!res.ok || !res.data) {
        await discardStaged()
        toast.error(res.error || "Gagal memperbarui data klien")
        return false
      }
      const record = res.data
      for (const { documentId } of staged) dropPendingFile(documentId)
      store.upsert("clients", record)
      toast.success("Data klien diperbarui", { description: record.name })
      onSaved?.(record)
      onOpenChange(false)
      return true
    } else {
      const res = await createClientAction(payload)
      if (!res.ok || !res.data) {
        await discardStaged()
        toast.error(res.error || "Gagal menambahkan klien baru")
        return false
      }
      const record = res.data
      for (const { documentId } of staged) dropPendingFile(documentId)
      store.upsert("clients", record)
      toast.success("Klien tersimpan", { description: record.name })
      onSaved?.(record)
      onOpenChange(false)
      return true
    }
  }

  return (
    <FormDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={client ? "Edit Klien" : "Tambah Klien Baru"}
      description="Mengikuti form KYC LCH. Field bertanda * wajib diisi."
      onSubmit={submit}
    >
      <FieldGroup>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Tipe Klien</p>
          <ToggleGroup
            value={[draft.clientType]}
            onValueChange={(v) => {
              const next = (v as string[])[0] as ClientType | undefined
              if (next) set({ clientType: next })
            }}
            aria-label="Tipe klien"
          >
            {/* Tipe klien menentukan isian KYC; namanya dari Master Data. */}
            {fixedLookupItems(
              options.systemLookups.client_type,
              CLIENT_TYPE_CODES,
              draft.clientType
            ).map((t) => (
              <ToggleGroupItem key={t.value} value={t.value}>
                {t.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            className="sm:col-span-2"
            label={corporate ? "Nama Perusahaan" : "Nama Lengkap"}
            required
            autoFocus
            value={draft.name}
            onChange={(v) => set({ name: v })}
            placeholder={
              corporate ? "PT Contoh Sejahtera" : "Sesuai kartu identitas"
            }
            error={errors.name}
          />
          {/* Menggantikan COB utama (MoM review Phase 1, 17 November 2026, poin 2). */}
          <SelectInput
            label="Occupation / Bisnis Utama"
            required={corporate}
            items={withCurrent(options.lookups.business_line, draft.businessLine)}
            value={draft.businessLine ?? ""}
            onValueChange={(v) => set({ businessLine: v || undefined })}
            placeholder="Pilih bidang usaha"
            error={errors.businessLine}
          />
          <SelectInput
            label="Status"
            required
            items={dynamicLookupItems(
              options.systemLookups.client_status,
              CLIENT_STATUSES,
              draft.status
            )}
            value={draft.status}
            onValueChange={(v) => set({ status: v as ClientStatus })}
          />
          {/* Cabang klien korporasi, untuk report (MoM review Phase 1, 17 November 2026). */}
          {corporate ? (
            <SelectInput
              label="Cabang"
              required
              description="Menjadi isian awal Source di placing slip."
              items={fixedLookupItems(
                options.systemLookups.client_branch,
                CLIENT_BRANCH_CODES,
                draft.branch
              )}
              value={draft.branch ?? "Jakarta"}
              onValueChange={(v) => set({ branch: v as ClientBranch })}
            />
          ) : null}
          {/* Grup tertanggung dari Master Data, untuk Rekap Produksi dan Loss Ratio (Team LCH,
              4 Desember 2026). */}
          <SearchSelect
            label="Grouping Insured"
            description="Isian awal Grouping Insured di polis klien ini."
            items={groupingInsuredItems(options, draft.groupingInsured)}
            value={draft.groupingInsured ?? ""}
            onValueChange={(v) => set({ groupingInsured: v || undefined })}
            placeholder="Cari grup"
            emptyMessage="Grup tidak ada. Tambahkan di Master Data."
          />
          {/* Kolom spil/non spil di Rekap Produksi. Tidak ada daftar resmi, LCH menandai sendiri
              (22 November 2026). */}
          <Field orientation="horizontal" className="w-fit">
            <Switch
              id="client-spil-program"
              checked={Boolean(draft.spilProgram)}
              onCheckedChange={(v) => set({ spilProgram: Boolean(v) })}
            />
            <FieldLabel htmlFor="client-spil-program" className="font-normal">
              SPIL Program
            </FieldLabel>
          </Field>
        </div>

        <FieldSeparator>
          {corporate ? "Identitas Perusahaan" : "Identitas Tertanggung"}
        </FieldSeparator>

        {corporate ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              label="NPWP Perusahaan"
              value={draft.npwp}
              onChange={(v) => set({ npwp: v.replace(/[^0-9.-]/g, "") })}
              placeholder="00.000.000.0-000.000"
              inputMode="numeric"
              maxLength={20}
              error={errors.npwp}
            />
            <TextField
              label="Nama PIC"
              required
              value={draft.contactPerson}
              onChange={(v) => set({ contactPerson: v })}
              placeholder="Bpk. / Ibu"
              error={errors.contactPerson}
            />
            <TextField
              label="No. KTP PIC"
              value={draft.contactPersonIdNumber ?? ""}
              onChange={(v) => set({ contactPersonIdNumber: v })}
              placeholder="16 digit"
              inputMode="numeric"
              digitsOnly
              maxLength={16}
              error={errors.contactPersonIdNumber}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectInput
              label="Jenis Identitas"
              items={withCurrent(lookups.id_type, draft.idType)}
              value={draft.idType ?? ""}
              onValueChange={(v) => set({ idType: v })}
            />
            <TextField
              label="Nomor Identitas"
              value={draft.idNumber ?? ""}
              onChange={(v) => set({ idNumber: v })}
              placeholder={
                draft.idType === "KTP" ? "16 digit NIK" : "Nomor dokumen"
              }
              digitsOnly={draft.idType === "KTP"}
              maxLength={draft.idType === "KTP" ? 16 : 30}
              error={errors.idNumber}
            />
            <TextField
              label="Tempat Lahir"
              value={draft.birthPlace ?? ""}
              onChange={(v) => set({ birthPlace: v })}
              placeholder="Kota kelahiran"
            />
            <TextField
              label="Tanggal Lahir"
              type="date"
              value={draft.birthDate ?? ""}
              onChange={(v) => set({ birthDate: v })}
            />
            <TextField
              label="NPWP"
              value={draft.npwp}
              onChange={(v) => set({ npwp: v.replace(/[^0-9.-]/g, "") })}
              placeholder="Opsional"
              inputMode="numeric"
              maxLength={20}
              error={errors.npwp}
            />
            <SelectInput
              label="Sumber Penghasilan"
              items={withCurrent(lookups.income_source, draft.incomeSource)}
              value={draft.incomeSource ?? ""}
              onValueChange={(v) => set({ incomeSource: v })}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label="Email"
            type="email"
            value={draft.email}
            onChange={(v) => set({ email: v })}
            placeholder="nama@perusahaan.co.id"
            error={errors.email}
          />
          <TextField
            label="Telepon"
            type="tel"
            prefix="+62"
            value={draft.phone}
            onChange={(v) => set({ phone: v })}
            placeholder="21 555 1234 atau 812 3456 7890"
            error={errors.phone}
          />
          <SelectInput
            label="Tujuan Menutup Asuransi"
            items={withCurrent(
              lookups.insurance_purpose,
              draft.insurancePurpose
            )}
            value={draft.insurancePurpose ?? ""}
            onValueChange={(v) => set({ insurancePurpose: v })}
          />
          <TextField
            label="Tanggal KYC"
            type="date"
            value={draft.kycDate ?? ""}
            onChange={(v) => set({ kycDate: v })}
          />
          {draft.insurancePurpose === "Lain-lain" ? (
            <TextField
              className="sm:col-span-2"
              label="Keterangan tujuan"
              required
              value={draft.insurancePurposeNote ?? ""}
              onChange={(v) => set({ insurancePurposeNote: v })}
              placeholder="Contoh: Pembiayaan sindikasi, agunan kredit, dsb."
              error={errors.insurancePurposeNote}
            />
          ) : null}
        </div>

        <FieldSeparator>Alamat</FieldSeparator>

        <div className="flex flex-col gap-3">
          {errors.addresses ? (
            <p className="text-xs text-destructive">{errors.addresses}</p>
          ) : null}
          {draft.addresses.map((a, i) => (
            <div
              key={a.id}
              className="flex flex-col gap-3 rounded-xl border p-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start">
                <SelectInput
                  label="Jenis Alamat"
                  required
                  items={withCurrent(lookups.address_type, a.label)}
                  value={a.label}
                  onValueChange={(v) => patchAddress(a.id, { label: v })}
                  error={errors[`addresses.${i}.label`]}
                />
                <TextField
                  label="Telepon"
                  type="tel"
                  prefix="+62"
                  value={a.phone ?? ""}
                  placeholder="21 555 1234"
                  onChange={(v) => patchAddress(a.id, { phone: v })}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Hapus alamat"
                  className="sm:mt-7 text-muted-foreground hover:text-destructive"
                  disabled={draft.addresses.length === 1}
                  onClick={() =>
                    set({
                      addresses: draft.addresses.filter((x) => x.id !== a.id),
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
              <TextField
                label="Alamat Lengkap"
                required
                multiline
                rows={2}
                value={a.value}
                placeholder="Jl. Jend. Sudirman Kav. …, Gedung …, Lantai …"
                onChange={(v) => patchAddress(a.id, { value: v })}
                error={errors[`addresses.${i}.value`]}
              />
              {/* Radio terlalu kecil untuk diklik. Mematikan semua switch tetap
                  aman: saat simpan, alamat pertama dijadikan utama. */}
              <Field orientation="horizontal" className="w-fit">
                <Switch
                  id={`primary-${a.id}`}
                  checked={Boolean(a.isPrimary)}
                  onCheckedChange={(v) =>
                    patchAddress(a.id, { isPrimary: Boolean(v) })
                  }
                />
                <FieldLabel htmlFor={`primary-${a.id}`} className="font-normal">
                  Alamat utama
                </FieldLabel>
              </Field>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() =>
              set({
                addresses: [
                  ...draft.addresses,
                  {
                    id: newId("a"),
                    label:
                      lookups.address_type.find(
                        (t) => !draft.addresses.some((x) => x.label === t)
                      ) ??
                      lookups.address_type[0] ??
                      "",
                    value: "",
                  },
                ],
              })
            }
          >
            <Plus data-icon="inline-start" />
            Tambah alamat
          </Button>
        </div>

        <FieldSeparator>Berkas KYC</FieldSeparator>

        <div className="flex flex-col gap-2">
          {draft.documents.map((d, i) => (
            <div
              key={d.id}
              className="grid grid-cols-1 gap-2 rounded-xl border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center"
            >
              <SelectInput
                label="Jenis Berkas"
                items={withCurrent(lookups.client_document_type, d.type)}
                value={d.type}
                onValueChange={(v) => patchDocument(d.id, { type: v })}
                error={errors[`documents.${i}.type`]}
              />
              <label className="flex min-w-0 cursor-pointer flex-col gap-1.5">
                <span className="text-sm font-medium">File</span>
                <input
                  type="file"
                  accept={UPLOAD_ACCEPT}
                  className="peer sr-only"
                  onChange={async (e) => {
                    const picked = e.target.files?.[0]
                    e.target.value = ""
                    if (!picked) return
                    const file = await compressImage(picked)
                    const problem = uploadProblem(file)
                    if (problem) {
                      toast.error(`${file.name} tidak bisa diunggah`, {
                        description: problem,
                      })
                      return
                    }
                    if (d.fileId) void discardClientUploadAction(d.fileId)
                    setPendingFiles((files) => ({ ...files, [d.id]: file }))
                    patchDocument(d.id, {
                      fileName: file.name,
                      uploadedAt: todayIso(),
                      url: undefined,
                      fileId: undefined,
                    })
                  }}
                />
                {/* Tampil seperti Input: pil, cincin fokus di kotaknya sendiri. */}
                <span className="flex h-9 items-center gap-2 truncate rounded-4xl border border-transparent bg-input/50 px-3 text-sm transition-[color,box-shadow] peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-focus-visible:ring-ring/30">
                  <FileUp className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">
                    {d.fileName || "Pilih file…"}
                  </span>
                </span>
              </label>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Hapus berkas"
                className="self-end text-muted-foreground hover:text-destructive"
                onClick={() => removeDocument(d.id)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() =>
              set({
                documents: [
                  ...draft.documents,
                  {
                    id: newId("d"),
                    type: pick(
                      lookups.client_document_type,
                      corporate ? "Copy NPWP" : "Copy KTP, SIM, atau paspor"
                    ),
                    fileName: "",
                    uploadedAt: todayIso(),
                  },
                ],
              })
            }
          >
            <Plus data-icon="inline-start" />
            Tambah berkas
          </Button>
          <p className="text-xs text-muted-foreground">
            {UPLOAD_HINT} Berkas tanpa file tidak ikut disimpan.
          </p>
        </div>

        <TextField
          label="Catatan"
          multiline
          rows={2}
          value={draft.notes ?? ""}
          onChange={(v) => set({ notes: v })}
          placeholder="Catatan internal (opsional)"
        />
      </FieldGroup>
    </FormDrawer>
  )
}
