# Upload polis: sertifikat berbeda dijumlah, bukan dobel

- **Tanggal:** 2026-12-04
- **Branch:** `fix/upload-polis-sertifikat`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry mencoba upload polis Per Polis (#348, #349) dengan file `template-upload-polis-per-polis-double.xlsx`: "bro ini baris 2,3,4,5 kan premi sama tapi no sertifikat berbeda kok dibilang dobel ya".

Isi filenya 244 baris untuk satu polis Marine Hull, 45040125014529 (MAG, USD, mulai 31 Juli 2025):

- **Baris 2–123:** 122 sertifikat, satu per kapal (000001–000122). Sebanyak 102 bertipe RENEWAL dan 20 bertipe NEW.
- **Baris 124–245:** salinan baris 2–123. Nilai OC-nya sama, nilai Rupiahnya beda karena kursnya lain. Ini dobel yang sengaja dibuat untuk menguji pengecekan dobel.

**Hasil di versi #349:** 0 polis tersimpan, 223 baris dilaporkan, 196 di antaranya sebagai dobel. Ada tiga penyebab:

1. **`CERTIFICATENO` diabaikan untuk NEW dan RENEWAL.** Baris kedua untuk polis dan asuransi yang sama dianggap dobel bila nilainya sama, atau ditahan bila nilainya beda. Baris 3 (kapal 000002) jadi "sama persis dengan baris 2" (kapal 000001), karena preminya kebetulan sama.
2. **NEW dengan `CERTIFICATENO` selalu dibaca sebagai deklarasi MOP.** Padahal di polis hull, sertifikat adalah kapal, bagian dari polis itu sendiri.
3. **Baris NEW dan RENEWAL dengan no. polis yang sama dipisah jadi dua polis.** Hasilnya dua polis bernomor sama, padahal no. polis unik di database.

Selain itu, brokerage terbaca **4,874998%**, bukan 4,875%. Komisi tiap baris di file punya 7 desimal, dan totalnya dibulatkan ke sen sebelum dibagi premi.

## Yang berubah

- **Sertifikat ikut menentukan baris kembar.** Identitas baris adalah `CERTIFICATENO` + `Instl`:
  - **Sertifikat atau cicilan berbeda:** dijumlah jadi satu polis, walau nilainya sama.
  - **Sertifikat dan cicilan yang sama, nilai sama persis:** baris kedua dobel. Barisnya **tidak dihitung** dan ditandai, dan polisnya **tetap disimpan** dari baris pertama.
  - **Sertifikat dan cicilan yang sama, nilai beda:** polisnya ditahan.
  - **Tanpa sertifikat dan cicilan:** sama seperti #349. Baris kembar menahan polisnya, karena tidak bisa dibedakan dari cicilan yang lupa diberi nomor.
  - **Sebagian baris bersertifikat atau bercicilan dan sebagian kosong:** ditahan, karena kemungkinan baris totalnya ikut tertulis.
- **NEW bersertifikat jadi deklarasi hanya bila** no. polisnya polis MOP di sistem (open cover), atau COB-nya Marine Cargo. Selain itu, sertifikat dibaca sebagai bagian polis Baru. Deklarasi juga wajib menunjuk polis MOP, bukan sembarang polis.
- **NEW dan RENEWAL dengan no. polis yang sama digabung jadi satu polis Renewal.** Dialog menyebutnya, misalnya "102 sertifikat RENEWAL dan 20 sertifikat NEW digabung jadi satu polis Renewal".
- **Persen dibaca sependek mungkin bila nilainya sama sampai sen.** Berlaku untuk brokerage, EF per asuransi, dan additional discount, sampai 4 desimal. Contohnya komisi 8.276,04 dari premi 169.765 terbaca 4,875%. Bila tidak ada persen pendek yang pas, dipakai hasil baginya (6 desimal) seperti sebelumnya.
- **Dialog upload:**
  - dua peringatan terpisah: "N baris dobel tidak dihitung" (polisnya tetap disimpan) dan "N baris kembar tanpa sertifikat atau cicilan" (polisnya ditahan);
  - angka Dilewati ikut menghitung baris dobel yang tidak dihitung;
  - nomor baris polis ditulis sebagai rentang, misalnya "baris 2–123";
  - teks petunjuk menyebut `CERTIFICATENO`.
- **Sheet Petunjuk template:** keterangan `CERTIFICATENO`, `tipe`, dan Baris kedua diperbarui.

## File utama

- `lib/policy-import.ts`: identitas baris, `isDeclaration`, penggabungan NEW dan RENEWAL, `pctOf`, `rowRanges`.
- `components/policies/policy-upload.tsx`: peringatan dobel dan catatan penggabungan.
- `components/policies/policy-database.tsx`: daftar polis MOP untuk konteks upload.
- `tests/policy-import.test.ts`.

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tanpa migrasi. Setelah merge, sinkronkan fork.

## Verifikasi

- `npx tsc --noEmit`, eslint, dan `npm run build`: lolos.
- `node --import tsx --test tests/*.test.ts`: 523 lolos. Dua tes baru:
  - sertifikat berbeda dengan premi sama dijumlah, sertifikat sama dua kali tidak dihitung, dan NEW serta RENEWAL digabung;
  - aturan deklarasi MOP dan Marine Cargo.

  Dua tes lama disesuaikan.
- **File Harry diputar ulang:**
  - `template-upload-polis-per-polis-double.xlsx`: 1 polis Renewal 45040125014529, premi USD 169.765,00, brokerage 4,875%, dari baris 2–123. Baris 124–245 (122 baris) dilewati sebagai dobel, dan catatan penggabungan NEW dan RENEWAL muncul.
  - `template-upload-polis-per-polis-test.xlsx` (file #349): tetap ditahan, dengan pesan dobel yang sama ditambah saran `CERTIFICATENO`.
- **Dialog upload dicek di browser lokal dengan file double:** Dibaca 244, Baris siap 122, Gagal 0, Dilewati 122. Tidak disimpan, dan sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.

## Catatan untuk yang melanjutkan

- **Polis yang sudah diupload tidak berubah.** File yang dulu ditolak karena sertifikat bisa diupload ulang.
- **ENDORSE dan CANCEL memakai `CERTIFICATENO` sebagai nomornya sendiri.** Bila rekap asuransi mengisi kolom itu dengan nomor sertifikat seperti "000001", nomornya bisa sama di polis yang berbeda, sedangkan no. polis di sistem unik:
  - dalam satu file, dua endorsement bernomor sama dengan polis induk berbeda ditolak;
  - di upload berikutnya, nomor itu dilewati karena sudah ada.

  Belum diubah di sini.
- **Sertifikat tidak disimpan per kapal.** Polis hasil upload hanya menyimpan total premi dan komisi. Jadwal kapal tetap diisi di form polis Marine Hull bila diperlukan.
