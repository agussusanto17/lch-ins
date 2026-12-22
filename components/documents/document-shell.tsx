"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useSyncExternalStore } from "react"
import { ArrowLeft, Loader2, Printer, TriangleAlert } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { CompanyLogo } from "@/components/documents/letterhead"
import { PrintedAt } from "@/components/documents/printed-at"
import {
  SignaturePicker,
  SignatoryProvider,
  useSignatoryChoice,
} from "@/components/documents/signature"
import { hasAppShellHistory } from "@/lib/app-shell-history"
import type { LetterheadVariant } from "@/lib/document-dates"
import type { DocumentSignatory } from "@/lib/document-signatories"
import { repeatsPrintHeaderFooter } from "@/lib/print-support"
import { pendingPrintTasks, subscribePrintTasks } from "@/lib/print-tasks"

const noSubscribe = () => () => {}

export function DocumentShell({
  backHref,
  children,
  wide = false,
  letterhead = true,
  variant = "lch",
  notice,
  slip = false,
  signatories,
  actions,
  plain = false,
}: {
  backHref: string
  children: React.ReactNode
  /** Dokumen tabel lebar (misal rekap sheet Excel) memakai kontainer lebih longgar. */
  wide?: boolean
  /** False drops the repeating LCH logo; the top spacer stays as the page margin. */
  letterhead?: boolean
  /** Kop dan footer menurut tanggal dokumen: Lestari Cipta Hokindo sebelum 1 September 2025. */
  variant?: LetterheadVariant
  /** Keterangan di atas dokumen yang tidak ikut tercetak. */
  notice?: React.ReactNode
  /** Dokumen slip: Arial, margin cetak kiri-kanan 10mm (default 18mm), padding kartu lebih kecil. */
  slip?: boolean
  /**
   * Tanda tangan LCH yang bisa dipilih di toolbar (Placing Slip, Quotation Slip, Closing
   * Instruction). Tanpa prop ini blok tanda tangan dicetak kosong seperti biasa.
   */
  signatories?: DocumentSignatory[]
  /** Tombol aksi tambahan di toolbar dokumen (misal Simpan Word). */
  actions?: React.ReactNode
  /**
   * Report yang mengatur halamannya sendiri lewat @page (margin, nomor halaman), misalnya Rekap
   * Produksi Versi 2: tanpa kop, footer surat, dan spacer header/footer dokumen. Huruf Arial.
   */
  plain?: boolean
}) {
  // Server dan render pertama menganggap browser mendukung, jadi tidak ada
  // hydration mismatch; peringatan baru muncul setelah user agent terbaca.
  const router = useRouter()
  const repeatsHeaderFooter = useSyncExternalStore(
    noSubscribe,
    () => repeatsPrintHeaderFooter(navigator.userAgent),
    () => true
  )
  // Isi lampiran (gambar, halaman PDF) yang belum selesai dimuat belum ikut
  // tercetak, jadi tombol cetak menunggu.
  const pendingContent = useSyncExternalStore(subscribePrintTasks, pendingPrintTasks, () => 0)
  const signature = useSignatoryChoice(signatories)

  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col gap-4 px-4 pb-4 md:px-6 md:pb-6 print:m-0 print:p-0 print:max-w-none print:w-full print:block print:gap-0",
        wide ? "max-w-[1100px]" : "max-w-[900px]"
      )}
    >
      <div className="no-print sticky top-0 z-10 -mx-4 flex items-center justify-between bg-muted/50 px-4 py-3 backdrop-blur-sm md:-mx-6 md:px-6">
        <Button
          variant="outline"
          size="sm"
          render={<Link href={backHref} />}
          nativeButton={false}
          onClick={(event) => {
            // Browser back restores the app page from the router cache, with no
            // refetch or loading skeleton; a fresh Link navigation does both.
            if (!hasAppShellHistory()) return
            event.preventDefault()
            router.back()
          }}
        >
          <ArrowLeft data-icon="inline-start" />
          Kembali
        </Button>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {repeatsHeaderFooter ? null : (
            <p className="flex max-w-xs items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              {plain
                ? "Safari tidak mencetak judul kolom dan nomor halaman di setiap halaman. Cetak lewat Chrome atau Edge."
                : "Safari hanya mencetak kop dan footer sekali. Cetak lewat Chrome atau Edge supaya muncul di setiap halaman."}
            </p>
          )}
          {signatories?.length ? (
            <SignaturePicker
              signatories={signatories}
              value={signature.value}
              onValueChange={signature.setValue}
            />
          ) : null}
          {actions}
          <Button size="sm" disabled={pendingContent > 0} onClick={() => window.print()}>
            {pendingContent > 0 ? (
              <Loader2 data-icon="inline-start" className="animate-spin" />
            ) : (
              <Printer data-icon="inline-start" />
            )}
            {pendingContent > 0 ? "Menyiapkan lampiran…" : "Print / Save PDF"}
          </Button>
        </div>
      </div>

      {notice ? (
        <div className="no-print rounded-xl border bg-muted/40 px-4 py-3 text-sm">
          {notice}
        </div>
      ) : null}

      {plain ? (
        <article className="print-sheet doc-slip overflow-x-auto rounded-2xl border bg-card p-6 text-card-foreground shadow-sm md:p-8 print:overflow-visible">
          {children}
        </article>
      ) : (
        <article
          className={cn(
            "print-sheet rounded-2xl border bg-card text-card-foreground shadow-sm overflow-x-auto print:overflow-visible",
            slip ? "doc-slip p-6 md:p-8" : "p-8 md:p-12"
          )}
        >
          {/* Header berulang di setiap halaman cetak */}
          {letterhead ? (
            <div className="print-header-fixed hidden print:block">
              <CompanyLogo variant={variant} />
            </div>
          ) : null}

          {/* Footer navy berulang di setiap halaman cetak */}
          <div className="print-footer-fixed hidden print:block">
            <PrintedAt isPrintFixed variant={variant} />
          </div>

          {/* Tabel layout cetak: thead/tfoot spacer otomatis memberi ruang kosong di setiap halaman */}
          {/* table-fixed keeps wide content from stretching the cell past the card on narrow screens. */}
          <table className="print-page-table w-full table-fixed border-collapse">
            <thead className="hidden print:table-header-group">
              <tr>
                <td className="print-header-spacer border-0 p-0"></td>
              </tr>
            </thead>
            <tfoot className="hidden print:table-footer-group">
              <tr>
                <td className="print-footer-spacer border-0 p-0"></td>
              </tr>
            </tfoot>
            <tbody className="print:table-row-group">
              <tr>
                <td className="border-0 p-0 align-top print:px-[var(--print-x,18mm)]">
                  <SignatoryProvider value={signature.selected}>{children}</SignatoryProvider>
                </td>
              </tr>
            </tbody>
          </table>

          {/* Screen footer sits outside the table so it always spans the full card width. */}
          <PrintedAt variant={variant} compact={slip} />
        </article>
      )}

      <p className="no-print pb-6 text-center text-xs text-muted-foreground">
        Halaman ini dioptimalkan untuk cetak A4 — margin, page break, dan elemen
        non-cetak sudah diatur.
      </p>
    </div>
  )
}
