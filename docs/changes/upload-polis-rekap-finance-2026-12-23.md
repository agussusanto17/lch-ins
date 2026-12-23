# Upload polis: polis induk yang belum ada di sistem, COB OJK, dan Lokasi Penempatan

- **Tanggal:** 2026-12-23
- **Branch:** `feat/upload-rekap-finance`
- **PR:** #376
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Tim finance LCH meminta rekap produksi Januari–Maret 2026 (sekitar 15 ribu baris) masuk ke Policy Database, supaya datanya terlihat di Rekap Produksi dan laporan Produksi OJK (Agus, 23 Desember 2026).

Rekap itu dicoba lebih dulu dengan aturan upload dari `upload-polis-per-polis-2026-12-02.md` (PR #348) dan `upload-endorse-per-polis-2026-12-07.md` (PR #366), tanpa menyimpan data:

1. **Sekitar 12.600 dari 15.200 baris ditolak karena polis induknya tidak ada di sistem.** Barisnya sertifikat kargo dan endorsement atas polis yang terbit sebelum sistem dipakai. Endorsement harus punya polis induk, dan deklarasi harus di bawah polis MOP dari slip open cover.
2. **Laporan Produksi OJK akan kosong.** Laporan itu mengelompokkan polis per Lini Usaha OJK dan Lokasi Penempatan, dan keduanya tidak bisa diisi lewat upload.
3. **Lebih dari separuh sertifikat kargo ditandai dobel** karena premi dan periodenya sama, padahal no. sertifikatnya beda. Harry, 4 Desember 2026, untuk kasus yang sama di dalam satu file: "premi sama tapi no sertifikat berbeda kok dibilang dobel ya".
4. **Hampir semua baris tidak tertaut ke Database Klien.** Rekap menulis tertanggung tanpa "PT", sedangkan nama klien di sistem memakai "PT". Tanpa tautan klien, tanda SPIL Program dan source cabang klien tidak terbawa ke Rekap Produksi.

## Yang berubah

- **Perubahan polis yang induknya belum ada di sistem bisa disimpan, atas pilihan user.**
  - Dialog upload menyebut jumlah endorsement, pembatalan, dan deklarasi yang menunggu polis induk, jumlah polis induknya, dan contoh nomornya.
  - Centang "Simpan juga yang polis induknya belum ada" menyimpannya dengan no. polis induk sebagai teks. Tanpa centang barisnya ditolak seperti sebelumnya, supaya nomor yang salah ketik tetap ketahuan. Pilihannya kembali kosong setiap ganti file.
  - Tetap ditolak walau dicentang:
    - polis induknya ada di file yang sama tapi gagal; pesannya sekarang menyebut baris polis induk itu;
    - deklarasi di bawah polis yang ada di sistem atau di file, tapi bukan polis MOP dari slip open cover.
  - Upload ulang file yang sama tetap dilewati, termasuk yang induknya hanya teks.
- **Dua kolom baru di template upload: COB OJK dan Lokasi Penempatan.**
  - Namanya sama dengan kolom di sheet Rekap Produksi, jadi rekap dari sistem bisa langsung dipakai.
  - Isinya harus ada di Master Data. Boleh kosong: endorsement, pembatalan, dan deklarasi memakai isian polis induknya.
- **Klien ditautkan walau PT, CV, atau Tbk tidak ditulis di file.** "MAJU JAYA" tertaut ke klien "PT Maju Jaya". Nama persis tetap didahulukan. PT dan CV bernama sama dianggap dua badan usaha, dan nama yang cocok dengan lebih dari satu klien tidak ditautkan.
- **Sertifikat berbeda di polis induk yang sama tidak lagi ditandai dobel** di dialog upload, Report Operational, dan kolom Cek Dobel. No. polis yang sama persis, dan sertifikat yang sama di dua bulan produksi dengan isi yang sama, tetap ditandai.
- **No. polis induk berupa teks ikut dipakai di tempat lain:**
  - kolom policyno Rekap Produksi menulis no. polis induknya, bukan no. sertifikat;
  - pencarian di Policy Database menemukannya;
  - cetak endorsement menulisnya di "Attaching to and forming part of Policy No.";
  - PDF Rekap Produksi tidak lagi menulis no. endorsement atau sertifikat dari upload sebagai nomor slip;
  - form edit menampilkan nomornya dan menawarkan memilih polisnya bila sudah tercatat. Memilihnya hanya menautkan polis induk; premi, komisi, dan EF dari file tidak ditimpa data polis induk. Endorsement, pembatalan, dan deklarasi **baru** di form tetap harus memilih polis induk.

## File utama

- `lib/policy-import.ts`: kolom baru, `acceptMissingParents`, `missingParents`, `parentAsText`, dan `clientFinder`.
- `lib/policy-parent.ts`: aturan no. polis induk sebagai teks (`unlinkedParentNo`).
- `lib/production-duplicates.ts`: sertifikat jadi bagian identitas (`certificateKey`).
- `lib/server/policy-import.ts`, `lib/server/policies.ts`, `app/(app)/policies/actions.ts`: pemeriksaan yang sama di server.
- `components/policies/policy-upload.tsx`: kotak pilihan di atas hasil baca file.

## Dampak

- **Database:** tidak ada migrasi. No. polis induk memakai kolom `previous_policy_no` yang sudah ada.
- **Env:** tidak ada.
- **Deploy:** merge lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 605 lolos. Tes baru: polis induk yang tidak ada (ditolak, disimpan, upload ulang, dan MOP lain dengan no. sertifikat yang sama), polis induk yang gagal di file yang sama, deklarasi di bawah polis biasa, COB OJK dan Lokasi Penempatan, edit perubahan dengan induk teks, sertifikat berbeda yang tidak dobel, klien tanpa PT atau CV, dan PDF Rekap Produksi tanpa nomor slip untuk polis upload.
- Uji di database salinan lokal dengan rekap satu bulan yang sudah diubah ke format Per Polis (5.762 baris, 5.635 record):
  - tanpa centang 862 baris siap dan 4.900 gagal; dengan centang semua baris siap;
  - tersimpan dalam sekitar 95 detik, dan total premi, komisi, diskon, dan EF per mata uang sama dengan file.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Tidak ada tautan otomatis.** Bila polis induknya dicatat belakangan, endorsement dan deklarasinya tetap menyimpan nomornya sebagai teks sampai polis induknya dipilih di form edit.
- Perubahan tanpa polis induk di sistem menulis tanggal mulainya sendiri di kolom `sdate` Rekap Produksi, karena tanggal mulai polis induknya tidak tercatat.
- Endorsement tanpa polis induk di sistem muncul sebagai pilihan sendiri di form klaim.
- Rekap finance berformat satu baris per sub akun pnl, jadi tetap ditolak dialog upload. File itu perlu diubah dulu ke format Per Polis: EF digabung ke baris premi polisnya, dan cicilan yang dibukukan di bulan lain jadi ENDORSE.
- Kurs report masih kurs tetap, jadi nilai rupiah polis valuta asing berbeda dari rekap finance.
