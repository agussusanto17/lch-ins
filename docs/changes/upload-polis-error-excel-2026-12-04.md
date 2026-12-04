# Unduh Excel baris gagal di upload polis

- **Tanggal:** 2026-12-04
- **Branch:** `feat/upload-polis-error-excel`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Permintaan Agus, 4 Desember 2026, dengan screenshot dialog Upload Polis dari Excel berisi 17 baris gagal: "ini error bisa jadi ditarik excel ga dan diwarnai merah jadi user tinggal revisi yang salahnya".

Sampai sekarang alasan gagal hanya tampil sebagai daftar di dialog. Pesan yang sama juga digabung per rentang baris ("Baris 2–245: …"), jadi user harus mencocokkan sendiri nomor baris dengan filenya.

## Yang berubah

- **Tombol "Unduh Excel baris gagal"** di blok error dialog upload. Tombol ini muncul setelah file dibaca, dan juga di hasil upload bila ada yang gagal saat disimpan.
- **Isi file unduhan:** file yang diupload user, dengan perubahan berikut:
  - baris gagal diwarnai merah muda, dari kolom A sampai kolom alasan;
  - kolom baru **Keterangan Error** di kanan kolom terakhir yang berisi, memuat alasan per baris;
  - sheet lain dan isian user tidak diubah.
- **Nama file** = nama file asli + `-error.xlsx`. Kalau file error diupload dan diunduh lagi, namanya tidak bertambah `-error-error`.
- **Baris lain satu polis ikut merah dengan alasannya sendiri.** Satu polis disimpan utuh atau tidak sama sekali, contohnya:
  - "PAR/2026/0003: baris 5 polis ini gagal, jadi polisnya tidak disimpan";
  - "… belum disimpan karena baris 7".
- **Gagal saat disimpan di server** (misalnya sesi berakhir di tengah upload): baris polis yang belum tersimpan ikut ditandai dengan alasan dari server.
- **File error bisa langsung diupload ulang** setelah diperbaiki:
  - kolom Keterangan Error diabaikan;
  - polis yang sudah tersimpan dilewati;
  - tanda merah dan keterangan dari file error sebelumnya dihapus dulu, jadi baris yang sudah benar tidak merah lagi.
- **`policiesFromRows`** sekarang mengembalikan `rowErrors`, yaitu alasan per baris Excel. Daftar `errors` di dialog tidak berubah.

## Asumsi

- **Isi file tetap utuh, bukan hanya baris gagal.** Ini sesuai permintaan "user tinggal revisi yang salahnya": baris benar tetap ada, dan saat upload ulang dilewati karena nomornya sudah tersimpan.
- **Baris dobel yang tidak dihitung dan polis yang dilewati tidak diwarnai,** karena keduanya bukan kesalahan.
- **Warna merah muda dengan teks merah tua** sama dengan format bawaan Excel "Light Red Fill with Dark Red Text".

## File utama

- `lib/policy-import.ts`:
  - `rowErrors`;
  - `policyImportSheet` dan `sheetRows` (sebelumnya di komponen);
  - `markPolicyImportErrors`.
- `components/policies/policy-upload.tsx`:
  - isi file disimpan di memori untuk file error;
  - tombol unduh;
  - baris gagal dari server.
- `components/shared/upload-summary.tsx`: slot `action` opsional di bawah daftar error. Pemakai lain tidak berubah.
- Tes: `tests/policy-import.test.ts`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** merge lalu sinkronkan fork. Semua proses berjalan di browser; tidak ada yang dikirim ke server.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 546 lolos. Tes baru mencakup:
  - alasan per baris untuk EF_OC kosong, asuransi tidak dikenal, baris lain polis co-insurance, dan baris kembar;
  - file yang disimpan lalu dibuka lagi: baris gagal merah dengan Keterangan Error, sedangkan baris benar tidak ikut merah;
  - upload ulang file error memberi hasil yang sama;
  - setelah satu baris diperbaiki, tanda merah dan keterangannya hilang di file error berikutnya, dan kolomnya dipakai ulang.
- **Jebakan ExcelJS:** sel hasil load memakai objek style bersama untuk format yang sama. Karena itu tiap sel diberi objek style baru. Kalau kode memakai `cell.fill = …` langsung, tes gagal karena sel baris yang benar ikut merah.
- **Uji di localhost** (dev server port 3004, user Admin LCH) dengan file dari Template Excel berisi 1 polis benar dan 3 baris gagal:
  - dialog: Dibaca 4, Baris siap 1, Gagal 3, dan tombol tampil di blok error;
  - file unduhan: baris 3–5 merah dengan Keterangan Error di kolom 50, baris 2 tidak diwarnai, dan sheet Petunjuk tetap ada;
  - file error diupload ulang: hasil sama, tanpa error file;
  - tidak ada polis yang disimpan, dan sesi uji sudah dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- Upload lain (deklarasi MOP, lokasi, kendaraan, objek, peserta) masih hanya menampilkan daftar error. Kalau perlu file error yang sama, mereka cukup mengisi `rowErrors` dan memakai pola `markPolicyImportErrors`, dengan judul kolom masing-masing.
- Catatan terkait: `upload-polis-nilai-wajib-2026-12-04.md` (PR #352, pesan error digabung per rentang baris).
