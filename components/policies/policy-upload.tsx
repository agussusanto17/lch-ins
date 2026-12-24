"use client"

import * as React from "react"
import { Download, FileSpreadsheet, Upload } from "lucide-react"
import { toast } from "sonner"

import {
  importPoliciesAction,
  loadImportExistingAction,
  refreshPolicyPagesAction,
} from "@/app/(app)/policies/actions"
import { FormDrawer } from "@/components/shared/form-drawer"
import { UploadSummary } from "@/components/shared/upload-summary"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { dateShort, money, num } from "@/lib/format"
import {
  draftForSave,
  existingDeclarations,
  fillPolicyImportTemplate,
  hiddenSheetRows,
  markPolicyImportErrors,
  rowRanges,
  POLICY_IMPORT_LIMIT,
  POLICY_SAVE_BATCH,
  policiesFromRows,
  policyImportSheet,
  sheetRows,
  type PolicyImportContext,
  type PolicyImportDraft,
  type PolicyImportResult,
  type PolicyImportRowError,
} from "@/lib/policy-import"

/** Baris yang ditampilkan di tabel preview; sisanya tetap disimpan. */
const PREVIEW_LIMIT = 200

/** Baris sheet beserta polis yang sudah ada saat file dibaca. */
type LoadedSheet = Awaited<ReturnType<typeof readSheetRows>> & {
  existing: Pick<PolicyImportContext, "policies" | "mopPolicyNos">
}

const TYPE_LABEL: Record<PolicyImportDraft["type"], string> = {
  Baru: "Baru",
  Renewal: "Renewal",
  Endorsement: "Endorsement",
  Cancellation: "Pembatalan",
  Deklarasi: "Deklarasi",
}

/** Isi sheet Per Polis, atau sheet pertama, sebagai larik baris, dan nomor baris yang tersembunyi. */
async function readSheetRows(buffer: ArrayBuffer) {
  const { default: ExcelJS } = await import("exceljs")
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)
  const ws = policyImportSheet(wb)
  return { rows: sheetRows(ws), hidden: hiddenSheetRows(ws) }
}

function saveWorkbook(buffer: ArrayBuffer, fileName: string) {
  const url = URL.createObjectURL(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    })
  )
  const a = document.createElement("a")
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function downloadTemplate() {
  const { default: ExcelJS } = await import("exceljs")
  const wb = new ExcelJS.Workbook()
  wb.creator = "PT. LCH Insurance Brokers"
  fillPolicyImportTemplate(wb)
  saveWorkbook(await wb.xlsx.writeBuffer(), "template-upload-polis-per-polis.xlsx")
}

/** Simpan per kelompok tanpa mencampur polis Baru/Renewal dengan perubahannya. */
function saveBatches(drafts: readonly PolicyImportDraft[]) {
  const batches: PolicyImportDraft[][] = []
  let current: PolicyImportDraft[] = []
  const phase = (d: PolicyImportDraft) => (d.type === "Baru" || d.type === "Renewal" ? 0 : 1)
  for (const d of drafts) {
    if (current.length === POLICY_SAVE_BATCH || (current.length && phase(current[0]) !== phase(d))) {
      batches.push(current)
      current = []
    }
    current.push(d)
  }
  if (current.length) batches.push(current)
  return batches
}

/**
 * Upload polis dari Excel format sheet Per Polis Rekap Produksi (Agus dan Harry, 2 Desember 2026):
 * produksi teknik dari rekap asuransi masuk Policy Database. File dicek per baris dulu; polis
 * disimpan per kelompok, polis induk lebih dulu dari endorsement dan pembatalannya.
 */
export function PolicyUpload({
  context,
  open,
  onOpenChange,
}: {
  /** Tanpa polis yang sudah ada: dimuat dari server saat file dipilih. */
  context: Omit<PolicyImportContext, "policies" | "mopPolicyNos">
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const fileRef = React.useRef<HTMLInputElement>(null)
  /** Isi file yang dipilih, untuk file error yang diunduh user. */
  const fileBuffer = React.useRef<ArrayBuffer | null>(null)
  /** Baris sheet yang sudah dibaca, untuk dibaca ulang saat pilihan polis induk berubah. */
  const sheetRef = React.useRef<LoadedSheet | null>(null)
  const [fileName, setFileName] = React.useState<string | null>(null)
  const [drafts, setDrafts] = React.useState<PolicyImportDraft[]>([])
  const [skipped, setSkipped] = React.useState<{ rows: number[]; policyNo: string }[]>([])
  /** Baris yang sama persis dengan baris lain; `held` = polisnya ditahan, selain itu tidak dihitung. */
  const [duplicateRows, setDuplicateRows] = React.useState<PolicyImportResult["duplicateRows"]>([])
  const [mergedTypes, setMergedTypes] = React.useState<PolicyImportResult["mergedTypes"]>([])
  const [missingParents, setMissingParents] = React.useState<PolicyImportResult["missingParents"]>([])
  /** Perubahan yang polis induknya belum ada di sistem ikut disimpan (tim finance LCH, 23 Desember 2026). */
  const [acceptMissing, setAcceptMissing] = React.useState(false)
  const [errors, setErrors] = React.useState<string[]>([])
  const [rowErrors, setRowErrors] = React.useState<PolicyImportRowError[]>([])
  const [fileErrors, setFileErrors] = React.useState<string[]>([])
  const [read, setRead] = React.useState(0)
  const [hidden, setHidden] = React.useState(0)
  const [failed, setFailed] = React.useState(0)
  const [result, setResult] = React.useState<{
    saved: number
    failed: number
    skipped: number
    errors: string[]
    rowErrors: PolicyImportRowError[]
  } | null>(null)
  const [reading, setReading] = React.useState(false)
  const [progress, setProgress] = React.useState<{ done: number; total: number } | null>(null)

  const count = (n: number) => n.toLocaleString("id-ID")
  const rowCount = (list: readonly { rows: number[] }[]) =>
    list.reduce((sum, d) => sum + d.rows.length, 0)
  const duplicates = drafts.filter((d) => d.duplicate)
  const heldDuplicates = duplicateRows.filter((d) => d.held)
  const droppedDuplicates = duplicateRows.filter((d) => !d.held)
  // Dilewati: nomor yang sudah ada dan baris dobel yang tidak dihitung.
  const skippedRows = rowCount(skipped) + droppedDuplicates.length
  const pairs = (list: PolicyImportResult["duplicateRows"]) =>
    `${list
      .slice(0, 5)
      .map((d) => `baris ${d.row} = baris ${d.sameAs} (${d.policyNo})`)
      .join("; ")}${list.length > 5 ? `; dan ${count(list.length - 5)} lainnya` : ""}`

  /** Baca baris sheet dengan pilihan polis induk saat ini, lalu tampilkan hasilnya. */
  function applySheet(sheet: LoadedSheet, acceptMissingParents: boolean) {
    const parsed = policiesFromRows(
      sheet.rows,
      { ...context, ...sheet.existing, acceptMissingParents },
      sheet.hidden
    )
    if (parsed.fileErrors.length) {
      setFileErrors(parsed.fileErrors)
      return
    }
    // Polis yang benar tetap disimpan; baris yang gagal dilaporkan per nomor baris.
    setDrafts(parsed.drafts)
    setSkipped(parsed.skipped)
    setDuplicateRows(parsed.duplicateRows)
    setMergedTypes(parsed.mergedTypes)
    setMissingParents(parsed.missingParents)
    setErrors(parsed.errors)
    setRowErrors(parsed.rowErrors)
    setRead(parsed.read)
    setHidden(parsed.hidden)
    setFailed(parsed.failed)
  }

  async function readFile(file: File) {
    setReading(true)
    setFileName(file.name)
    setDrafts([])
    setSkipped([])
    setDuplicateRows([])
    setMergedTypes([])
    setMissingParents([])
    // Pilihan berlaku per file: no. polis induk file berikutnya perlu diperiksa lagi.
    setAcceptMissing(false)
    setErrors([])
    setRowErrors([])
    setFileErrors([])
    setRead(0)
    setHidden(0)
    setFailed(0)
    setResult(null)
    fileBuffer.current = null
    sheetRef.current = null
    try {
      const buffer = await file.arrayBuffer()
      fileBuffer.current = buffer
      // Dimuat tiap file dibaca, jadi polis yang tersimpan dari upload sebelumnya ikut dilewati.
      const [sheet, existing] = await Promise.all([
        readSheetRows(buffer),
        loadImportExistingAction().catch(() => null),
      ])
      if (!existing?.ok || !existing.data) {
        setFileErrors([
          `${existing?.error ?? "Server tidak menjawab"}. File belum diperiksa karena nomor yang sudah ada di Policy Database belum bisa dimuat.`,
        ])
        return
      }
      const { policies, declarations, mopPolicyNos } = existing.data
      sheetRef.current = {
        ...sheet,
        existing: {
          policies: [...policies, ...existingDeclarations(declarations)],
          // NEW bersertifikat di bawah polis MOP adalah deklarasi; di polis lain, bagian polis.
          mopPolicyNos,
        },
      }
      applySheet(sheetRef.current, false)
    } catch {
      setFileErrors(["File tidak bisa dibaca. Pakai file Excel (.xlsx) dari template Per Polis."])
    } finally {
      setReading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  async function submit() {
    // Hasil upload sudah tampil dan tidak ada yang tersisa: tombol utama menutup drawer.
    if (result && !drafts.length) {
      onOpenChange(false)
      return
    }
    if (!drafts.length) {
      if (!fileErrors.length && !read) setFileErrors(["Pilih file Excel Per Polis dulu."])
      return false
    }
    const batches = saveBatches(drafts)
    const total = drafts.length
    let done = 0
    let alreadySaved = 0
    let newGroupings = 0
    setProgress({ done, total })
    try {
      for (const batch of batches) {
        // Sesi berakhir atau koneksi putus: server action gagal sebelum menjawab, bukan { ok: false }.
        const res: Awaited<ReturnType<typeof importPoliciesAction>> = await importPoliciesAction(
          batch.map(draftForSave)
        ).catch(() => ({
          ok: false,
          error:
            "Server tidak menjawab; sesi mungkin berakhir. Muat ulang halaman, login lagi, lalu upload file yang sama.",
        }))
        if (!res.ok || !res.data) {
          // Kelompok sebelumnya sudah tersimpan; file yang sama bisa diupload lagi karena nomor
          // yang sudah tersimpan akan dilewati.
          const remaining = drafts.slice(done)
          const reason = res.error ?? "gagal disimpan"
          setDrafts(remaining)
          setResult({
            saved: done - alreadySaved,
            failed: failed + rowCount(remaining),
            skipped: skippedRows,
            errors: [
              ...errors,
              `${count(remaining.length)} polis mulai ${remaining[0].policyNo} (baris ${remaining[0].rows[0]}) belum tersimpan: ${reason}`,
            ],
            rowErrors: [
              ...rowErrors,
              ...remaining.flatMap((d) =>
                d.rows.map((row) => ({ row, message: `${d.policyNo} belum tersimpan: ${reason}` }))
              ),
            ].sort((a, b) => a.row - b.row),
          })
          toast.error(
            done ? `${count(done - alreadySaved)} polis tersimpan, ${count(remaining.length)} belum` : "Polis belum tersimpan",
            { description: res.error }
          )
          return false
        }
        alreadySaved += res.data.skipped.length
        newGroupings += res.data.newGroupings.length
        done += batch.length
        setProgress({ done, total })
      }
    } finally {
      setProgress(null)
      // Sekali di akhir, juga bila berhenti di tengah: kelompok sebelumnya sudah tersimpan.
      if (done) await refreshPolicyPagesAction().catch(() => undefined)
    }
    const saved = done - alreadySaved
    const skippedNote =
      skipped.length + alreadySaved
        ? `${count(skipped.length + alreadySaved)} polis sudah ada di Policy Database dan dilewati. `
        : ""
    const duplicateNote = duplicates.length
      ? `${count(duplicates.length)} polis ditandai Dobel? di Report Operational. `
      : ""
    const groupingNote = newGroupings
      ? `${count(newGroupings)} Grouping Insured baru masuk Master Data.`
      : ""
    if (failed) {
      // Ada baris gagal: drawer tetap terbuka dengan ringkasan supaya baris yang belum masuk terlihat.
      setDrafts([])
      setResult({ saved, failed, skipped: skippedRows, errors, rowErrors })
      toast.warning(`${count(saved)} polis tersimpan, ${count(failed)} baris gagal`, {
        description: `${skippedNote}${duplicateNote}${groupingNote}`.trim(),
      })
      return false
    }
    toast.success(`${count(saved)} polis tersimpan dari ${count(rowCount(drafts))} baris Excel`, {
      description: `${skippedNote}${duplicateNote}${groupingNote}`.trim() || undefined,
    })
    onOpenChange(false)
  }

  /**
   * File yang diupload dengan baris gagal diwarnai merah dan alasannya di kolom Keterangan Error
   * (Agus, 4 Desember 2026); user memperbaikinya lalu mengupload ulang file itu.
   */
  async function downloadErrors(list: readonly PolicyImportRowError[]) {
    const buffer = fileBuffer.current
    if (!buffer || !fileName) return
    try {
      const { default: ExcelJS } = await import("exceljs")
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.load(buffer)
      if (!markPolicyImportErrors(wb, list)) throw new Error("Sheet Per Polis tidak ditemukan")
      const base = fileName.replace(/\.xlsx$/i, "").replace(/-error$/i, "")
      saveWorkbook(await wb.xlsx.writeBuffer(), `${base}-error.xlsx`)
    } catch {
      toast.error("File error belum bisa dibuat", {
        description: "Perbaiki baris sesuai daftar di dialog upload.",
      })
    }
  }

  const errorFileButton = (list: readonly PolicyImportRowError[]) =>
    list.length ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="bg-background"
        onClick={() => void downloadErrors(list)}
      >
        <Download data-icon="inline-start" />
        Unduh Excel baris gagal
      </Button>
    ) : null

  const preview = drafts.slice(0, PREVIEW_LIMIT)
  const byType = drafts.reduce<Record<string, number>>((acc, d) => {
    acc[TYPE_LABEL[d.type]] = (acc[TYPE_LABEL[d.type]] ?? 0) + 1
    return acc
  }, {})

  return (
    <FormDrawer
      open={open}
      onOpenChange={onOpenChange}
      title="Upload Polis dari Excel"
      description="Format sheet Per Polis Rekap Produksi: satu baris per polis per asuransi."
      submitLabel={
        drafts.length ? `Simpan ${count(drafts.length)} polis` : result ? "Tutup" : "Simpan"
      }
      onSubmit={submit}
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void downloadTemplate()}>
              <FileSpreadsheet data-icon="inline-start" />
              Template Excel
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void readFile(file)
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reading || Boolean(progress)}
              onClick={() => fileRef.current?.click()}
            >
              <Upload data-icon="inline-start" />
              {reading ? "Membaca…" : "Pilih file Excel"}
            </Button>
            {fileName ? (
              <span className="truncate text-xs text-muted-foreground">{fileName}</span>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            Pakai template ini atau sheet Per Polis dari Excel Rekap Produksi. Satu baris per polis
            per asuransi; cicilan diberi nomor di kolom Instl, sertifikat (kapal, lokasi, objek) di
            CERTIFICATENO. Premi, diskon, komisi, dan EF wajib diisi, 0 bila tidak ada. Pendapatan
            ditulis negatif dan beban positif; petunjuk kolom ada di sheet Petunjuk. Maksimal{" "}
            {count(POLICY_IMPORT_LIMIT)} baris per file; no. polis yang sudah ada dilewati.
          </p>
        </div>

        {fileErrors.length ? (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
          >
            <p className="font-medium text-destructive">
              File belum bisa diproses. Perbaiki lalu pilih file lagi.
            </p>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-xs">
              {fileErrors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Produksi atas polis yang terbit sebelum sistem dipakai (tim finance LCH, 23 Desember 2026):
            polis induknya tidak ada di sistem. Dipilih user, supaya salah ketik nomor tetap ketahuan.
            Di atas hasil baca, karena pilihan ini mengubah jumlah baris siap dan gagal di bawahnya. */}
        {missingParents.length && !result ? (
          <div className="rounded-lg bg-warning/10 px-4 py-3 text-sm text-warning">
            <p className="font-medium">
              {count(missingParents.reduce((sum, m) => sum + m.changes, 0))} endorsement, pembatalan,
              atau deklarasi menunggu {count(missingParents.length)} polis induk yang belum ada di
              sistem
            </p>
            <p>
              Misalnya{" "}
              {missingParents
                .slice(0, 5)
                .map((m) => m.policyNo)
                .join(", ")}
              {missingParents.length > 5 ? `, dan ${count(missingParents.length - 5)} lainnya` : ""}.
              Periksa nomornya dulu: nomor yang salah ketik juga masuk hitungan ini.
            </p>
            <label className="mt-2 flex items-start gap-2 text-foreground">
              <Checkbox
                className="mt-0.5"
                checked={acceptMissing}
                disabled={Boolean(progress)}
                onCheckedChange={(checked) => {
                  const accept = checked === true
                  setAcceptMissing(accept)
                  if (sheetRef.current) applySheet(sheetRef.current, accept)
                }}
              />
              <span>
                Simpan juga yang polis induknya belum ada
                <span className="block text-xs text-muted-foreground">
                  Untuk polis yang terbit sebelum sistem dipakai. No. polis induknya dicatat, tapi
                  tidak ditautkan ke data polis.
                </span>
              </span>
            </label>
          </div>
        ) : null}

        {result ? (
          <UploadSummary
            title="Hasil upload"
            read={read}
            ok={result.saved}
            okLabel="Polis tersimpan"
            failed={result.failed}
            skipped={result.skipped}
            errors={result.errors}
            action={errorFileButton(result.rowErrors)}
            note="Polis tersimpan dihitung per polis; Dibaca, Gagal, dan Dilewati dihitung per baris Excel. Beberapa baris bisa jadi satu polis."

            hint="Baris berikut belum tersimpan. Perbaiki di file yang sama lalu upload lagi; polis yang sudah tersimpan akan dilewati."
          />
        ) : read ? (
          <UploadSummary
            title="Hasil baca file, dihitung per baris Excel"
            read={read}
            ok={rowCount(drafts)}
            okLabel="Baris siap"
            failed={failed}
            skipped={skippedRows}
            errors={errors}
            action={errorFileButton(rowErrors)}
            hint="Baris berikut gagal dan tidak ikut disimpan. Perbaiki di file yang sama lalu upload lagi; polis yang sudah tersimpan akan dilewati."
            note={
              !drafts.length && !failed
                ? "Semua polis di file ini sudah ada di Policy Database. Tidak ada yang baru untuk disimpan."
                : undefined
            }
          />
        ) : null}

        {/* Baris tersembunyi tetap dibaca (Agus, 6 Desember 2026): file dengan 273 baris tersembunyi
            terlihat hanya 6 baris di Excel, padahal 279 baris dibaca dan 205 gagal. */}
        {hidden && !result ? (
          <div role="alert" className="rounded-lg bg-warning/10 px-4 py-3 text-sm text-warning">
            <p className="font-medium">
              {count(hidden)} dari {count(read)} baris tersembunyi di Excel
            </p>
            <p>
              Baris yang di-hidden atau tersaring filter tetap dibaca, dan yang siap ikut disimpan.
              Hapus barisnya dari file bila tidak ikut diupload. Excel baris gagal menampilkan semua
              baris gagal, termasuk yang tersembunyi.
            </p>
          </div>
        ) : null}

        {skipped.length ? (
          <p className="text-xs text-muted-foreground">
            {count(skipped.length)} polis sudah ada di Policy Database dan dilewati:{" "}
            {skipped
              .slice(0, 5)
              .map((s) => s.policyNo)
              .join(", ")}
            {skipped.length > 5 ? `, dan ${count(skipped.length - 5)} lainnya` : ""}.
          </p>
        ) : null}

        {droppedDuplicates.length ? (
          <div role="alert" className="rounded-lg bg-warning/10 px-4 py-3 text-sm text-warning">
            <p className="font-medium">
              {count(droppedDuplicates.length)} baris dobel tidak dihitung
            </p>
            <p>
              Sertifikat atau cicilan yang sama tertulis dua kali dengan nilai sama persis:{" "}
              {pairs(droppedDuplicates)}. Polisnya tetap disimpan dari baris yang pertama.
            </p>
          </div>
        ) : null}

        {heldDuplicates.length ? (
          <div role="alert" className="rounded-lg bg-warning/10 px-4 py-3 text-sm text-warning">
            <p className="font-medium">
              {count(heldDuplicates.length)} baris kembar tanpa sertifikat atau cicilan
            </p>
            <p>
              {pairs(heldDuplicates)}. Polisnya belum disimpan: hapus baris yang dobel, atau isi
              kolom CERTIFICATENO atau Instl bila itu objek atau cicilan lain.
            </p>
          </div>
        ) : null}

        {mergedTypes.length ? (
          <p role="note" className="text-xs text-muted-foreground">
            {mergedTypes
              .map(
                (m) =>
                  `${m.policyNo}: ${count(m.renewal)} sertifikat RENEWAL dan ${count(m.baru)} sertifikat NEW digabung jadi satu polis Renewal`
              )
              .join("; ")}
            . Satu no. polis dicatat sebagai satu polis di sistem.
          </p>
        ) : null}

        {duplicates.length ? (
          <p role="note" className="rounded-lg bg-warning/10 px-4 py-3 text-sm text-warning">
            {count(duplicates.length)} polis isinya sama dengan polis lain (tipe, tertanggung,
            COB, asuransi, periode, mata uang, dan premi), misalnya{" "}
            {duplicates[0].policyNo}: {duplicates[0].duplicate.replace(/^DOBEL\? /, "")}. Polisnya
            tetap disimpan dan ditandai Dobel? di Report Operational; cek lalu hapus yang dobel.
          </p>
        ) : null}

        {progress ? (
          <p role="status" className="text-sm font-medium">
            Menyimpan {count(progress.done)} dari {count(progress.total)} polis…
          </p>
        ) : null}

        {drafts.length ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              <span className="font-medium">
                {count(drafts.length)} polis siap disimpan dari {count(rowCount(drafts))} baris Excel
              </span>
              <span className="text-muted-foreground">
                {" "}
                ·{" "}
                {Object.entries(byType)
                  .map(([label, n]) => `${label} ${count(n)}`)
                  .join(" · ")}
              </span>
            </p>
            <div className="max-h-[22rem] overflow-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>No. Polis</TableHead>
                    <TableHead>Tipe</TableHead>
                    <TableHead>Tertanggung</TableHead>
                    <TableHead>Mulai</TableHead>
                    <TableHead>Asuransi</TableHead>
                    <TableHead className="text-right">Premi</TableHead>
                    <TableHead className="text-right">Brokerage</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.map((d) => (
                    <TableRow key={`${d.type}-${d.policyNo}`}>
                      <TableCell>
                        <div className="font-medium">{d.policyNo}</div>
                        <div className="text-xs text-muted-foreground">
                          {d.parentPolicyNo
                            ? `induk ${d.parentPolicyNo}${d.parentAsText ? " (belum ada di sistem)" : ""} · `
                            : ""}
                          baris {rowRanges(d.rows)}
                        </div>
                        {d.duplicate ? (
                          <div className="text-xs font-medium text-warning" title={d.duplicate}>
                            Dobel?
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>{TYPE_LABEL[d.type]}</TableCell>
                      <TableCell>
                        <div className="max-w-52 truncate" title={d.insuredName}>
                          {d.insuredName}
                        </div>
                        <div className="text-xs text-muted-foreground">{d.cob}</div>
                      </TableCell>
                      <TableCell>{dateShort(d.inceptionDate)}</TableCell>
                      <TableCell>
                        <div className="max-w-44 truncate" title={d.insurers.map((i) => i.insurer).join(", ")}>
                          {d.insurers[0].insurer}
                        </div>
                        {d.insurers.length > 1 ? (
                          <div className="text-xs text-muted-foreground">
                            +{d.insurers.length - 1} asuransi
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(d.premium, d.currency)}
                        {d.premiumInstallments.length ? (
                          <div className="text-xs text-muted-foreground">
                            {d.premiumInstallments.length}x cicilan
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {num(d.brokeragePct, 0, 4)}%
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {drafts.length > PREVIEW_LIMIT ? (
              <p className="text-xs text-muted-foreground">
                Menampilkan {count(PREVIEW_LIMIT)} dari {count(drafts.length)} polis; semuanya
                ikut disimpan.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </FormDrawer>
  )
}
