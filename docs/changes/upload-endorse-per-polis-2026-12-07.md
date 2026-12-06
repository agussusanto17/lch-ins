# No. endorsement upload per polis induk, dan tanggal 0 dibaca kosong

- **Tanggal:** 2026-12-07
- **Branch:** `fix/upload-endorse-per-polis`
- **PR:** (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Lanjutan `upload-polis-baris-tersembunyi-2026-12-06.md` (PR #365). Dari 205 baris gagal di file upload Agus, dua penyebab bukan salah isi file. Agus, 7 Desember 2026: "lanjut perbaiki dua celah itu".

1. **Endorsement dikelompokkan per isi CERTIFICATENO saja.**
   - Rekap LCH tidak punya no. endorsement. CERTIFICATENO baris ENDORSE berisi no. sertifikat yang diubah, atau 0. Urutan endorsement ada di kolom eseqno, tapi kolom itu tidak ada di sheet Per Polis.
   - Akibatnya 72 baris ENDORSE bersertifikat 0 dari banyak polis jadi satu "endorsement 0", lalu gagal karena periodenya beda.
   - Sertifikat 000001 dipakai dua polis berbeda, jadi keduanya dianggap satu endorsement.
2. **Tanggal berisi 0 dibaca sebagai 30 Desember 1899.**
   - Pesannya berupa konflik periode antarbaris, bukan tanggal kosong.
   - Server tidak memeriksa periode. Jadi polis yang semua barisnya bertanggal 0 dan lolos cek lain bisa tersimpan dengan periode 1899. Di file Agus semua baris bertanggal 0 (33 baris) gagal karena sebab lain, jadi tidak ada yang tersimpan.

Saat menelusuri alurnya, deklarasi MOP ternyata punya masalah yang sama. Di Rekap LCH Januari–Juni 2026, 926 no. sertifikat deklarasi dipakai lebih dari satu polis MOP. Karena no. polis unik, deklarasi kedua dilewati sebagai nomor yang sudah ada, atau di satu file tergabung dengan deklarasi polis MOP lain.

## Yang berubah

- **No. endorsement dan pembatalan dibuat dari no. polis induk, sertifikat, dan bulan produksi.**
  - Contoh: `45013025028257/000001/END/2026-01`. Tanpa sertifikat: `45040124004981/END/2026-01`. Pembatalan: `45040124004981/CANCEL/2026-03`.
  - Bulannya dari year's dan bulan prod LCH, atau bulan Tanggal Berlaku bila keduanya kosong.
  - Nomornya sama setiap kali file yang sama diupload, jadi upload ulang tetap dilewati.
  - Baris co-insurance satu endorsement (polis induk, sertifikat, dan bulan sama) digabung jadi satu endorsement dengan panel asuransinya, seperti polis biasa.
  - CERTIFICATENO yang diawali no. polis induk dipakai apa adanya. Itu nomor dari Rekap Produksi sistem, yang menulis no. polis endorsement di kolom itu.
  - Nomor yang sudah tercatat sebagai endorsement atau pembatalan di bawah polis induk yang sama juga dipakai apa adanya. Hasil upload lama yang memakai nomor sertifikat tetap dikenali dan dilewati.
  - CERTIFICATENO kosong tidak lagi ditolak untuk ENDORSE dan CANCEL.
  - Baris yang bulannya tidak terbaca menahan semua endorsement dengan polis induk dan sertifikat yang sama. Nomornya tidak bisa dibuat, jadi tidak jelas endorsement mana yang gagal.
- **Deklarasi MOP**: no. sertifikat yang juga dipakai polis MOP lain di file yang sama, atau sudah dipakai polis lain di Policy Database, disimpan dengan no. polis MOP di depannya, misalnya `45031125000896/005560`.
  - Sertifikat yang unik tetap disimpan apa adanya. Deklarasi yang sudah ada tidak berubah nomor dan upload ulangnya tetap dilewati.
- **0 dibaca kosong** di sdate, edate, Tanggal Berlaku, Jatuh Tempo Cicilan, dan CERTIFICATENO.
  - Pesannya "sdate kosong (0)" atau "edate kosong (0)".
  - `parseRecapDate` menganggap angka seri di bawah 1 kosong.
  - NEW bersertifikat 0 tidak lagi dibaca sebagai deklarasi atau sertifikat bernama "0".
- **Sheet Petunjuk** template: penjelasan CERTIFICATENO, tipe, serta sdate dan edate diperbarui.

## Asumsi

- **Satu polis dan sertifikat cukup satu endorsement per bulan produksi.** Sheet Per Polis tidak membawa eseqno, jadi dua endorsement di bulan yang sama tidak bisa dibedakan.
  - Di Rekap LCH Januari–Juni 2026 ada 5 dari 1.309 nomor seperti itu.
  - Barisnya ditahan dengan pesan yang sudah ada: "memakai polis dan asuransi yang sama dengan baris …, tapi nilainya beda. Gabungkan jadi satu baris …". Tidak ada yang tersimpan diam-diam.
- **Tidak ada no. sertifikat LCH yang diawali no. polis induknya.** Diperiksa di sampel Rekap LCH (0 dari 1.317 baris ENDORSE/CANCEL) dan di file Agus (0 dari 74). Aturan "diawali no. polis induk = nomor endorsement" hanya kena nomor dari Rekap Produksi sistem.

## File utama

- `lib/policy-import.ts`:
  - `changePolicyNo` untuk nomor endorsement;
  - penomoran per baris di `policiesFromRows` (`numberFor`, `mopsByCertificate`, `changeKey`);
  - `isBlank` dan `dateProblem` untuk sel 0;
  - `parseRecapDate` untuk serial di bawah 1;
  - teks sheet Petunjuk.
- Tes: `tests/policy-import.test.ts`.

## Dampak

- **Database:** tidak ada migrasi. Data lama tidak diubah.
- **Env:** tidak ada.
- **Deploy:** merge lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 558 lolos. Tes baru:
  - **Endorsement dan pembatalan dari empat polis induk.** Bersertifikat 0 dan 000001 dinomori per polis induk. Baris co-insurance digabung. Bulan diambil dari Tanggal Berlaku bila bulan produksi kosong. Upload ulang dan nomor lama dilewati. Baris yang bulannya rusak menahan saudaranya.
  - **Sertifikat deklarasi yang dipakai dua polis MOP.** Nomor diberi awalan MOP, sertifikat unik tetap. Sertifikat yang sudah dipakai polis lain diberi awalan. Upload ulang dilewati. Marine Cargo bersertifikat 0 jadi polis Baru.
  - **Tanggal 0.** Pesan "sdate kosong (0)" dan "edate kosong (0)", dan polisnya ditahan.
- **Simulasi dengan file Agus dan master data lokal**, lewat fungsi yang sama, tanpa simpan. Tampilan dialog tidak berubah.
  - Bila polis induknya sudah ada di Policy Database, 73 dari 74 baris endorsement siap, misalnya `45040124004981/END/2026-01`. Total baris siap 147, sebelumnya 74.
  - Bila polis induknya belum ada, ini kondisi sekarang karena induknya polis 2024–2025. Barisnya gagal dengan pesan "polis induk … belum ada di Policy Database; masukkan polisnya ke file ini (tipe NEW atau RENEWAL) atau catat dulu".
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Endorsement di file Agus baru bisa tersimpan setelah polis induknya ada di Policy Database, lewat upload NEW atau RENEWAL atau dicatat manual.
- Polis yang terupload sebelum perbaikan ini dengan sdate dan edate 0 tersimpan berperiode 30 Desember 1899. Belum diperiksa di produksi.
- Sisa baris gagal di file Agus sesuai isi file, dan perlu diperbaiki di filenya:
  - COB "0", "Standard Indonesian Earthquake", "PROTECTION & INDEMNITY", dan "PERSONAL ACCIDENT" tidak ada di Master Data;
  - 11 baris Marine Hull dengan edate sebelum sdate;
  - EF dobel;
  - komisi tanpa premi;
  - baris bertanggal 0.
- Rekap Produksi menulis no. polis endorsement hasil upload di CERTIFICATENO, misalnya `45013025028257/000001/END/2026-01`, bukan no. sertifikat saja. Bila Team LCH butuh sertifikatnya saja, potong dari nomor itu di export.
