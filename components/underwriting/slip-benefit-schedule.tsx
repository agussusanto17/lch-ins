"use client"

import * as React from "react"
import { ArrowDown, ArrowUp, FileSpreadsheet, Plus, Trash2, Upload, X } from "lucide-react"
import { toast } from "sonner"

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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import {
  BENEFIT_LIMITS,
  benefitScheduleFromRows,
  fillBenefitTemplate,
  isBenefitHeading,
  newBenefitSchedule,
  type BenefitRow,
  type BenefitSchedule,
} from "@/lib/benefit-schedule"
import type { ClassOfBusiness } from "@/lib/data/types"
import { downloadWorkbook } from "@/lib/export"
import { cn } from "@/lib/utils"

let seq = 0
const newRowId = () => `manfaat-${Date.now().toString(36)}-${(seq++).toString(36)}`

/** Template Excel, atau isi tabel sekarang bila sudah ada baris. */
async function downloadTemplate(schedule: BenefitSchedule) {
  const { default: ExcelJS } = await import("exceljs")
  const wb = new ExcelJS.Workbook()
  wb.creator = "PT. LCH Insurance Brokers"
  fillBenefitTemplate(wb, schedule)
  await downloadWorkbook(wb, schedule.rows.length ? "tabel-manfaat" : "template-tabel-manfaat")
}

/**
 * Tabel manfaat slip Travel Insurance (Schedule of Benefits): limit per manfaat per kolom, misalnya
 * International dan Domestic seperti ringkasan produk Zurich Travel Insurance (Agus, 30 November
 * 2026). Diisi langsung atau diupload dari Excel; dicetak sebagai lampiran slip.
 */
export function SlipBenefitSchedule({
  schedule,
  cob,
  locked,
  onChange,
}: {
  schedule: BenefitSchedule | null | undefined
  /** COB slip, untuk kolom bawaan: Travel International/Domestic, Health Plan 1 sampai 4. */
  cob: ClassOfBusiness
  locked: boolean
  onChange: (schedule: BenefitSchedule | null) => void
}) {
  const value = schedule ?? newBenefitSchedule({ cob })
  const { columns, rows } = value
  const fileRef = React.useRef<HTMLInputElement>(null)
  const [errors, setErrors] = React.useState<string[]>([])
  const [pending, setPending] = React.useState<BenefitSchedule | null>(null)
  const [confirmClear, setConfirmClear] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  const emit = (next: BenefitSchedule) => onChange(next)
  const updateRow = (index: number, patch: Partial<BenefitRow>) =>
    emit({ columns, rows: rows.map((r, i) => (i === index ? { ...r, ...patch } : r)) })
  const moveRow = (index: number, by: -1 | 1) => {
    const next = [...rows]
    const [row] = next.splice(index, 1)
    next.splice(index + by, 0, row)
    emit({ columns, rows: next })
  }
  const setColumn = (index: number, title: string) =>
    emit({ columns: columns.map((c, i) => (i === index ? title : c)), rows })
  const addColumn = () =>
    emit({
      columns: [...columns, `Kolom ${columns.length + 1}`],
      rows: rows.map((r) => ({ ...r, values: [...r.values, ""] })),
    })
  const removeColumn = (index: number) =>
    emit({
      columns: columns.filter((_, i) => i !== index),
      rows: rows.map((r) => ({ ...r, values: r.values.filter((_, i) => i !== index) })),
    })

  async function readFile(file: File) {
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
      const result = benefitScheduleFromRows(
        Array.from(sheetRows, (r) => r ?? []),
        () => newRowId()
      )
      if (!result.schedule) {
        setErrors(result.errors)
        return
      }
      if (rows.length) setPending(result.schedule)
      else {
        emit(result.schedule)
        toast.success(`${result.schedule.rows.length} baris manfaat diupload`)
      }
    } catch {
      setErrors(["File tidak bisa dibaca. Pakai file Excel (.xlsx) dari template tabel manfaat."])
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Limit per manfaat, dicetak sebagai lampiran SCHEDULE OF BENEFITS. Limit ditulis apa adanya,
        misalnya 150,000,000 atau Actual Cost atau 750,000/day, max 22,250,000. Penanda huruf
        (A., B.) dicetak tebal sebagai judul kelompok.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void downloadTemplate(value)}
        >
          <FileSpreadsheet data-icon="inline-start" />
          {rows.length ? "Unduh Excel" : "Template Excel"}
        </Button>
        {!locked ? (
          <>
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
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              <Upload data-icon="inline-start" />
              {busy ? "Membaca…" : "Upload Excel"}
            </Button>
          </>
        ) : null}
      </div>

      {errors.length ? (
        <div className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <p className="font-medium">File belum bisa diupload:</p>
          <ul className="mt-1 list-disc pl-4">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border">
        <Table className="min-w-[760px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-20">No</TableHead>
              <TableHead>Manfaat</TableHead>
              {columns.map((title, i) => (
                <TableHead key={i} className="w-60">
                  <div className="flex items-center gap-1">
                    <Input
                      className="h-8 text-xs font-medium"
                      aria-label={`Judul kolom limit ${i + 1}`}
                      maxLength={BENEFIT_LIMITS.column}
                      readOnly={locked}
                      value={title}
                      onChange={(e) => setColumn(i, e.target.value)}
                    />
                    {!locked && columns.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Hapus kolom ${title || i + 1}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => removeColumn(i)}
                      >
                        <X />
                      </Button>
                    ) : null}
                  </div>
                </TableHead>
              ))}
              {!locked ? <TableHead className="w-28" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => {
              const heading = isBenefitHeading(row)
              return (
                <TableRow key={row.id} className={cn(heading && "bg-muted/40")}>
                  <TableCell className="align-top">
                    <Input
                      className={cn("h-8 text-xs", heading && "font-semibold")}
                      aria-label={`No manfaat baris ${index + 1}`}
                      maxLength={20}
                      readOnly={locked}
                      value={row.no}
                      onChange={(e) => updateRow(index, { no: e.target.value })}
                    />
                  </TableCell>
                  <TableCell className="align-top">
                    <Textarea
                      rows={1}
                      className={cn("min-h-8 py-1.5 text-xs", heading && "font-semibold")}
                      aria-label={`Manfaat baris ${index + 1}`}
                      maxLength={BENEFIT_LIMITS.text}
                      readOnly={locked}
                      value={row.benefit}
                      onChange={(e) => updateRow(index, { benefit: e.target.value })}
                    />
                  </TableCell>
                  {columns.map((title, c) => (
                    <TableCell key={c} className="align-top">
                      <Textarea
                        rows={1}
                        className="min-h-8 py-1.5 text-xs"
                        aria-label={`${title || `Kolom ${c + 1}`} baris ${index + 1}`}
                        maxLength={BENEFIT_LIMITS.text}
                        readOnly={locked}
                        value={row.values[c] ?? ""}
                        onChange={(e) =>
                          updateRow(index, {
                            values: columns.map((_, j) => (j === c ? e.target.value : (row.values[j] ?? ""))),
                          })
                        }
                      />
                    </TableCell>
                  ))}
                  {!locked ? (
                    <TableCell className="align-top">
                      <div className="flex">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Naikkan baris ${index + 1}`}
                          disabled={index === 0}
                          onClick={() => moveRow(index, -1)}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Turunkan baris ${index + 1}`}
                          disabled={index === rows.length - 1}
                          onClick={() => moveRow(index, 1)}
                        >
                          <ArrowDown />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Hapus baris ${index + 1}`}
                          className="text-muted-foreground hover:text-destructive"
                          onClick={() => emit({ columns, rows: rows.filter((_, i) => i !== index) })}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </TableCell>
                  ) : null}
                </TableRow>
              )
            })}
            {!rows.length ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length + 3}
                  className="py-6 text-center text-sm whitespace-normal text-muted-foreground"
                >
                  Belum ada manfaat. Upload dari Excel memakai template, atau tambah baris satu per satu.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>

      {!locked ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={rows.length >= BENEFIT_LIMITS.rows}
            onClick={() =>
              emit({
                columns,
                rows: [...rows, { id: newRowId(), no: "", benefit: "", values: columns.map(() => "") }],
              })
            }
          >
            <Plus data-icon="inline-start" />
            Tambah baris
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={columns.length >= BENEFIT_LIMITS.columns}
            onClick={addColumn}
          >
            <Plus data-icon="inline-start" />
            Tambah kolom limit
          </Button>
          {rows.length ? (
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
            <AlertDialogTitle>Ganti tabel manfaat?</AlertDialogTitle>
            <AlertDialogDescription>
              {rows.length} baris manfaat yang ada akan diganti {pending?.rows.length} baris dari
              file Excel.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pending) {
                  emit(pending)
                  toast.success(`${pending.rows.length} baris manfaat diupload`)
                }
                setPending(null)
              }}
            >
              Ganti tabel
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus semua manfaat?</AlertDialogTitle>
            <AlertDialogDescription>
              {rows.length} baris manfaat dihapus dari slip ini setelah disimpan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onChange(null)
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
