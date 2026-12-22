/**
 * File Word form accrual marketing expense (Harry, 22 Desember 2026): isi sama dengan halaman cetak
 * (components/reports/marketing-accrual-form.tsx), satu form per section supaya setiap form mulai
 * di halaman baru dan nomor halamannya dihitung per form. Isian manual (NIK pegawai, no. HP, unit,
 * PKS, pajak, net) dilengkapi langsung di Word.
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
  type ISectionOptions,
} from "docx"

import {
  ACCRUAL_DISCLAIMER,
  ACCRUAL_NOTE,
  ACCRUAL_POLICY_COLUMNS,
  ACCRUAL_POLICY_WIDTHS,
  ACCRUAL_RECIPIENT_WIDTHS,
  ACCRUAL_TITLE,
  accrualAccount,
  accrualAmount,
  accrualDateLabel,
  accrualDigits,
  accrualMoney,
  accrualMonthLabel,
  accrualReference,
  type AccrualForm,
  type AccrualFormMeta,
} from "@/lib/marketing-accrual"

const FONT = "Arial"
/** Ukuran setengah poin dan warna dari template docx Harry. */
const SIZE = { title: 26, subtitle: 19, heading: 21, body: 18, table: 17, small: 15 }
const COLOR = {
  navy: "1E2D3D",
  header: "2C4257",
  value: "0F4C81",
  note: "7C2D12",
  noteFill: "FDF3DF",
  label: "E8EEF3",
  soft: "F7F9FB",
  total: "DCE5EE",
  border: "C5D1DC",
  subtitle: "E2E8F0",
  muted: "4B5563",
}
const BLANK = "_______________"

/** A4 tegak, margin seperti template (0,65 inci atas-bawah, 0,75 inci kiri-kanan). */
const PAGE = { width: 11906, height: 16838, marginY: 936, marginX: 1080 }
const CONTENT = PAGE.width - 2 * PAGE.marginX
/** Lebar kolom template Letter (10080 twip) disesuaikan ke lebar isi A4. */
const scale = (widths: number[]) => {
  const total = widths.reduce((a, b) => a + b, 0)
  const scaled = widths.map((w) => Math.round((w * CONTENT) / 10080))
  // Sisa pembulatan masuk kolom terakhir supaya tabel selebar isi halaman.
  if (total === 10080) scaled[scaled.length - 1] += CONTENT - scaled.reduce((a, b) => a + b, 0)
  return scaled
}
const HEADER_COLUMNS = scale([2016, 3024, 2016, 3024])
const RECIPIENT_COLUMNS = scale([...ACCRUAL_RECIPIENT_WIDTHS])
const POLICY_COLUMNS = scale([...ACCRUAL_POLICY_WIDTHS])
const SIGNATURE_COLUMNS = scale([3355, 3355])
const ACCOUNTING_COLUMNS = scale([3370])

const BORDER = { style: BorderStyle.SINGLE, size: 4, color: COLOR.border }
const BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER }
const CELL_MARGINS = { top: 40, bottom: 40, left: 100, right: 100 }
/** Tabel polis berkolom tujuh, jadi jarak kiri-kanan selnya lebih rapat. */
const POLICY_CELL_MARGINS = { ...CELL_MARGINS, left: 80, right: 80 }

interface RunStyle {
  bold?: boolean
  color?: string
  size?: number
}

const run = (text: string, style: RunStyle = {}) =>
  new TextRun({
    text,
    font: FONT,
    size: style.size ?? SIZE.body,
    bold: style.bold,
    color: style.color,
  })

/** Isian dari sistem berwarna biru seperti placeholder template. */
const value = (text: string, style: RunStyle = {}) => run(text, { color: COLOR.value, ...style })

/** Kotak pilihan seperti template; spasi tak terputus supaya kotak tidak terpisah dari labelnya. */
const NBSP = "\u00A0"
const box = (checked: boolean) => (checked ? "[X]" : `[${NBSP}${NBSP}]`)
const choice = (checked: boolean, label: string) => `${box(checked)}${NBSP}${label}`

function paragraph(
  children: TextRun[],
  options: {
    align?: (typeof AlignmentType)[keyof typeof AlignmentType]
    before?: number
    after?: number
    /** Tetap satu halaman dengan paragraf atau baris tabel berikutnya. */
    keepNext?: boolean
  } = {}
) {
  return new Paragraph({
    children,
    alignment: options.align,
    spacing: { before: options.before ?? 0, after: options.after ?? 0 },
    keepNext: options.keepNext,
  })
}

function cell(
  children: Paragraph[],
  width: number,
  options: { fill?: string; span?: number; center?: boolean; margins?: typeof CELL_MARGINS } = {}
) {
  return new TableCell({
    children,
    width: { size: width, type: WidthType.DXA },
    columnSpan: options.span,
    borders: BORDERS,
    margins: options.margins ?? CELL_MARGINS,
    verticalAlign: options.center ? VerticalAlign.CENTER : VerticalAlign.TOP,
    shading: options.fill
      ? { type: ShadingType.CLEAR, fill: options.fill, color: "auto" }
      : undefined,
  })
}

const labelCell = (text: string, width: number, fill = COLOR.label) =>
  cell([paragraph([run(text, { bold: true })])], width, { fill })

function table(columns: number[], rows: TableRow[]) {
  return new Table({
    width: { size: columns.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: columns,
    layout: TableLayoutType.FIXED,
    rows,
  })
}

function heading(text: string) {
  return new Paragraph({
    children: [run(text, { bold: true, size: SIZE.heading, color: COLOR.navy })],
    spacing: { before: 160, after: 60 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: COLOR.navy, space: 1 } },
    keepNext: true,
  })
}

function headerTable(form: AccrualForm, meta: AccrualFormMeta) {
  const [labelWidth, valueWidth] = HEADER_COLUMNS
  return table(HEADER_COLUMNS, [
    new TableRow({
      children: [
        cell(
          [
            paragraph([run(ACCRUAL_TITLE, { bold: true, size: SIZE.title, color: "FFFFFF" })]),
            paragraph([
              run(`${meta.company}  |  Internal Pegawai Pialang Asuransi`, {
                size: SIZE.subtitle,
                color: COLOR.subtitle,
              }),
            ]),
          ],
          CONTENT,
          { fill: COLOR.navy, span: 4 }
        ),
      ],
    }),
    new TableRow({
      children: [
        cell(
          [
            paragraph([
              run("CATATAN PENTING: ", { bold: true, color: COLOR.note }),
              run(ACCRUAL_NOTE, { color: COLOR.note }),
            ]),
          ],
          CONTENT,
          { fill: COLOR.noteFill, span: 4 }
        ),
      ],
    }),
    new TableRow({
      children: [
        labelCell("No. Form Accrual:", labelWidth),
        cell([paragraph([value(form.formNo, { bold: true })])], valueWidth),
        labelCell("Periode Accrual:", labelWidth),
        cell([paragraph([value(accrualMonthLabel(form.month))])], valueWidth),
      ],
    }),
    new TableRow({
      children: [
        labelCell("Tanggal Pengajuan:", labelWidth),
        cell([paragraph([value(accrualDateLabel(meta.submittedOn))])], valueWidth),
        labelCell("Unit / Departemen:", labelWidth),
        cell(
          [
            paragraph([
              run(
                [choice(false, "Commercial"), choice(false, "Retail"), choice(false, "BD")].join("  ")
              ),
            ]),
          ],
          valueWidth
        ),
      ],
    }),
  ])
}

function submitterTable(meta: AccrualFormMeta) {
  const [labelWidth, valueWidth] = HEADER_COLUMNS
  const soft = (text: string) => labelCell(text, labelWidth, COLOR.soft)
  return table(HEADER_COLUMNS, [
    new TableRow({
      children: [
        soft("Nama Pegawai:"),
        cell([paragraph([value(meta.submitter.name)])], valueWidth),
        soft("NIK / ID Pegawai:"),
        cell([paragraph([run(BLANK)])], valueWidth),
      ],
    }),
    new TableRow({
      children: [
        soft("Jabatan:"),
        cell(
          [paragraph([meta.submitter.jobTitle ? value(meta.submitter.jobTitle) : run(BLANK)])],
          valueWidth
        ),
        soft("Email & No. HP:"),
        cell(
          [paragraph([value(meta.submitter.email)]), paragraph([run(`No. WA: ${BLANK}`)])],
          valueWidth
        ),
      ],
    }),
  ])
}

function recipientTable(form: AccrualForm) {
  const nasabah = accrualAccount(form.account).recipientType === "nasabah"
  const [labelWidth, valueWidth] = RECIPIENT_COLUMNS
  const soft = (text: string) => labelCell(text, labelWidth, COLOR.soft)
  return table(RECIPIENT_COLUMNS, [
    new TableRow({
      children: [
        soft("Jenis Penerima"),
        cell(
          [
            paragraph([
              run(
                `${choice(nasabah, "Nasabah / Tertanggung (Cashback)")}     ${choice(!nasabah, "Pihak Ketiga / Referrer (Referral Fee)")}`
              ),
            ]),
          ],
          valueWidth
        ),
      ],
    }),
    new TableRow({
      children: [
        soft("Nama & NIK/NPWP Penerima"),
        cell(
          [
            paragraph([
              run("Nama: "),
              form.recipientName ? value(form.recipientName, { bold: true }) : run(BLANK),
              run("   |   NIK/NPWP: "),
              form.recipientIdentity ? value(form.recipientIdentity) : run(BLANK),
            ]),
          ],
          valueWidth
        ),
      ],
    }),
    new TableRow({
      children: [
        soft("Dasar Hak / Perjanjian"),
        cell(
          [
            paragraph([
              run(
                [
                  choice(nasabah, "Tertanggung langsung"),
                  choice(false, `PKS / Referral Agreement No.: ${BLANK}`),
                  choice(false, "Persetujuan Khusus"),
                ].join("     ")
              ),
            ]),
          ],
          valueWidth
        ),
      ],
    }),
  ])
}

function policyTable(form: AccrualForm) {
  const digits = accrualDigits(form)
  const text = (t: string, style: RunStyle = {}, align?: "right" | "center", keepNext = false) =>
    paragraph([run(t, { size: SIZE.table, ...style })], {
      align:
        align === "right" ? AlignmentType.RIGHT : align === "center" ? AlignmentType.CENTER : undefined,
      keepNext,
    })
  const header = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: ACCRUAL_POLICY_COLUMNS.map((label, i) =>
      cell([text(label, { bold: true, color: "FFFFFF" }, "center")], POLICY_COLUMNS[i], {
        fill: COLOR.header,
        center: true,
        margins: POLICY_CELL_MARGINS,
      })
    ),
  })
  const rows = form.rows.map(
    (row, i) =>
      new TableRow({
        cantSplit: true,
        children: [
          // Baris terakhir menempel ke baris total supaya total tidak sendirian di halaman baru.
          text(String(i + 1), {}, "center", i === form.rows.length - 1),
          text(row.policyNo),
          text(row.insured),
          text(row.cob),
          text(row.insurer || "–"),
          text(accrualAmount(row.gross, digits), { color: COLOR.value }, "right"),
          text(accrualAmount(row.accrual, digits), { color: COLOR.value }, "right"),
        ].map((p, c) =>
          cell([p], POLICY_COLUMNS[c], {
            fill: i % 2 ? COLOR.soft : "FFFFFF",
            margins: POLICY_CELL_MARGINS,
          })
        ),
      })
  )
  const labelWidth = POLICY_COLUMNS.slice(0, 6).reduce((a, b) => a + b, 0)
  const total = new TableRow({
    cantSplit: true,
    children: [
      cell(
        [
          text(
            "Total Estimasi Accrual Bruto (Perkiraan Pajak: Rp _____ | Net: Rp _____):",
            { bold: true, color: COLOR.navy },
            "right"
          ),
        ],
        labelWidth,
        { fill: COLOR.total, span: 6, margins: POLICY_CELL_MARGINS }
      ),
      cell(
        [text(accrualMoney(form.total, digits), { bold: true, color: COLOR.navy }, "right")],
        POLICY_COLUMNS[6],
        { fill: COLOR.total, margins: POLICY_CELL_MARGINS }
      ),
    ],
  })
  return table(POLICY_COLUMNS, [header, ...rows, total])
}

function signatureTable(meta: AccrualFormMeta) {
  const [width] = SIGNATURE_COLUMNS
  const center = (children: TextRun[], before = 0, keepNext = false) =>
    paragraph(children, { align: AlignmentType.CENTER, before, keepNext })
  const signer = (name: TextRun | null, caption: string) =>
    cell(
      [
        center([run("_______________________")], 680),
        center([name ?? run(" ")]),
        center([run(caption)]),
        center([run(`Tanggal: ${BLANK}`)]),
      ],
      width
    )
  return table(SIGNATURE_COLUMNS, [
    new TableRow({
      cantSplit: true,
      children: [
        cell([center([run("Diajukan oleh", { bold: true })], 0, true)], width, { fill: COLOR.label }),
        cell([center([run("Diperiksa oleh", { bold: true })], 0, true)], width, { fill: COLOR.label }),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        signer(value(meta.submitter.name, { bold: true }), "Nama & TTD Pengaju"),
        signer(null, "Nama & TTD Atasan"),
      ],
    }),
  ])
}

function accountingTable() {
  const [width] = ACCOUNTING_COLUMNS
  return table(ACCOUNTING_COLUMNS, [
    new TableRow({
      cantSplit: true,
      children: [
        cell(
          [
            paragraph([run("Verifikasi & Jurnal Accounting", { bold: true })], {
              align: AlignmentType.CENTER,
              keepNext: true,
            }),
          ],
          width,
          { fill: COLOR.label }
        ),
      ],
    }),
    new TableRow({
      cantSplit: true,
      children: [
        cell(
          [
            paragraph([run(`Status: ${choice(false, "Dicatat")}  ${choice(false, "Revisi")}`)]),
            paragraph([run(`No. Jurnal: ${BLANK}`)]),
            paragraph([run(`Tgl Posting: ${BLANK}`)]),
            paragraph([run(`Paraf: ${BLANK}`)]),
          ],
          width
        ),
      ],
    }),
  ])
}

function formSection(form: AccrualForm, meta: AccrualFormMeta): ISectionOptions {
  const account = accrualAccount(form.account)
  const footerRun = (children: (string | (typeof PageNumber)[keyof typeof PageNumber])[]) =>
    new TextRun({ children, font: FONT, size: 14, color: COLOR.muted })
  return {
    properties: {
      page: {
        size: { width: PAGE.width, height: PAGE.height },
        margin: {
          top: PAGE.marginY,
          bottom: PAGE.marginY,
          left: PAGE.marginX,
          right: PAGE.marginX,
        },
        // Nomor halaman per form.
        pageNumbers: { start: 1 },
      },
    },
    footers: {
      default: new Footer({
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [
              footerRun([
                `${form.formNo} · Halaman `,
                PageNumber.CURRENT,
                " dari ",
                PageNumber.TOTAL_PAGES_IN_SECTION,
              ]),
            ],
          }),
        ],
      }),
    },
    children: [
      headerTable(form, meta),
      heading("BAGIAN A: DATA PENGAJU"),
      submitterTable(meta),
      heading("BAGIAN B: DATA CALON PENERIMA ACCRUAL"),
      recipientTable(form),
      heading("BAGIAN C: DATA POLIS & ESTIMASI ACCRUAL"),
      policyTable(form),
      paragraph([run(`Korespondensi report: ${accrualReference(form)}`, { size: SIZE.small, color: COLOR.muted })], {
        before: 60,
      }),
      paragraph(
        [run("Syarat / Rencana Realisasi Pembayaran: ", { bold: true }), value(account.realization)],
        { before: 80, after: 40 }
      ),
      heading("BAGIAN D: DISCLAIMER"),
      paragraph([run(ACCRUAL_DISCLAIMER, { size: SIZE.table })], { after: 80, keepNext: true }),
      signatureTable(meta),
      heading("BAGIAN E: PERSETUJUAN & PENCATATAN ACCOUNTING (INTERNAL)"),
      accountingTable(),
    ],
  }
}

export function buildAccrualDocument(
  forms: readonly AccrualForm[],
  meta: AccrualFormMeta
): Document {
  return new Document({
    creator: meta.company,
    title: "Form Accrual Marketing Expense",
    // Huruf bawaan dokumen, supaya isian yang diketik di sel kosong sama dengan isian sistem.
    styles: { default: { document: { run: { font: FONT, size: SIZE.body } } } },
    sections: forms.map((form) => formSection(form, meta)),
  })
}

/** Unduh file Word di browser. */
export async function exportAccrualDocx(
  forms: readonly AccrualForm[],
  meta: AccrualFormMeta,
  fileName: string
): Promise<void> {
  const { Packer } = await import("docx")
  const blob = await Packer.toBlob(buildAccrualDocument(forms, meta))
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `${fileName}.docx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Isi file Word untuk tes dan pemeriksaan di server. */
export async function accrualDocxBuffer(
  forms: readonly AccrualForm[],
  meta: AccrualFormMeta
): Promise<Buffer> {
  const { Packer } = await import("docx")
  return Packer.toBuffer(buildAccrualDocument(forms, meta))
}
