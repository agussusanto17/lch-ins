"use client"

import * as React from "react"
import { FileSpreadsheet, Plus, Trash2, Upload } from "lucide-react"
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
import { NumberInput } from "@/components/ui/number-input"
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { downloadWorkbook } from "@/lib/export"
import { money } from "@/lib/format"
import {
  HEALTH_CATEGORIES,
  HEALTH_LIMITS,
  HEALTH_PRODUCTS,
  fillHealthTemplate,
  healthParticipantCount,
  healthPremiumFromRows,
  healthProductTotals,
  healthRowPremium,
  healthTotalPremium,
  type HealthPremium,
  type HealthPremiumRow,
} from "@/lib/health-premium"

let seq = 0
const newRowId = () => `premi-${Date.now().toString(36)}-${(seq++).toString(36)}`

async function downloadTemplate(table: HealthPremium | null) {
  const { default: ExcelJS } = await import("exceljs")
  const wb = new ExcelJS.Workbook()
  wb.creator = "PT. LCH Insurance Brokers"
  fillHealthTemplate(wb, table)
  await downloadWorkbook(wb, table?.rows.length ? "perhitungan-premi-health" : "template-premi-health")
}

/**
 * Perhitungan premi Health per peserta (Agus, 30 November 2026), seperti proposal MAG untuk PT
 * Salam Pacific Indonesia Lines: produk × plan × kategori, premi per orang, loading, dan jumlah
 * peserta. Terisi berarti Interest Insured dan premi flat per produk dihitung dari tabel ini.
 */
export function SlipHealthPremium({
  table,
  currency,
  locked,
  onChange,
}: {
  table: HealthPremium | null | undefined
  currency: string
  locked: boolean
  onChange: (table: HealthPremium | null) => void
}) {
  const rows = table?.rows ?? []
  const fileRef = React.useRef<HTMLInputElement>(null)
  const [errors, setErrors] = React.useState<string[]>([])
  const [pending, setPending] = React.useState<HealthPremium | null>(null)
  const [confirmClear, setConfirmClear] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  const emit = (next: HealthPremiumRow[]) => onChange(next.length ? { rows: next } : null)
  const update = (index: number, patch: Partial<HealthPremiumRow>) =>
    emit(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  const totals = table ? healthProductTotals(table) : []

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
      const result = healthPremiumFromRows(
        Array.from(sheetRows, (r) => r ?? []),
        () => newRowId()
      )
      if (!result.table) {
        setErrors(result.errors)
        return
      }
      if (rows.length) setPending(result.table)
      else {
        onChange(result.table)
        toast.success(`${result.table.rows.length} baris premi diupload`)
      }
    } catch {
      setErrors(["File tidak bisa dibaca. Pakai file Excel (.xlsx) dari template perhitungan premi."])
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Premi per peserta seperti proposal asuransi: per produk (rawat inap, rawat jalan, rawat
        gigi), plan, dan kategori peserta. Premi = premi per orang × (1 + loading) × jumlah. Bila
        terisi, Interest Insured dan premi Flat per produk di Rate &amp; Premium dihitung dari tabel
        ini, dan rinciannya dicetak sebagai lampiran PREMIUM CALCULATION.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void downloadTemplate(table ?? null)}>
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
          <p className="font-medium">File belum bisa diupload. Perbaiki dulu di Excel:</p>
          <ul className="mt-1 list-disc pl-4">
            {errors.slice(0, 8).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
          {errors.length > 8 ? <p className="mt-1">dan {errors.length - 8} kesalahan lain.</p> : null}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border">
        <Table className="min-w-[900px]">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-36">Produk</TableHead>
              <TableHead className="w-40">Plan</TableHead>
              <TableHead className="w-32">Kategori</TableHead>
              <TableHead className="w-40 text-right">Premi per orang</TableHead>
              <TableHead className="w-24 text-right">Loading %</TableHead>
              <TableHead className="w-24 text-right">Jumlah</TableHead>
              <TableHead className="w-40 text-right">Premi ({currency})</TableHead>
              {!locked ? <TableHead className="w-10" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => {
              const label = `baris ${index + 1}`
              return (
                <TableRow key={row.id}>
                  <TableCell>
                    <Input
                      className="h-8 text-xs"
                      aria-label={`Produk ${label}`}
                      list="health-products"
                      maxLength={HEALTH_LIMITS.text}
                      readOnly={locked}
                      value={row.product}
                      onChange={(e) => update(index, { product: e.target.value })}
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      className="h-8 text-xs"
                      aria-label={`Plan ${label}`}
                      maxLength={HEALTH_LIMITS.text}
                      readOnly={locked}
                      value={row.plan}
                      onChange={(e) => update(index, { plan: e.target.value })}
                    />
                  </TableCell>
                  <TableCell>
                    <Input
                      className="h-8 text-xs"
                      aria-label={`Kategori ${label}`}
                      list="health-categories"
                      maxLength={HEALTH_LIMITS.text}
                      readOnly={locked}
                      value={row.category}
                      onChange={(e) => update(index, { category: e.target.value })}
                    />
                  </TableCell>
                  <TableCell>
                    <NumberInput
                      className="ml-auto h-8 w-36 text-xs"
                      aria-label={`Premi per orang ${label}`}
                      readOnly={locked}
                      value={row.unitPremium}
                      onValueChange={(v) => update(index, { unitPremium: v })}
                    />
                  </TableCell>
                  <TableCell>
                    <NumberInput
                      preset="percent"
                      className="ml-auto h-8 w-20 text-xs"
                      aria-label={`Loading ${label}`}
                      readOnly={locked}
                      value={row.loadingPct}
                      onValueChange={(v) => update(index, { loadingPct: v })}
                    />
                  </TableCell>
                  <TableCell>
                    <NumberInput
                      preset="integer"
                      className="ml-auto h-8 w-20 text-xs"
                      aria-label={`Jumlah peserta ${label}`}
                      readOnly={locked}
                      value={row.count}
                      onValueChange={(v) => update(index, { count: v == null ? null : Math.max(0, Math.round(v)) })}
                    />
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    {money(healthRowPremium(row), currency)}
                  </TableCell>
                  {!locked ? (
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Hapus ${label}`}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => emit(rows.filter((_, i) => i !== index))}
                      >
                        <Trash2 />
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              )
            })}
            {!rows.length ? (
              <TableRow>
                <TableCell colSpan={8} className="py-6 text-center text-sm whitespace-normal text-muted-foreground">
                  Belum ada perhitungan premi. Upload dari Excel memakai template, atau tambah baris
                  satu per satu. Tanpa tabel ini, Interest Insured dan premi diisi manual.
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
          {table && totals.length ? (
            <TableFooter>
              {totals.map((t) => (
                <TableRow key={t.product}>
                  <TableCell colSpan={5} className="text-xs">
                    Total {t.product}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{t.count.toLocaleString("id-ID")}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{money(t.premium, currency)}</TableCell>
                  {!locked ? <TableCell /> : null}
                </TableRow>
              ))}
              <TableRow>
                <TableCell colSpan={5} className="font-semibold">
                  Total premi ({healthParticipantCount(table).toLocaleString("id-ID")} peserta)
                </TableCell>
                <TableCell />
                <TableCell className="text-right font-semibold tabular-nums">
                  {money(healthTotalPremium(table), currency)}
                </TableCell>
                {!locked ? <TableCell /> : null}
              </TableRow>
            </TableFooter>
          ) : null}
        </Table>
        <datalist id="health-products">
          {HEALTH_PRODUCTS.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <datalist id="health-categories">
          {HEALTH_CATEGORIES.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>

      {!locked ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={rows.length >= HEALTH_LIMITS.rows}
            onClick={() => {
              // Baris baru meneruskan produk dan plan baris terakhir, jadi isian per plan cepat.
              const last = rows.at(-1)
              emit([
                ...rows,
                {
                  id: newRowId(),
                  product: last?.product ?? "Rawat Inap",
                  plan: last?.plan ?? "",
                  category: "",
                  unitPremium: null,
                  loadingPct: null,
                  count: null,
                },
              ])
            }}
          >
            <Plus data-icon="inline-start" />
            Tambah baris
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
            <AlertDialogTitle>Ganti perhitungan premi?</AlertDialogTitle>
            <AlertDialogDescription>
              {rows.length} baris yang ada akan diganti {pending?.rows.length} baris dari file Excel.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pending) {
                  onChange(pending)
                  toast.success(`${pending.rows.length} baris premi diupload`)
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
            <AlertDialogTitle>Hapus perhitungan premi?</AlertDialogTitle>
            <AlertDialogDescription>
              {rows.length} baris dihapus setelah slip disimpan. Interest Insured dan premi Flat yang
              sudah terisi tetap ada dan bisa diubah manual.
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
