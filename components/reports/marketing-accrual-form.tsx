import * as React from "react"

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
import { cn } from "@/lib/utils"

/*
 * Warna dan ukuran dari template Form_Accrual_Cashback_Referral_Fee_Pialang_Asuransi.docx: isian
 * sistem berwarna biru seperti placeholder template, isian manual berupa garis.
 */
const NAVY = "bg-[#1E2D3D] text-white"
const LABEL = "bg-[#E8EEF3] font-bold"
const SOFT_LABEL = "bg-[#F7F9FB] font-bold"
const VALUE = "text-[#0F4C81]"
const CELL = "border border-[#C5D1DC] px-[5pt] py-[2.5pt] align-top"
/** Tabel polis berkolom tujuh, jadi jarak kiri-kanan selnya lebih rapat. */
const POLICY_CELL = cn(CELL, "px-[4pt]")
const BLANK = "_______________"

const percent = (twip: number) => `${(twip / 100.8).toFixed(2)}%`

/** Nama halaman cetak per form, supaya footer setiap halaman memuat nomor form itu sendiri. */
const pageName = (index: number) => `accrual-${index + 1}`

/**
 * Footer berisi nomor form dan periode, tanpa "Halaman x dari y": penghitung halaman browser
 * berjalan untuk seluruh file, jadi form satu lembar akan terbaca seperti kekurangan halaman.
 */
function pageStyles(forms: readonly AccrualForm[]) {
  const footers = forms.map((form, i) => {
    const text = `${form.formNo} · ${accrualMonthLabel(form.month)}`.replace(/[^\w /.·-]/g, "")
    return `@page ${pageName(i)} { @bottom-right { content: "${text}"; font: 7pt Arial, sans-serif; color: #4B5563; } }`
  })
  return ["@page { size: A4 portrait; margin: 12mm 14mm 14mm; }", ...footers].join("\n")
}

/** Nomor polis panjang patah setelah garis miring, bukan di tengah kode. */
function Breakable({ text }: { text: string }) {
  const parts = text.split("/")
  return (
    <>
      {parts.map((part, i) => (
        <React.Fragment key={i}>
          {part}
          {i < parts.length - 1 ? (
            <>
              /<wbr />
            </>
          ) : null}
        </React.Fragment>
      ))}
    </>
  )
}

function Box({ checked }: { checked: boolean }) {
  return (
    <span className="mr-[3pt] inline-flex size-[8.5pt] items-center justify-center border border-[#1E2D3D] align-[0.5pt] text-[7pt] leading-none font-bold text-[#0F4C81]">
      {/* Kotak kosong tetap berisi X tak terlihat supaya sejajar dengan kotak yang dipilih. */}
      <span className={cn(!checked && "invisible")}>X</span>
    </span>
  )
}

function Choice({ checked, children }: { checked: boolean; children: React.ReactNode }) {
  return (
    <span className="mr-[10pt] inline-block whitespace-nowrap last:mr-0">
      <Box checked={checked} />
      {children}
    </span>
  )
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mt-[8pt] mb-[3pt] border-b-[1.5pt] border-[#1E2D3D] pb-[1pt] text-[10.5pt] font-bold text-[#1E2D3D] break-after-avoid">
      {children}
    </h3>
  )
}

function Form({ form, meta, index }: { form: AccrualForm; meta: AccrualFormMeta; index: number }) {
  const account = accrualAccount(form.account)
  const digits = accrualDigits(form)
  const nasabah = account.recipientType === "nasabah"
  return (
    <section
      style={{ page: pageName(index) }}
      className={cn(
        "text-[9pt] leading-tight text-[#1E2D3D]",
        index > 0 &&
          "print-break mt-10 border-t border-dashed border-[#C5D1DC] pt-10 print:mt-0 print:border-0 print:pt-0"
      )}
    >
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col className="w-[20%]" />
          <col className="w-[30%]" />
          <col className="w-[20%]" />
          <col className="w-[30%]" />
        </colgroup>
        <tbody>
          <tr>
            <td colSpan={4} className={cn(CELL, NAVY, "px-[8pt] py-[6pt]")}>
              <p className="text-[13pt] font-bold">{ACCRUAL_TITLE}</p>
              <p className="text-[9.5pt] text-[#E2E8F0]">
                {meta.company} | Internal Pegawai Pialang Asuransi
              </p>
            </td>
          </tr>
          <tr>
            <td colSpan={4} className={cn(CELL, "bg-[#FDF3DF] text-[#7C2D12]")}>
              <span className="font-bold">CATATAN PENTING: </span>
              {ACCRUAL_NOTE}
            </td>
          </tr>
          <tr>
            <td className={cn(CELL, LABEL)}>No. Form Accrual:</td>
            <td className={cn(CELL, VALUE, "font-bold")}>{form.formNo}</td>
            <td className={cn(CELL, LABEL)}>Periode Accrual:</td>
            <td className={cn(CELL, VALUE)}>{accrualMonthLabel(form.month)}</td>
          </tr>
          <tr>
            <td className={cn(CELL, LABEL)}>Tanggal Pengajuan:</td>
            <td className={cn(CELL, VALUE)}>{accrualDateLabel(meta.submittedOn)}</td>
            <td className={cn(CELL, LABEL)}>Unit / Departemen:</td>
            <td className={CELL}>
              <Choice checked={false}>Commercial</Choice>
              <Choice checked={false}>Retail</Choice>
              <Choice checked={false}>BD</Choice>
            </td>
          </tr>
        </tbody>
      </table>

      <SectionHeading>BAGIAN A: DATA PENGAJU</SectionHeading>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col className="w-[20%]" />
          <col className="w-[30%]" />
          <col className="w-[20%]" />
          <col className="w-[30%]" />
        </colgroup>
        <tbody>
          <tr>
            <td className={cn(CELL, SOFT_LABEL)}>Nama Pegawai:</td>
            <td className={cn(CELL, VALUE)}>{meta.submitter.name}</td>
            <td className={cn(CELL, SOFT_LABEL)}>NIK / ID Pegawai:</td>
            <td className={CELL}>{BLANK}</td>
          </tr>
          <tr>
            <td className={cn(CELL, SOFT_LABEL)}>Jabatan:</td>
            <td className={cn(CELL, meta.submitter.jobTitle && VALUE)}>
              {meta.submitter.jobTitle || BLANK}
            </td>
            <td className={cn(CELL, SOFT_LABEL)}>Email &amp; No. HP:</td>
            <td className={CELL}>
              <span className={cn(VALUE, "break-all")}>{meta.submitter.email}</span>
              <br />
              No. WA: {BLANK}
            </td>
          </tr>
        </tbody>
      </table>

      <SectionHeading>BAGIAN B: DATA CALON PENERIMA ACCRUAL</SectionHeading>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col style={{ width: percent(ACCRUAL_RECIPIENT_WIDTHS[0]) }} />
          <col />
        </colgroup>
        <tbody>
          <tr>
            <td className={cn(CELL, SOFT_LABEL)}>Jenis Penerima</td>
            <td className={CELL}>
              <Choice checked={nasabah}>Nasabah / Tertanggung (Cashback)</Choice>
              <Choice checked={!nasabah}>Pihak Ketiga / Referrer (Referral Fee)</Choice>
            </td>
          </tr>
          <tr>
            <td className={cn(CELL, SOFT_LABEL)}>Nama &amp; NIK/NPWP Penerima</td>
            <td className={CELL}>
              Nama:{" "}
              <span className={cn(form.recipientName && VALUE, form.recipientName && "font-bold")}>
                {form.recipientName ?? BLANK}
              </span>
              &nbsp;&nbsp;|&nbsp;&nbsp;NIK/NPWP:{" "}
              <span className={cn(form.recipientIdentity && VALUE)}>
                {form.recipientIdentity ?? BLANK}
              </span>
            </td>
          </tr>
          <tr>
            <td className={cn(CELL, SOFT_LABEL)}>Dasar Hak / Perjanjian</td>
            <td className={CELL}>
              <Choice checked={nasabah}>Tertanggung langsung</Choice>
              <Choice checked={false}>PKS / Referral Agreement No.: {BLANK}</Choice>
              <Choice checked={false}>Persetujuan Khusus</Choice>
            </td>
          </tr>
        </tbody>
      </table>

      <SectionHeading>BAGIAN C: DATA POLIS &amp; ESTIMASI ACCRUAL</SectionHeading>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          {ACCRUAL_POLICY_WIDTHS.map((width, i) => (
            <col key={i} style={{ width: percent(width) }} />
          ))}
        </colgroup>
        <thead>
          <tr className="bg-[#2C4257] text-center font-bold text-white">
            {ACCRUAL_POLICY_COLUMNS.map((label) => (
              <th key={label} className={cn(POLICY_CELL, "align-middle")}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-[8.5pt]">
          {form.rows.map((row, i) => (
            <tr key={i} className={cn("break-inside-avoid", i % 2 ? "bg-[#F7F9FB]" : "bg-white")}>
              <td className={cn(POLICY_CELL, "text-center")}>{i + 1}</td>
              <td className={cn(POLICY_CELL, "[overflow-wrap:anywhere]")}>
                <Breakable text={row.policyNo} />
              </td>
              <td className={cn(POLICY_CELL, "[overflow-wrap:anywhere]")}>{row.insured}</td>
              <td className={cn(POLICY_CELL, "[overflow-wrap:anywhere]")}>{row.cob}</td>
              <td className={cn(POLICY_CELL, "[overflow-wrap:anywhere]")}>{row.insurer || "–"}</td>
              <td className={cn(POLICY_CELL, VALUE, "text-right whitespace-nowrap")}>
                {accrualAmount(row.gross, digits)}
              </td>
              <td className={cn(POLICY_CELL, VALUE, "text-right whitespace-nowrap")}>
                {accrualAmount(row.accrual, digits)}
              </td>
            </tr>
          ))}
          <tr className="break-inside-avoid break-before-avoid bg-[#DCE5EE] font-bold">
            <td colSpan={6} className={cn(POLICY_CELL, "text-right")}>
              Total Estimasi Accrual Bruto (Perkiraan Pajak: Rp _____ | Net: Rp _____):
            </td>
            <td className={cn(POLICY_CELL, "text-right whitespace-nowrap")}>
              {accrualMoney(form.total, digits)}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="mt-[3pt] text-[7.5pt] text-[#4B5563]">
        Korespondensi report: {accrualReference(form)}
      </p>
      <p className="mt-[5pt] mb-[2pt]">
        <span className="font-bold">Syarat / Rencana Realisasi Pembayaran:</span>{" "}
        <span className={VALUE}>{account.realization}</span>
      </p>

      <div className="break-inside-avoid">
        <SectionHeading>BAGIAN D: DISCLAIMER</SectionHeading>
        <p className="mb-[4pt] text-[8.5pt]">{ACCRUAL_DISCLAIMER}</p>
        {/* Lebar seperti template: tanda tangan 2/3 halaman, verifikasi accounting 1/3. */}
        <table className="w-2/3 table-fixed border-collapse text-center">
          <tbody>
            <tr>
              <td className={cn(CELL, LABEL)}>Diajukan oleh</td>
              <td className={cn(CELL, LABEL)}>Diperiksa oleh</td>
            </tr>
            <tr>
              <td className={cn(CELL, "pt-[34pt]")}>
                <p>_______________________</p>
                <p className={cn(VALUE, "font-bold")}>{meta.submitter.name}</p>
                <p>Nama &amp; TTD Pengaju</p>
                <p>Tanggal: {BLANK}</p>
              </td>
              <td className={cn(CELL, "pt-[34pt]")}>
                <p>_______________________</p>
                <p>&nbsp;</p>
                <p>Nama &amp; TTD Atasan</p>
                <p>Tanggal: {BLANK}</p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="break-inside-avoid">
        <SectionHeading>BAGIAN E: PERSETUJUAN &amp; PENCATATAN ACCOUNTING (INTERNAL)</SectionHeading>
        <table className="w-1/3 table-fixed border-collapse">
          <tbody>
            <tr>
              <td className={cn(CELL, LABEL, "text-center")}>Verifikasi &amp; Jurnal Accounting</td>
            </tr>
            <tr>
              <td className={cn(CELL, "leading-relaxed")}>
                <p>
                  Status: <Choice checked={false}>Dicatat</Choice>
                  <Choice checked={false}>Revisi</Choice>
                </p>
                <p>No. Jurnal: {BLANK}</p>
                <p>Tgl Posting: {BLANK}</p>
                <p>Paraf: {BLANK}</p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}

/**
 * Form accrual marketing expense untuk dicetak (A4 tegak), satu form per halaman baru. Isinya
 * sama dengan file Word dari tombol Save Word (lib/marketing-accrual-docx.ts).
 */
export function MarketingAccrualForms({
  forms,
  meta,
}: {
  forms: readonly AccrualForm[]
  meta: AccrualFormMeta
}) {
  return (
    <>
      <style>{pageStyles(forms)}</style>
      {forms.map((form, i) => (
        <Form key={form.formNo} form={form} meta={meta} index={i} />
      ))}
    </>
  )
}
