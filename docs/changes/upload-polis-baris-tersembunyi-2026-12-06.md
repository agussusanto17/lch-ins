# Baris tersembunyi di upload polis

- **Tanggal:** 2026-12-06
- **Branch:** `fix/upload-polis-baris-tersembunyi`
- **PR:** belum ada
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Laporan Agus, 6 Desember 2026, dengan screenshot dialog Upload Polis dari Excel dan file Excel baris gagal: "eror segini tapi notif di webnya banyak, di excel dan notif harusnya sm bukannya bro error jumlahnya".

Dialog menulis Dibaca 279, Baris siap 74, Gagal 205, sedangkan file error hanya memperlihatkan sekitar 6 baris merah.

Penyebabnya: 273 dari 279 baris data di file yang diupload tersembunyi di Excel, karena di-hidden atau tersaring filter. Yang terlihat hanya baris 157, 165, 166, 167, 267, dan 276.

- Upload membaca semua baris, termasuk yang tersembunyi. Jadi angka dialog benar.
- File error menyimpan ulang workbook user apa adanya, termasuk status hidden-nya. Isinya tetap 205 baris merah, tapi 199 di antaranya tersembunyi.
- 74 baris siap juga semuanya tersembunyi. Kalau disimpan, polisnya masuk tanpa terlihat di Excel.

## Yang berubah

- **File Excel baris gagal menampilkan lagi baris gagal yang tersembunyi.**
  - Baris merah yang terlihat sekarang sama dengan angka Gagal di dialog.
  - Baris yang tidak gagal tetap tersembunyi seperti di file user.
  - Diuji ulang dengan file Agus memakai alasan gagal dari file error produksi: 205 baris merah terlihat semua, dan 74 baris lain tetap tersembunyi.
- **Peringatan di dialog upload** bila ada baris berisi yang tersembunyi, misalnya "273 dari 279 baris tersembunyi di Excel".
  - Isinya: baris tersembunyi tetap dibaca, dan yang siap ikut disimpan. Hapus barisnya dari file bila tidak ikut diupload. Excel baris gagal menampilkan semua baris gagal.
  - Muncul setelah file dibaca, tidak di hasil upload.
- **`policiesFromRows`** menerima daftar baris tersembunyi (opsional) dan mengembalikan `hidden`, yaitu jumlah baris berisi yang tersembunyi. Pemanggil tanpa daftar itu mendapat 0.
- **`hiddenSheetRows`** membaca nomor baris yang tersembunyi dari sheet. ExcelJS menyimpan baris yang tersaring filter sebagai baris hidden, jadi keduanya terbaca sama.

## Asumsi

- **Baris tersembunyi tetap dibaca, tidak dilewati.** Melewati baris tersembunyi bisa membuang data tanpa disadari, misalnya bila Rekap Produksi dibuka dengan filter yang lupa dimatikan. Membaca semuanya lalu memberi tahu jumlahnya lebih aman. Kalau Team LCH justru memakai filter untuk memilih baris yang diupload, ganti perilakunya dengan melewati baris tersembunyi.

## File utama

- `lib/policy-import.ts`: `hiddenSheetRows`, field `hidden` di `PolicyImportResult`, parameter baru `policiesFromRows`, dan `markPolicyImportErrors` yang menampilkan lagi baris gagal.
- `components/policies/policy-upload.tsx`: `readSheetRows` mengembalikan baris tersembunyi, plus peringatan di dialog.
- Tes: `tests/policy-import.test.ts`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** merge lalu sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint untuk file yang diubah, dan `npm run build` lolos.
- `node --import tsx --test tests/*.test.ts`: 555 lolos. Tes baru: file 4 baris dengan baris 3 (benar) dan 4 (gagal) di-hidden.
  - Keempat baris dibaca, `hidden` = 2, dua polis siap, dan dua baris gagal.
  - Di file error, baris 4 tampil lagi, baris 3 tetap tersembunyi, dan baris merah yang terlihat sama dengan angka Gagal.
- **Uji di localhost** (build branch ini, port 3004) sebagai Admin dengan file uji yang sama:
  - dialog menulis Dibaca 4, Baris siap 2, Gagal 2, Dilewati 0;
  - peringatannya "2 dari 4 baris tersembunyi di Excel".
  - Tidak ada polis yang disimpan. Sesi uji sudah dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

Dari 205 baris gagal di file Agus, dua penyebab bukan salah isi file dan perlu perbaikan terpisah:

- **72 baris ENDORSE dengan CERTIFICATENO "0"** dari banyak polis dikelompokkan jadi satu endorsement "0", lalu gagal karena periodenya berbeda. Dua baris lain gagal karena no. endorsement 000001 dipakai dua polis berbeda. Endorsement dikelompokkan per no. endorsement saja, belum per no. polis induk.
- **Tanggal berisi 0** dibaca sebagai tanggal, jadi pesannya berupa konflik periode, bukan "bukan tanggal".

Penyebab lain sesuai isi file:

- COB "0", "Standard Indonesian Earthquake", "PROTECTION & INDEMNITY", dan "PERSONAL ACCIDENT" tidak ada di Master Data;
- edate sebelum sdate;
- EF dobel;
- komisi tanpa premi;
- baris lain satu polis yang ikut gagal.

Catatan terkait: `upload-polis-error-excel-2026-12-04.md` (PR #362, file Excel baris gagal).
