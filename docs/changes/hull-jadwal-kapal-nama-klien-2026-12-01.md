# Marine Hull: judul Jadwal Kapal memakai nama klien

- **Tanggal:** 2026-12-01
- **Branch:** `fix/hull-mhl-jadwal-nama-klien`
- **PR:** (diisi setelah PR dibuat)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Harry, 1 Desember 2026, dengan cetakan Jadwal Kapal format MHL dan lampiran contoh "PT SALAM PACIFIC INDONESIA LINES VESSEL SCHEDULE 2022": "nama disini ambil dari kolom klien bro, seperti ini contohnya".

Judul Jadwal Kapal memakai nama tertanggung slip. Di slip MHL, nama tertanggung berisi teks ASSURED panjang ("RESPECTIVE OWNERS AND/OR MANAGERS AS PER SCHEDULE ATTACHED …"), jadi judulnya ikut panjang. Lampiran contoh memakai nama klien:

- MHL: "PT SALAM PACIFIC INDONESIA LINES VESSEL SCHEDULE 2022", tengah, bergaris bawah;
- Patria: "PT PATRIA MARITIME";
- Fleet Schedule: "PT TRIJAYA GLOBAL MARINDO".

## Yang berubah

- **Judul Jadwal Kapal semua format memakai nama klien slip** (kolom Klien). Slip tanpa klien tetap memakai nama tertanggung.
- **Format MHL:**
  - judul "{KLIEN} VESSEL SCHEDULE {tahun}" di tengah, tebal, bergaris bawah, seperti lampiran contoh;
  - baris nomor slip dan periode tetap di bawahnya.
- **Format Patria dan Fleet Schedule:** tata letak judul tidak berubah, hanya namanya.

## File utama

- `components/documents/hull-documents.tsx`: `VesselScheduleDocument` menerima `clientName`.
- `app/(print)/placement/vessel-schedule/[id]/page.tsx`: meneruskan nama klien slip.

## Dampak

- **Database, env, deploy:** tidak ada. Setelah merge, sinkronkan fork.
- **Dokumen slip lain tidak berubah.** ASSURED tetap nama tertanggung.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- **Lokal,** slip Marine Hull 4 kapal dengan klien "PT SIT Korporasi Uji" dan tertanggung teks ASSURED panjang. Cetak Jadwal Kapal:
  - **MHL:** "PT SIT KORPORASI UJI VESSEL SCHEDULE 2026" di tengah, bergaris bawah.
  - **Patria:** "PT SIT KORPORASI UJI".
  - **Fleet Schedule:** "PT SIT KORPORASI UJI / PERIOD - 15/06/2026 TO 14/06/2027 / FLEET SCHEDULE".
  - Slip uji dan sesi uji dihapus.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
