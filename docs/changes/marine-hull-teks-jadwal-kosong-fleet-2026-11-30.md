# Marine Hull: teks jadwal kapal kosong menyebut Fleet Schedule

- **Tanggal:** 2026-11-30
- **Branch:** `fix/marine-hull-teks-fleet`
- **PR:** (diisi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Format Fleet Schedule masuk di #329. Saat membuat panduan input Fleet Schedule untuk Harry, ternyata teks tabel jadwal kapal yang masih kosong hanya menyebut template Patria/MHL dan file jadwal dari LCH Singapore.

## Yang berubah

Teks jadwal kapal kosong di Interest Insured menjadi: "Belum ada kapal. Isi kapal satu per satu, atau upload jadwal dari Excel: template sistem, atau file jadwal format Patria, Fleet Schedule, maupun MHL."

## File utama

- `components/underwriting/slip-hull-schedule.tsx`

## Dampak

- **Database:** tidak ada.
- **Env:** tidak ada.
- **Deploy:** tidak ada langkah tambahan.

## Verifikasi

- `npx tsc --noEmit`, eslint file yang berubah, dan `npm run build`: lolos.
- Lokal: slip Marine Hull baru dengan format Fleet Schedule menampilkan teks baru. Screenshot yang sama dipakai di panduan Fleet Schedule.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
