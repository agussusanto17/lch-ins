# Rekap Produksi versi 2: EF MAG lewat nota manual, EF lain jadi sponsorship

- **Tanggal:** 2026-12-04
- **Branch:** `feat/rekap-produksi-versi-2`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Harry yang diteruskan Agus (4 Desember 2026):

- "Laporan Produksi ada 2 versi: sesuai yg udah ada skrng / buatkan laporan EF (MAG) itu menjadi tambahan komisi untuk LCH tapi dengan nama tertanggung yg berbeda (nota manual). untuk EF non MAG menjadi other income sponsorship."
- Agus: "Pakai nota mag tapi datanya nanti kita yang cari dari polis lain."

Ini PR kedua dari tiga PR bertumpuk untuk permintaan yang sama, di atas PR #356 (sum insured dan model pembayaran premi). PR berikutnya: cut off produksi tanggal 5 bulan berikutnya.

Di Rekap Produksi yang sekarang (versi 1), EF ditulis sebagai baris EF dengan Sub akun EF asuransinya ("EF" atau "EF (MAG)"). Dalam praktik LCH, EF dari MAG ditagih sebagai komisi lewat nota manual atas nama tertanggung polis MAG lain, dan EF asuransi lain dibukukan sebagai pendapatan sponsorship.

## Yang berubah

- **Report baru "Rekap Produksi Versi 2"** di halaman Report, kelompok Produksi, di sebelah Rekap Produksi.
  - Hak akses, dasar tanggal (tanggal mulai polis), dan kolomnya sama dengan Rekap Produksi.
  - Workbook berisi sheet Rekap Produksi dan Keterangan, tanpa sheet Per Polis.
  - Rekap Produksi versi 1 tidak berubah.
- **Baris EF di versi 2:**
  - **EF MAG** (asuransi dengan Sub akun EF "EF (MAG)" di Master Data > Asuransi & Adjuster) ditulis sebagai baris **COMM**. Nilainya di `Premium_Commission_OC`, `Premium_Commission`, dan `(Income)/Beban`.
    - Kolom identitas diambil dari Polis Nota EF MAG: tertanggung, no. polis, tipe, COB, type of cover, grouping, dan sejenisnya.
    - Bulan produksi, asuransi, mata uang, kurs, cicilan, dan nilainya tetap dari polis asal.
    - Kolom Note berisi polis asalnya, misalnya "EF MAG dari polis 018/... (PT ...)".
  - **Kalau Polis Nota EF MAG belum dipilih**, baris COMM tetap atas nama polis asal dengan Note "EF MAG: polis nota EF MAG belum dipilih di Policy Database". Dengan begitu EF MAG tidak hilang dari report.
  - **EF asuransi lain** ditulis sebagai **O/I-SPONSORSHIP** (akun pnl INCOME), nilainya di `(Income)/Beban`, sama seperti sponsorship dari upload Per Polis.
  - Jumlah `(Income)/Beban` versi 1 dan versi 2 sama; yang berubah hanya baris dan akunnya.
- **Polis: isian baru Polis Nota EF MAG.**
  - Muncul di form polis kalau salah satu asuransinya MAG dengan additional fee lebih dari 0, atau kalau isiannya sudah terisi. Letaknya setelah Tanggal Premi Dibayar.
  - Pilihannya polis Baru atau Renewal lain yang punya asuransi MAG; dicari dengan no. polis atau tertanggung. Server menolak polis yang sama dan polis selain Baru/Renewal.
  - Endorsement, pembatalan, dan deklarasi yang kosong ikut Polis Nota EF MAG polis induknya. Kalau diisi, isiannya sendiri yang dipakai.
  - Boleh diisi belakangan, termasuk oleh Finance saat menyusun nota.
  - Kolom baru "Polis Nota EF MAG" di export Policy Database. Riwayat perubahan menampilkan label "Polis nota EF MAG" dengan no. polisnya.
- **Sheet Keterangan versi 2** menjelaskan aturan di atas, ditambah keterangan kolom versi 1 selain Per Polis.

## Asumsi

- **Tipe dan no. polis di baris EF MAG ikut polis nota.** Nota manualnya dibuat atas nama polis itu, jadi baris endorsement atau pembatalan polis asal juga tercatat atas nama polis nota (tipe polis nota, biasanya NEW). Transaksi asalnya tetap terbaca di kolom Note dan bulannya.
- **Hanya polis MAG yang bisa jadi polis nota** ("pakai nota MAG"). Pembatasan ini hanya di pilihan form; server hanya memastikan polisnya ada, bukan polis ini sendiri, dan bertipe Baru atau Renewal.
- **Renewal tidak menyalin Polis Nota EF MAG**, karena nota biasanya memakai polis MAG tahun berjalan. Dipilih lagi di polis renewal.
- **Polis nota boleh di luar periode report.** Datanya diambil terpisah, bukan dari daftar polis periode itu.
- **Polis nota yang dihapus** membuat isian polis asal kosong (FK ON DELETE SET NULL), lalu baris EF MAG kembali atas nama polis asal dengan Note "belum dipilih".
- **Report lain tidak berubah:** Reserve Basis, Laporan MOM, Loss Ratio, laporan OJK, sheet Per Polis, dan upload Per Polis tetap memakai aturan versi 1.

## File utama

- `prisma/schema.prisma`, `prisma/migrations/20261204120000_policy_ef_note/`: kolom `policies.ef_note_policy_id` (FK ke `policies`, ON DELETE SET NULL).
- `lib/production-recap.ts`: `RecapVersion`, baris EF versi 2 (`recapRows(..., version)`), kolom identitas polis nota (`NOTE_IDENTITY`), `RECAP_NOTES_V2`, `fillProductionRecap(..., version)` tanpa Per Polis di versi 2.
- `lib/server/production-recap.ts`: ambil polis nota (isian polis atau polis induk) beserta data rekapnya; include rekap jadi satu konstanta `recapInclude`.
- `lib/server/policies.ts`, `app/(app)/policies/actions.ts`: simpan dan validasi Polis Nota EF MAG, audit.
- `components/policies/policy-form.tsx`, `components/policies/policy-database.tsx`: isian form, kolom export.
- `lib/report-catalog.ts`, `components/reports/report-catalog.tsx`: kartu dan unduhan Rekap Produksi Versi 2.
- `lib/server/audit.ts`, `components/audit/audit-fields.ts`: riwayat perubahan menampilkan no. polis nota.
- Tes: `tests/production-recap.test.ts`, `tests/report-catalog.test.ts`.

## Dampak

- **Database:** migrasi `20261204120000_policy_ef_note` menambah satu kolom nullable dan FK. Berjalan otomatis saat build; data lama tidak diubah.
- **Env:** tidak ada.
- **Deploy:** merge PR #356 dulu, lalu PR ini, lalu sinkronkan fork. Migrasi ikut jalan saat build di Vercel dan VPS.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang diubah, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 534 lolos. Tes baru:
  - versi 2: EF MAG jadi COMM dengan identitas polis nota, bulan/asuransi/mata uang tetap dari polis asal, Note berisi polis asal; EF asuransi lain jadi O/I-SPONSORSHIP; jumlah sama dengan versi 1; polis tanpa nota diberi Note "belum dipilih"; cicilan tetap dibagi per cicilan;
  - workbook versi 2: sheet Rekap Produksi dan Keterangan, tanpa Per Polis.
- **Cek lokal dengan sesi uji (Playwright, Chrome headless).** Data lokal tidak punya polis MAG dengan EF, jadi Sub akun EF Astra Buana sementara diubah ke "EF (MAG)", lalu dikembalikan.
  - Form edit polis 018/LCH-PLCMT/CI-MV/XI/2026 (Astra 60% EF MAG, Sinar Mas 40% EF biasa) menampilkan Polis Nota EF MAG. Pencarian "021" menampilkan 021/LCH-PLCMT/CI-MV/XI/2026; dipilih lalu Simpan, tersimpan di database.
  - Audit Trail mencatat satu perubahan "Polis nota EF MAG".
  - Halaman Report menampilkan kartu Rekap Produksi Versi 2.
  - Rekap 2026 versi 2 untuk polis 018 dan turunannya (pendapatan bertanda minus, seperti format LCH):
    - EF Astra NEW Januari (−589.687,50) menjadi COMM atas nama 021 dengan Note "EF MAG dari polis 018/...";
    - endorsement 019 (−5.318,32) dan pembatalan 020 (+79.113,70) ikut ke 021 di bulan November tanpa diisi sendiri;
    - EF Sinar Mas menjadi O/I-SPONSORSHIP;
    - jumlah `(Income)/Beban` versi 1 dan versi 2 sama (−1.626.292,82).
  - Workbook versi 2: sheet Rekap Produksi (56 kolom) dan Keterangan, judul "Keterangan Rekap Produksi Versi 2".
- Isian sementara polis 018, Sub akun EF Astra Buana, audit-nya, dan sesi uji sudah dikembalikan atau dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Pilihan polis nota diambil dari daftar polis yang sudah dimuat Policy Database. Kalau nanti Policy Database dibuat paginasi server, pilihan ini perlu pencarian ke server.
- Kalau Team LCH ingin EF MAG versi 2 juga muncul di Reserve Basis atau Laporan MOM sebagai komisi, aturan yang sama perlu dipasang di `lib/reserve-basis.ts` dan `lib/mom-report.ts`.
- Catatan terkait: `rekap-sum-insured-pembayaran-premi-2026-12-04.md` (PR #356).
