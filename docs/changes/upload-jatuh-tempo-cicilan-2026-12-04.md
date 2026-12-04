# Kolom Jatuh Tempo Cicilan dan premi non direct di upload polis

- **Tanggal:** 2026-12-04
- **Branch:** `feat/upload-jatuh-tempo-cicilan`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Agus, 4 Desember 2026, untuk template upload polis:

- "Tambahkan tanggal jatuh tempo disebelah installment pada template upload"
- "Di template upload produksi polis juga tambah premi direct dan non direct"

Sampai sekarang kolom `Instl` hanya menandai baris cicilan supaya tidak dianggap dobel, lalu nilainya dijumlah. Polis hasil upload selalu tercatat dibayar sekaligus, jadi Rekap Produksi menulisnya satu baris dengan Instl 0.

Untuk premi direct dan non direct sudah ada kolom `Model Pembayaran Premi` sejak PR #356. Tapi tulisan "Non Direct" terbaca sebagai direct, karena isinya memuat kata "direct".

## Yang berubah

- **Kolom `Jatuh Tempo Cicilan`** di template, tepat setelah `Instl`. Isinya tanggal, dengan format yang sama seperti sdate (teks MM/DD/YYYY atau sel tanggal Excel).
- **Polis NEW dan RENEWAL dengan 2 sampai 10 nomor Instl dan jatuh tempo terisi** tersimpan sebagai premi installment, sama dengan jadwal di form polis.
  - Persen tiap cicilan = premi setelah diskon cicilan itu (jumlah semua asuransi dan sertifikat) ÷ premi setelah diskon polis. Cicilan terakhir menampung pembulatan.
  - Rekap Produksi lalu menulis satu baris per cicilan dengan Instl dan Jatuh Tempo Cicilan yang sama seperti file.
  - Dialog upload menampilkan "3x cicilan" di bawah premi pada pratinjau.
- **Jadwal yang tidak bisa dicatat menahan polisnya**, dengan pesan per polis:
  - jatuh tempo satu cicilan kosong, padahal cicilan lain terisi;
  - jatuh tempo cicilan yang sama berbeda antar asuransi atau sertifikat;
  - jatuh tempo tidak urut;
  - lebih dari 10 cicilan;
  - ada baris tanpa Instl di polis yang dicicil;
  - isinya bukan tanggal.
- **Tetap seperti sebelumnya** (premi dibayar sekaligus, jatuh tempo tidak disimpan) bila:
  - kolom jatuh tempo kosong semua;
  - polis hanya punya satu nomor Instl;
  - polisnya endorsement, pembatalan, atau deklarasi. Ketiganya tidak punya jadwal cicilan sendiri, sama dengan form polis.
- **`Model Pembayaran Premi`** mengenali premi non direct sebagai via rekening LCH. Bentuk yang dikenali: "Non Direct", "Non-Direct", "Nondirect", "Tidak langsung", dan "Bukan direct". "Direct" tetap langsung ke asuransi.
- **Sheet Petunjuk** mendapat baris Jatuh Tempo Cicilan. Baris Model Pembayaran Premi sekarang menjelaskan direct dan non direct.

## Asumsi

- **Premi direct = klien membayar langsung ke asuransi; non direct = via rekening LCH.** Ini sesuai permintaan Harry di PR #356: "keterangan premi direct asuransi atau via LCH". Kolom `INS_TYPE` di rekap LCH (DIRECT INSURANCE, COINSURANCE LEADER/MEMBER) adalah hal lain: itu leader/member, dan sudah dihitung dari panel asuransi.
- **Nama kolom tidak diganti.** Kolom tetap `Model Pembayaran Premi`, sama dengan Rekap Produksi dan form polis, supaya export bisa diunggah ulang.
- **Dasar persen adalah premi setelah diskon**, sama dengan arti persen cicilan di form polis. Kalau diskon tidak sebanding antar cicilan, premi bruto per cicilan di Rekap Produksi bisa sedikit beda dengan file. Nominal tagihan per cicilan tetap sama dengan file.
- **Data Harry Januari–Juni 2026** paling banyak berisi 6 cicilan per polis, jadi masih di bawah batas 10.

## File utama

- `lib/policy-import.ts`:
  - kolom `installmentDue`;
  - `installmentSchedule`;
  - `premiumInstallments` di draft;
  - `matchPaymentModel`;
  - Petunjuk.
- `app/(app)/policies/actions.ts`: `premiumInstallments` di skema draft upload.
- `lib/server/policy-import.ts`: jadwal diteruskan ke `createPolicies`. Server memeriksa ulang lewat `policyInstallmentsData`.
- `components/policies/policy-upload.tsx`: keterangan cicilan di pratinjau.
- Tes: `tests/policy-import.test.ts`.

## Dampak

- **Database:** tidak ada migrasi. Jadwal disimpan di kolom `premium_installments` yang sudah ada.
- **Env:** tidak ada.
- **Deploy:** merge lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 545 lolos. Tes baru:
  - template: Jatuh Tempo Cicilan tepat setelah Instl, dan ada di Petunjuk;
  - co-insurance MAG 60% dan Astra 40%, tiga cicilan 50/30/20 dengan diskon 5%. Jadwal tersimpan 50/30/20, dan sel tanggal Excel terbaca sama dengan teks. Rekap Produksi menulis 30/18/12 juta untuk MAG lengkap dengan jatuh temponya;
  - tanpa jatuh tempo, atau hanya satu Instl: dibayar sekaligus;
  - endorsement dengan jatuh tempo: diabaikan;
  - enam kasus error di atas;
  - "Non Direct" dan variasinya terbaca via LCH; "Direct" tetap direct.
- **Uji di localhost** (dev server port 3004, user Admin LCH) lewat dialog Upload Excel:
  - template diunduh dari tombol Template Excel. Kolom 48 Instl, kolom 49 Jatuh Tempo Cicilan;
  - file uji: polis co-insurance 3 cicilan, plus polis "Non Direct". Pratinjau menampilkan "3x cicilan", dan keduanya tersimpan;
  - database: jadwal 50/30/20 jatuh tempo 1 Des 2026, 1 Mar 2027, dan 1 Jun 2027, model direct. Polis Non Direct tersimpan `via_lch`;
  - Rekap Produksi dari database: tiga baris COMM per asuransi dengan nilai dan jatuh tempo persis seperti file;
  - popover Premi installment di Policy Database: 47,5 jt, 28,5 jt, dan 19 jt dari premi setelah diskon 95 jt;
  - data uji, audit, dan sesi uji sudah dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Rekap LCH mencatat sebagian polis per cicilan di bulan tagihnya: di file Januari–Juni ada 47 kombinasi no. polis dan tipe yang hanya muncul dengan satu nomor Instl, misalnya cicilan ke-3 saja. Sistem masih satu bulan produksi per polis. Kalau LCH ingin produksi per cicilan, itu perubahan model data, bukan perubahan upload.
- Catatan terkait:
  - `rekap-sum-insured-pembayaran-premi-2026-12-04.md` (PR #356, Model Pembayaran Premi);
  - `upload-polis-sertifikat-2026-12-04.md` (PR #351, identitas baris CERTIFICATENO + Instl).
