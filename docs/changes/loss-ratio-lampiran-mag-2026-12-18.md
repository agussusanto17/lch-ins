# Lampiran Loss Ratio per Asuransi seperti Excel produksi MAG

- **Tanggal:** 2026-12-18
- **Branch:** `feat/loss-ratio-lampiran-mag`
- **PR:** (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Agus, 18 Desember 2026, sambil mengirim kartu Loss Ratio per Asuransi dan Excel MAG "11. Produksi Lestari Cipta Hokindo all COB - Jan - Nov 26.xlsx" (di `documents/`, luar repo): "tolong dibuat format lampirannya seperti excel ini".

Excel MAG berisi lima sheet: Data Produksi, Sum Produksi, Klaim, Sum Klaim, dan COMPAR PREMI VS CLAIM. Report kita (PR #346) baru berisi sheet seperti COMPAR ditambah Keterangan.

## Yang berubah

**Isi file**
- **Satu asuransi:** urutan sheet sama dengan Excel MAG: `Data Produksi Des 26`, `Sum Produksi Des 26`, `Klaim Des 26`, `Sum Klaim Des 26`, `COMPAR PREMI VS CLAIM (Des)`, lalu `Keterangan`. Bulan di nama sheet mengikuti tanggal akhir periode.
- **Semua asuransi:** lampiran digabung. Data Produksi punya kolom `asuransi`, dan Sum Produksi dan Sum Klaim dikelompokkan per asuransi dulu. COMPAR tetap satu sheet per asuransi.

**Cakupan lampiran**
- Lampiran memuat tahun terakhir periode, yaitu baris "as at" di COMPAR: polis yang tahun polisnya mulai di tahun itu beserta endorsement, pembatalan, deklarasi, dan klaimnya. Tahun-tahun sebelumnya hanya ada di COMPAR.
- Semua nilai adalah bagian asuransi sesuai share, dalam IDR. Data Produksi juga memuat nilai mata uang asli (kolom `_OC`).

**Data Produksi**
- Kolom sama dengan data produksi MAG, ditambah `PPN_OC` dan `PPN`. Identitas polis sama dengan Rekap Produksi.
- `INS_TYPE` dihitung: satu asuransi = DIRECT INSURANCE, co-insurance = COINSURANCE LEADER atau COINSURANCE MEMBER.
- Nilai keluar (diskon, komisi, RM_Fee, PPN) ditulis negatif seperti MAG. MOP tanpa premi deposit tidak punya baris.

**Sum Produksi dan Sum Klaim**
- Tabel ringkasan bergaya pivot MAG: COB kuning tebal, tertanggung menjorok, Grand Total biru muda, judul `PRODUKSI … AS OF DESEMBER 2026` dan `CLAIM … AS OF …`.
- Sum Produksi: Premium_Gross, Discount, Commission, RM_Fee, PPN, dan Net Premi (rumus).
- Sum Klaim: Estimated Claim dan Claim Loss Ratio, tanpa klaim Rejected.
- Grand Total sama dengan baris "as at" di COMPAR.

**Klaim**
- List klaim dengan header Inggris dan Indonesia seperti MAG. Dua kolom tambahan: `Share` dan `Claim Loss Ratio`.
- Remark = tindak lanjut terakhir, Note = catatan klaim.

**COMPAR**
- Mulai kolom B dengan catatan akun di kolom H, judul header satu baris (tanpa baris baru), dan lebar kolom seperti Excel MAG.

**Dialog unduh**
- Kolom Asuransi kosong berarti semua asuransi (placeholder "Semua asuransi"). Sebelumnya "Semua asuransi" berupa pilihan, sehingga mengetik nama asuransi menyambung ke teks itu dan tidak menemukan apa pun.

## File utama

- `lib/loss-ratio-report.ts`: baris lampiran (`magAttachment`), ringkasan (`magProductionPivot`, `magClaimPivot`), dan penulis semua sheet (`fillInsurerCobLossRatio`).
- `lib/server/loss-ratio-report.ts`: `listLossRatioReport(start, end, { attachment: true })` memuat data rekap polis dan register klaim tahun lampiran.
- `lib/server/production-recap.ts`: `recapPoliciesById`, data Rekap Produksi per id polis.
- `lib/server/claim-statistics.ts`: `claimStatistics(where)`, register klaim untuk filter apa pun.
- `lib/production-recap.ts`: `recapIdentity`, kolom identitas satu baris rekap.
- `components/reports/report-catalog.tsx`, `app/(app)/reports/actions.ts`: unduhan meminta data lampiran.
- `tests/report-ojk-loss-ratio.test.ts`: layout COMPAR baru dan test lampiran.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan.

## Verifikasi

- `npx tsc --noEmit`, `npm run build`, dan eslint lolos. `node --import tsx --test tests/*.test.ts`: 564 lolos, 0 gagal.
- Test baru: isi Data Produksi (nilai negatif, PPN, INS_TYPE, MOP tanpa premi), Grand Total Sum Produksi dan Sum Klaim sama dengan baris "as at" COMPAR, susunan sheet satu dan semua asuransi.
- Data lokal (9 asuransi, 30 polis, 8 klaim): total lampiran sama dengan COMPAR di semua asuransi.
- Browser lokal (server produksi lokal, sesi uji sementara yang sudah dihapus): unduh satu asuransi dan semua asuransi dari menu Report, lalu isi file dibaca ulang.

## Catatan untuk yang melanjutkan

- **PPN ditulis di kolom sendiri.** Data MAG tidak memotong PPN dari Net Premi, sedangkan net premium report ini dikurangi PPN 2,2% atas brokerage dan EF (catatan `report-brokerage-ef-sebelum-ppn-2026-11-22.md`). Tanpa kolom PPN, Net Premi di Sum Produksi tidak akan sama dengan COMPAR.
- **Nilai klaim COMPAR bukan estimasi.** Sum Klaim MAG menjumlah Estimated Claim termasuk klaim outstanding. COMPAR kita memakai nilai disetujui/dibayar + adjuster fee − salvage (koreksi Team LCH, PR #285), jadi Sum Klaim memuat keduanya.
- **Tahun = tahun polis, bukan tahun produksi.** MAG mengelompokkan per tahun produksi; keputusan MoM review Phase 1 memakai tahun polis. Lampiran mengikuti COMPAR supaya jumlahnya cocok.
- **Nilai dibulatkan ke sen per polis per asuransi**, di COMPAR dan lampiran, supaya Grand Total persis sama. Angka COMPAR bisa bergeser beberapa sen dibanding sebelumnya.
- Nama status klaim diambil dari Master Data, jadi bukan istilah MAG (FULLY SETTLED, CLOSED).
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
