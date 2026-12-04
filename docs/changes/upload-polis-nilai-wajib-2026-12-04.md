# Upload polis: premi, diskon, komisi, dan EF wajib diisi

- **Tanggal:** 2026-12-04
- **Branch:** `feat/upload-polis-nilai-wajib`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Masukan Harry untuk form Upload polis (4 Desember 2026): "Mandatory tambah: Premium discount, Commission, EF OC".

Sejak #348, kolom `Premium_Discount_OC`, `Commission_OC`, dan `EF_OC` wajib ada di file, tapi isinya boleh kosong. Sel kosong dibaca 0 tanpa peringatan. Akibatnya, komisi atau EF yang lupa diisi tersimpan sebagai polis dengan brokerage atau fee 0.

## Yang berubah

- **`Premium_Discount_OC`, `Commission_OC`, dan `EF_OC` wajib diisi**, sama seperti `Premium_Gross_OC`:
  - isi 0 bila tidak ada diskon, komisi, atau EF;
  - sel kosong ditolak dengan pesan "Premium_Discount_OC, EF_OC kosong; isi 0 bila tidak ada", dan polisnya tidak disimpan.
- **`Premium_Gross_OC` kosong juga ditolak.** Sebelumnya kolom ini sudah ditandai wajib (kuning), tapi sel kosong tetap dibaca 0. Polis tanpa premi menulis 0.
- **Template:** judul ketiga kolom itu kuning seperti kolom wajib lain. Sheet Petunjuk menulis "Wajib; 0 bila tidak ada".
- **Pesan yang sama untuk banyak baris digabung jadi satu**, dengan rentang baris. Contohnya "Baris 2–245: Premium_Discount_OC, EF_OC kosong; isi 0 bila tidak ada", bukan 244 pesan terpisah. Angka Gagal tetap dihitung per baris.
- **Teks petunjuk di dialog upload** menyebut keempat kolom wajib diisi, 0 bila tidak ada.

## Tidak berubah

- Kolom nilai lain (margin, sponsorship, dan kolom beban) tetap wajib ada di file, tapi isinya boleh kosong.
- Sheet Per Polis dari Rekap Produksi sudah menulis 0 untuk nilai kosong, jadi bisa diupload ulang tanpa diubah.

## File utama

- `lib/policy-import.ts`: kolom wajib, pesan kosong, `mergeRowErrors`, dan sheet Petunjuk.
- `components/policies/policy-upload.tsx`: teks petunjuk dialog.
- `tests/policy-import.test.ts`: satu tes baru. Baris uji kini mengisi 0 di kolom nilai wajib.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tanpa migrasi. Setelah merge, sinkronkan fork.
- **File Harry yang kolom diskon atau EF-nya dibiarkan kosong sekarang ditolak sampai diisi 0.** Contohnya `template-upload-polis-per-polis-double.xlsx`.

## Verifikasi

- `npx tsc --noEmit`, eslint, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 524 lolos. Tes baru mencakup:
  - sel kosong ditolak;
  - nilai 0 tersimpan;
  - premi kosong ditolak;
  - pesan empat baris digabung jadi "Baris 2–5".
- **Browser lokal, dialog upload dengan `template-upload-polis-per-polis-double.xlsx`:**
  - Dibaca 244, Gagal 244, satu pesan "Baris 2–245: Premium_Discount_OC, EF_OC kosong; isi 0 bila tidak ada". Tidak disimpan.
  - Salinan file yang sama dengan kedua kolom itu diisi 0 terbaca 1 polis Renewal, USD 169.765,00, brokerage 4,875%.
  - Sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Kolom wajib diatur lewat `required` di `COLUMNS`.** Kolom nilai bertanda `required` ditolak bila kosong. Kolom bertanda `present` hanya wajib ada di file.
