# Upload polis dari Excel format Per Polis

- **Tanggal:** 2026-12-02
- **Branch:** `feat/upload-polis-per-polis`
- **PR:** #<nomor> (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry mengirim "Contoh format simulasi Rekap Produksi Januari-Juni 2026.xlsx" (32.344 baris) lewat Agus, 2 Desember 2026. Isinya rekap produksi dari asuransi yang ingin dicatat di sistem:

- "soalnya ini produksi tehnik masih bro, kadang kita dapat dari asuransi rekapan gini nah kita mau upload ke produksi di tehnik jadi nanti jika ada dobel bisa ke cek otomatis ada yang sama ditandai gitu. bukan jadi data slip jadi data produksi di database polis bro".
- "Cashback ada bro kan sama seperti report produksi yang lu buat".
- Agus: "buatkan PR upload polis pakai template Per Polis".

Di sistem, produksi teknik adalah Database Polis: Rekap Produksi, report, dan Cek Dobel (#307) membacanya dari sana. Karena itu upload-nya membuat polis, bukan data rekap terpisah. Formatnya sheet Per Polis Rekap Produksi (#300), usulan Team LCH sendiri: satu baris per polis per asuransi, nilai tiap akun di kolomnya.

## Yang berubah

- **Policy Database, tombol Upload Excel** (role yang boleh kelola polis: Admin, Teknik, Policy Admin):
  - **Template Excel:** kolom sheet Per Polis, ditambah Tanggal Berlaku, TSI, dan No. Polis Sebelumnya. Sheet Petunjuk menjelaskan tiap kolom. Kolom wajib kuning; kolom yang diisi sistem abu-abu dan diabaikan.
  - Sheet Per Polis dari file Rekap Produksi juga bisa dibaca langsung.
  - **Preview sebelum disimpan:**
    - jumlah baris yang dibaca, siap disimpan, gagal, dan dilewati;
    - kesalahan per nomor baris Excel;
    - polis yang kemungkinan dobel;
    - tabel polis yang akan disimpan.
  - Disimpan 100 polis per kelompok. Satu kelompok tersimpan utuh atau tidak sama sekali.
- **Satu baris = satu polis per asuransi:**
  - Baris dengan nomor dan tipe yang sama digabung jadi satu polis. Share panel dihitung dari `Premium_Gross_OC`, dan share terbesar jadi As Leader.
  - Baris asuransi yang sama dijumlah, misalnya rekap per cicilan.
- **Tipe:**
  - NEW dan RENEWAL jadi polis Baru dan Renewal. No. polis sebelumnya boleh kosong, karena rekap asuransi tidak mencatatnya.
  - ENDORSE dan CANCEL jadi endorsement dan pembatalan. `policyno` = no. polis induk, `CERTIFICATENO` = nomornya sendiri, dan Tanggal Berlaku wajib. Induknya harus ada di Policy Database atau di file yang sama.
  - NEW dengan `CERTIFICATENO` jadi deklarasi MOP di bawah polis MOP dari slip open cover yang sudah ada.
- **Nilai dari file** (pendapatan negatif, beban positif, seperti Rekap Produksi):
  - Komisi jadi persen brokerage polis dan EF jadi persen fee per asuransi, keduanya sebelum PPN. Rekap Produksi menghitung ulang nilai yang sama.
  - Diskon, MARKETING-DISCOUNT BEBAN LCH (additional discount), dan O/I-MARGIN (deklarasi) masuk ke isian polis yang sudah ada.
  - **Isian polis baru:** O/I-SPONSORSHIP, MARKETING-CASHBACK, EXPENSE-COMMISIONS, MARKETING-REFERRAL FEE, dan MARKETING-PREMI BEBAN LCH. Report membaginya ke asuransi sesuai share.
- **Pencegahan dobel:**
  - No. polis yang sudah ada dilewati, termasuk saat file yang sama diupload lagi.
  - Polis yang isinya sama dengan polis lain, misalnya polis sementara dari CI, ditandai di preview dan di kolom Cek Dobel Rekap Produksi. Polisnya tetap disimpan.
  - Nomor yang sudah ada dilewati sebelum isian lain diperiksa, jadi upload ulang tidak memunculkan kesalahan lama.
  - Asuransi dan mata uang harus ada di Master Data. Simpan polis biasa membuat asuransi baru dari nama yang belum dikenal; dari file itu ditolak. Nama asuransi boleh singkatan yang hanya cocok ke satu asuransi ("MAG").
- **File yang salah format ditolak seluruhnya,** supaya nilainya tidak salah tempat atau hilang diam-diam:
  - **Format panjang Rekap Produksi** (punya kolom `sub akun pnl`): nilai semua akun ada di kolom komisi yang sama, jadi sponsorship dan cashback akan terbaca sebagai komisi.
  - **Kolom nilai `_OC` yang tidak dikenal,** misalnya `Premium_Commission_OC`.
  - **Kolom nilai Per Polis yang terhapus.** Isinya boleh kosong, tapi kolomnya harus ada.
- **Report yang ikut terisi:**
  - **Rekap Produksi:** baris sub akun O/I-SPONSORSHIP, COMM EXPENSE, MARKETING-CASHBACK, MARKETING-REFERRAL FEE, dan MARKETING-PREMI BEBAN LCH; kolomnya di sheet Per Polis.
  - **Reserve Basis:** O/I-SPONSORSHIP, MARKETING EXP-COMM, CASHBACK, REFERRAL FEE, dan PREMI BEBAN LCH.
  - **Laporan MOM:** kolom c, e (ditambah EXPENSE-COMMISIONS), f, g, dan i.
  - Polis lama dan polis dari form bernilai 0, jadi angka report sebelumnya tidak berubah.

## File utama

- `lib/policy-import.ts` (baru): definisi kolom, parser, pencocokan COB/asuransi/cover, tanda dobel, template.
- `lib/server/policy-import.ts` (baru) dan `importPoliciesAction` di `app/(app)/policies/actions.ts`: simpan per kelompok.
- `components/policies/policy-upload.tsx` (baru) dan `components/policies/policy-database.tsx`: drawer dan tombolnya.
- `prisma/schema.prisma`, `lib/data/types.ts`, `lib/server/policies.ts`: 5 isian nilai baru, ikut di audit trail polis.
- `lib/production-recap.ts`, `lib/server/production-recap.ts`, `lib/reserve-basis.ts`, `lib/mom-report.ts`: report.
- `docs/alur-kerja-sistem.md`: langkah Upload Excel di Tahap 4.
- `tests/policy-import.test.ts` (baru).

## Dampak

- **Database:** migrasi `20261202160000_nilai_lain_polis_upload` menambah 5 kolom di `policies` (`sponsorship_amount`, `cashback_amount`, `commission_expense_amount`, `referral_fee_amount`, `lch_premium_expense_amount`), semua `NOT NULL DEFAULT 0`.
- **Env:** tidak ada.
- **Deploy:** migrasi jalan saat build. Setelah merge, sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 514 lolos. 11 tes baru mencakup:
  - penggabungan co-insurance dan cicilan;
  - nilai yang ditulis ulang sama di Rekap Produksi, Reserve Basis, dan MOM;
  - endorsement, deklarasi, nomor yang dilewati, dan tanda dobel;
  - kesalahan per baris, format file yang ditolak, dan template.
- **Skrip dengan fungsi server asli di database lokal:**
  - file yang sama diupload lagi dilewati;
  - polis hasil upload yang diedit tanpa 5 nilai itu, seperti isian form polis, tetap menyimpan nilainya;
  - asuransi di luar Master Data ditolak.
- **Uji browser lokal** dengan file uji 8 baris:
  - Preview: 6 baris siap disimpan (4 polis: Baru 2, Renewal 1, Endorsement 1), 1 gagal (asuransi "LIPPO"), dan 1 dilewati.
  - Polis uji yang isinya sama dengan polis CI lokal ditandai dobel.
  - Setelah disimpan, panel 60/40, brokerage 15%, EF 10%, dan nilai sponsorship, cashback, referral fee, serta premi beban LCH cocok di database. Endorsement mendapat nomor urut 1.
  - Tidak ada asuransi baru yang terbuat.
  - Rekap Produksi Jan–Nov 2026 menulis baris sub akun baru per asuransi, dan Cek Dobel menandai kedua polis yang sama.
  - Polis, audit, dan sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Reserve tidak ikut.** Laporan Reserve Basis menghitungnya, dan baris reserve di contoh Harry tidak punya no. polis.
- **File contoh Harry ditolak apa adanya,** karena formatnya panjang (satu baris per akun P&L) dan 32.344 baris. Nilainya perlu dipindah ke kolom per akun, satu baris per polis per asuransi.
  - Kolom COB ditulis 43 cara dan asuransi 31 cara. Nilai yang tidak cocok dengan Master Data dilaporkan per baris.
  - 569 baris endorsement menempel ke 546 polis induk, sebagian besar terbit sebelum sistem dipakai. Polis induknya harus ikut diupload sebagai NEW atau RENEWAL.
  - Sertifikat SPIL butuh polis MOP-nya di sistem, dari slip open cover.
- **Bulan produksi** di report mengikuti Tanggal Berlaku atau `sdate`, bukan bulan booking asuransi.
- **Nilai IDR** di report memakai kurs tetap report, jadi bisa beda dengan kurs di rekap asuransi. Nilai mata uang asli sama.
- **Renewal tanpa no. polis sebelumnya** boleh lewat upload. Saat diedit di form polis, nomornya wajib diisi.
- **Sponsorship, cashback, dan beban lain belum bisa diedit di form polis.** Form tidak mengirimnya, jadi nilainya tetap saat polis diedit. Koreksinya: hapus polisnya lalu upload ulang.
- **EXPENSE-COMMISIONS** disimpan terpisah dari sharing LCH Singapore (isian polis yang sudah ada). Di Rekap Produksi, keduanya memakai sub akun COMM EXPENSE.
- Untuk upload deklarasi per polis MOP, batasnya tetap 1.000 baris per file. Upload Per Polis menerima 10.000 baris.
