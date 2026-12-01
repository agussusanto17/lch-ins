"use client"

import * as React from "react"
import { Download, FileSpreadsheet, Plus, Search, Trash2, Upload } from "lucide-react"
import { toast } from "sonner"

import { TablePagination } from "@/components/shared/table-pagination"
import { UploadSummary } from "@/components/shared/upload-summary"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { NumberInput } from "@/components/ui/number-input"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { SlipParticipant } from "@/lib/data/types"
import { money } from "@/lib/format"
import {
  HEALTH_PARTICIPANT_KEYS,
  PARTICIPANT_COLUMNS,
  PARTICIPANT_LIMITS,
  PA_PARTICIPANT_KEYS,
  TRAVEL_PARTICIPANT_KEYS,
  participantsFromRows,
  participantsPerPlan,
  participantsTotal,
  type ParticipantMode,
} from "@/lib/slip-participants"

const PAGE_SIZES = [25, 50, 100]

/** Hasil impor Excel: baris dibaca, diimpor, gagal, dan kesalahannya per baris. */
type ImportSummary = { read: number; ok: number; failed: number; errors: string[] }

let idSeq = 0
const newParticipantId = () => `peserta-${Date.now().toString(36)}-${(idSeq++).toString(36)}`

/** Unduh workbook ExcelJS sebagai file .xlsx. */
async function downloadWorkbook(
  build: (wb: import("exceljs").Workbook) => void,
  filename: string
) {
  const { default: ExcelJS } = await import("exceljs")
  const wb = new ExcelJS.Workbook()
  build(wb)
  const buffer = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
  )
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Judul kolom yang berbeda per mode: paspor untuk Travel, plan untuk Health. */
const HEADER_OVERRIDES: Partial<Record<ParticipantMode, Partial<Record<string, string>>>> = {
  travel: { idNumber: "No. Identitas / Paspor" },
  health: { level: "Plan" },
}

/**
 * Kolom sheet per mode: PA kolom peserta PA; Travel nama, identitas, tanggal lahir, jenis kelamin;
 * Health ditambah hubungan dan plan.
 */
function sheetColumns(mode: ParticipantMode) {
  const keys: readonly string[] =
    mode === "pa" ? PA_PARTICIPANT_KEYS : mode === "travel" ? TRAVEL_PARTICIPANT_KEYS : HEALTH_PARTICIPANT_KEYS
  return keys.map((key) => {
    const col = PARTICIPANT_COLUMNS.find((c) => c.key === key)!
    const header = HEADER_OVERRIDES[mode]?.[key]
    return header ? { ...col, header, required: col.required || (mode === "health" && key === "level") } : col
  })
}

function participantsSheet(
  wb: import("exceljs").Workbook,
  list: readonly SlipParticipant[],
  mode: ParticipantMode = "pa"
) {
  const columns = sheetColumns(mode)
  const ws = wb.addWorksheet(mode === "travel" ? "Tertanggung" : "Peserta")
  ws.columns = columns.map((c) => ({
    header:
      c.required && (mode === "pa" || c.key === "name" || (mode === "health" && c.key === "level"))
        ? `${c.header}*`
        : c.header,
    key: c.key,
    width: c.key === "name" ? 28 : c.key === "sumInsured" ? 18 : 20,
  }))
  ws.getRow(1).font = { bold: true }
  for (const p of list) {
    ws.addRow({
      ...p,
      birthDate: p.birthDate ? p.birthDate.split("-").reverse().join("/") : "",
    })
  }
  if (mode === "pa") ws.getColumn("sumInsured").numFmt = "#,##0.00"
  return ws
}

/** Kata dan nama file per mode. */
const WORDS: Record<ParticipantMode, { one: string; template: string; list: string }> = {
  pa: { one: "peserta", template: "template-peserta-pa.xlsx", list: "daftar-peserta-pa.xlsx" },
  travel: {
    one: "tertanggung",
    template: "template-tertanggung-travel.xlsx",
    list: "daftar-tertanggung-travel.xlsx",
  },
  health: {
    one: "peserta",
    template: "template-peserta-health.xlsx",
    list: "daftar-peserta-health.xlsx",
  },
}

const HELP: Record<ParticipantMode, string[]> = {
  pa: [
    "Isi satu peserta per baris di sheet Peserta, mulai baris 2. Kolom bertanda * wajib diisi.",
    "Tanggal Lahir: DD/MM/YYYY, misalnya 30/06/1993, atau format tanggal Excel.",
    "Jenis Kelamin: Pria atau Wanita (L/P juga dikenali).",
    "Sum Insured: angka tanpa mata uang, misalnya 75000000.",
    "Judul kolom boleh dari lampiran lama, misalnya Tgl Lahir atau Lokasi Kerja.",
  ],
  health: [
    "Isi satu peserta per baris di sheet Peserta, mulai baris 2. Nama dan Plan wajib diisi.",
    "Plan: sesuai tabel manfaat, misalnya PLAN 1 atau PLAN 2.",
    "Hubungan: Karyawan, Istri, Suami, atau Anak.",
    "Tanggal Lahir: DD/MM/YYYY, misalnya 30/06/1993, atau format tanggal Excel. Usia dihitung pada tanggal mulai polis.",
    "Jenis Kelamin: Pria atau Wanita (L/P juga dikenali).",
  ],
  travel: [
    "Isi satu tertanggung per baris di sheet Tertanggung, mulai baris 2. Nama wajib diisi.",
    "No. Identitas / Paspor: nomor paspor atau KTP, misalnya C7463053.",
    "Tanggal Lahir: DD/MM/YYYY, misalnya 01/10/1976, atau format tanggal Excel. Usia dihitung pada tanggal mulai polis.",
    "Jenis Kelamin: Pria atau Wanita (L/P juga dikenali); boleh dikosongkan.",
  ],
}

/**
 * Peserta PA grup, diisi langsung atau diimpor dari Excel, dicetak sebagai lampiran slip.
 * Interest Insured ikut terisi dari jumlah peserta dan total UP (Harry, 6 November 2026).
 * Mode Travel: tertanggung per orang tanpa sum insured (Agus, 30 November 2026).
 */
export function SlipParticipants({
  participants,
  currency,
  locked,
  onChange,
  mode = "pa",
}: {
  participants: SlipParticipant[]
  currency: string
  locked: boolean
  onChange: (list: SlipParticipant[]) => void
  mode?: ParticipantMode
}) {
  const travel = mode === "travel"
  const health = mode === "health"
  /** Kolom PA (jabatan, level, lokasi kerja, sum insured, ahli waris) hanya untuk PA grup. */
  const pa = mode === "pa"
  const word = WORDS[mode]
  const fileRef = React.useRef<HTMLInputElement>(null)
  const [query, setQuery] = React.useState("")
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(PAGE_SIZES[0])
  /** Kesalahan tingkat file; seluruh file tidak diimpor. */
  const [errors, setErrors] = React.useState<string[]>([])
  /** Ringkasan impor terakhir, termasuk baris yang gagal dan belum masuk daftar. */
  const [summary, setSummary] = React.useState<ImportSummary | null>(null)
  const [pending, setPending] = React.useState<{
    participants: SlipParticipant[]
    summary: ImportSummary
  } | null>(null)
  const [confirmClear, setConfirmClear] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  const q = query.trim().toLowerCase()
  const rows = React.useMemo(
    () =>
      participants
        .map((p, index) => ({ p, index }))
        .filter(
          ({ p }) =>
            !q ||
            [p.name, p.idNumber, p.position, p.level, p.workLocation, p.relationship]
              .filter(Boolean)
              .some((v) => v!.toLowerCase().includes(q))
        ),
    [participants, q]
  )
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const shown = rows.slice((safePage - 1) * pageSize, safePage * pageSize)
  const total = participantsTotal(participants)

  const update = (index: number, patch: Partial<SlipParticipant>) =>
    onChange(participants.map((p, i) => (i === index ? { ...p, ...patch } : p)))

  function applyImport(list: SlipParticipant[], result: ImportSummary) {
    onChange(list)
    setSummary(result)
    setPage(1)
    const imported = `${list.length.toLocaleString("id-ID")} ${word.one} diimpor`
    if (result.failed)
      toast.warning(`${imported}, ${result.failed.toLocaleString("id-ID")} baris gagal`, {
        description: "Baris yang gagal belum masuk daftar; lihat ringkasan impor.",
      })
    else toast.success(imported)
  }

  async function importFile(file: File) {
    setBusy(true)
    setErrors([])
    try {
      const { default: ExcelJS } = await import("exceljs")
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(await file.arrayBuffer())
      const ws = wb.worksheets[0]
      const sheetRows: unknown[][] = []
      ws?.eachRow({ includeEmpty: true }, (row, n) => {
        sheetRows[n - 1] = (row.values as unknown[]).slice(1)
      })
      const result = participantsFromRows(
        Array.from(sheetRows, (r) => r ?? []),
        () => newParticipantId(),
        mode
      )
      if (result.fileErrors.length) {
        setErrors(result.fileErrors)
        return
      }
      // Baris yang benar diimpor; baris yang gagal dilaporkan per nomor baris (Agus, 17 November 2026).
      const next: ImportSummary = {
        read: result.read,
        ok: result.participants.length,
        failed: result.failed,
        errors: result.errors,
      }
      if (participants.length) setPending({ participants: result.participants, summary: next })
      else applyImport(result.participants, next)
    } catch {
      setErrors([`File tidak bisa dibaca. Pakai file Excel (.xlsx) dari template ${word.one}.`])
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm">
          <span className="font-medium">
            {participants.length.toLocaleString("id-ID")} {word.one}
          </span>
          {pa ? (
            <span className="text-muted-foreground">
              {" "}
              · total UP {money(total, currency)}
            </span>
          ) : null}
          {health && participants.length ? (
            <span className="text-muted-foreground">
              {" "}
              ·{" "}
              {participantsPerPlan(participants)
                .map((c) => `${c.plan}: ${c.count.toLocaleString("id-ID")}`)
                .join(" · ")}
            </span>
          ) : null}
        </p>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void importFile(file)
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            void downloadWorkbook((wb) => {
              participantsSheet(wb, [], mode)
              const help = wb.addWorksheet("Petunjuk")
              help.getColumn(1).width = 100
              for (const line of HELP[mode]) help.addRow([line])
            }, word.template)
          }
        >
          <FileSpreadsheet data-icon="inline-start" />
          Template Excel
        </Button>
        {!locked ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            <Upload data-icon="inline-start" />
            {busy ? "Membaca…" : "Impor dari Excel"}
          </Button>
        ) : null}
        {participants.length ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              void downloadWorkbook(
                (wb) => participantsSheet(wb, participants, mode),
                word.list
              )
            }
          >
            <Download data-icon="inline-start" />
            Unduh daftar
          </Button>
        ) : null}
      </div>

      {errors.length ? (
        <div className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <p className="font-medium">
            File belum bisa diimpor. Perbaiki dulu di Excel, lalu impor lagi:
          </p>
          <ul className="mt-1 list-disc pl-4">
            {errors.slice(0, 8).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
          {errors.length > 8 ? (
            <p className="mt-1">dan {errors.length - 8} kesalahan lain.</p>
          ) : null}
        </div>
      ) : null}

      {summary ? (
        <UploadSummary
          title={`Hasil impor ${word.one}`}
          read={summary.read}
          ok={summary.ok}
          okLabel="Diimpor"
          failed={summary.failed}
          errors={summary.errors}
          hint="Baris berikut gagal dan belum masuk daftar. Perbaiki di Excel lalu impor lagi file lengkapnya."
        />
      ) : null}

      {participants.length ? (
        <InputGroup className="h-9 sm:max-w-sm">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            value={query}
            placeholder={
              travel
                ? "Cari nama atau no. identitas…"
                : health
                  ? "Cari nama, identitas, hubungan, atau plan…"
                  : "Cari nama, identitas, jabatan, atau lokasi…"
            }
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(1)
            }}
          />
        </InputGroup>
      ) : null}

      {participants.length ? (
        <div className="overflow-x-auto rounded-lg border">
          <Table className={travel ? "min-w-[720px]" : health ? "min-w-[920px]" : "min-w-[1180px]"}>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-12">No</TableHead>
                <TableHead className="w-52">Nama *</TableHead>
                <TableHead className="w-36">{travel ? "No. Identitas / Paspor" : "No. Identitas"}</TableHead>
                <TableHead className="w-36">Tanggal Lahir</TableHead>
                <TableHead className="w-28">Jenis Kelamin</TableHead>
                {health ? (
                  <>
                    <TableHead className="w-36">Hubungan</TableHead>
                    <TableHead className="w-32">Plan *</TableHead>
                  </>
                ) : null}
                {!pa ? null : (
                  <>
                    <TableHead className="w-40">Jabatan</TableHead>
                    <TableHead className="w-32">Level</TableHead>
                    <TableHead className="w-36">Lokasi Kerja</TableHead>
                    <TableHead className="w-40 text-right">Sum Insured *</TableHead>
                    <TableHead className="w-36">Ahli Waris</TableHead>
                  </>
                )}
                {!locked ? <TableHead className="w-10" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map(({ p, index }) => {
                const label = `${word.one} ${index + 1}`
                const text = (key: keyof SlipParticipant, list?: string) => (
                  <Input
                    className="h-8 text-xs"
                    aria-label={`${PARTICIPANT_COLUMNS.find((c) => c.key === key)?.header ?? key} ${label}`}
                    list={list}
                    maxLength={PARTICIPANT_LIMITS.text}
                    readOnly={locked}
                    value={(p[key] as string | undefined) ?? ""}
                    onChange={(e) => update(index, { [key]: e.target.value })}
                  />
                )
                return (
                  <TableRow key={p.id}>
                    <TableCell className="text-xs text-muted-foreground tabular">
                      {index + 1}
                    </TableCell>
                    <TableCell>{text("name")}</TableCell>
                    <TableCell>{text("idNumber")}</TableCell>
                    <TableCell>
                      <Input
                        type="date"
                        className="h-8 text-xs"
                        aria-label={`Tanggal lahir ${label}`}
                        readOnly={locked}
                        value={p.birthDate ?? ""}
                        onChange={(e) => update(index, { birthDate: e.target.value || null })}
                      />
                    </TableCell>
                    <TableCell>{text("gender", "peserta-gender")}</TableCell>
                    {health ? (
                      <>
                        <TableCell>{text("relationship", "peserta-hubungan")}</TableCell>
                        <TableCell>{text("level")}</TableCell>
                      </>
                    ) : null}
                    {!pa ? null : (
                      <>
                        <TableCell>{text("position")}</TableCell>
                        <TableCell>{text("level")}</TableCell>
                        <TableCell>{text("workLocation")}</TableCell>
                        <TableCell>
                          <NumberInput
                            className="ml-auto h-8 w-36 text-xs"
                            aria-label={`Sum insured ${label}`}
                            readOnly={locked}
                            value={p.sumInsured || null}
                            onValueChange={(v) => update(index, { sumInsured: v ?? 0 })}
                          />
                        </TableCell>
                        <TableCell>{text("beneficiary")}</TableCell>
                      </>
                    )}
                    {!locked ? (
                      <TableCell>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Hapus ${label}`}
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => onChange(participants.filter((_, i) => i !== index))}
                        >
                          <Trash2 />
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                )
              })}
              {!shown.length ? (
                <TableRow>
                  <TableCell colSpan={11} className="py-6 text-center text-sm text-muted-foreground">
                    Tidak ada {word.one} yang cocok.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
          <datalist id="peserta-gender">
            <option value="Pria" />
            <option value="Wanita" />
          </datalist>
          <datalist id="peserta-hubungan">
            <option value="Karyawan" />
            <option value="Istri" />
            <option value="Suami" />
            <option value="Anak" />
          </datalist>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
          Belum ada {word.one}. Impor dari Excel memakai template, atau tambah satu
          per satu.
        </p>
      )}

      {rows.length > pageSize ? (
        <TablePagination
          page={safePage}
          pageSize={pageSize}
          totalItems={rows.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size)
            setPage(1)
          }}
          pageSizeOptions={PAGE_SIZES}
          itemName={word.one}
        />
      ) : null}

      {!locked ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={participants.length >= PARTICIPANT_LIMITS.rows}
            onClick={() => {
              const next = [...participants, { id: newParticipantId(), name: "", sumInsured: 0 }]
              onChange(next)
              setQuery("")
              setPage(Math.ceil(next.length / pageSize))
            }}
          >
            <Plus data-icon="inline-start" />
            Tambah {word.one}
          </Button>
          {participants.length ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-destructive"
              onClick={() => setConfirmClear(true)}
            >
              <Trash2 data-icon="inline-start" />
              Hapus semua
            </Button>
          ) : null}
        </div>
      ) : null}

      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ganti daftar {word.one}?</AlertDialogTitle>
            <AlertDialogDescription>
              {participants.length.toLocaleString("id-ID")} {word.one} yang ada akan
              diganti {pending?.participants.length.toLocaleString("id-ID")} {word.one}
              dari file Excel.
              {pending?.summary.failed
                ? ` ${pending.summary.failed.toLocaleString("id-ID")} baris gagal dan tidak ikut; daftarnya tampil di ringkasan impor.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pending) applyImport(pending.participants, pending.summary)
                setPending(null)
              }}
            >
              Ganti daftar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus semua {word.one}?</AlertDialogTitle>
            <AlertDialogDescription>
              {participants.length.toLocaleString("id-ID")} {word.one} dihapus dari slip
              ini setelah disimpan.
              {pa ? " Interest Insured dari daftar peserta ikut dikosongkan." : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onChange([])
                setSummary(null)
                setConfirmClear(false)
              }}
            >
              Hapus semua
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
