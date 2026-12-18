# Deploy VPS jalan lagi setelah nama akun fork berganti

- **Tanggal:** 2026-12-18
- **Branch:** `fix/deploy-vps-nama-fork`
- **PR:** (isi setelah PR dibuka)
- **Dikerjakan oleh:** Agus Susanto dengan Claude Code

## Latar belakang

Setelah PR #368 di-merge dan fork disinkronkan, workflow "Deploy to Production VPS" berstatus skipped. Run untuk #367 pagi harinya juga skipped. Deploy VPS terakhir yang sukses adalah #366, 7 Desember 2026.

Job deploy hanya jalan bila `github.repository == 'vourdev/lch-ins'`. Akun GitHub pemilik fork sudah berganti nama dari `vourdev` menjadi `muhammad-adhinugroho`, jadi syarat itu tidak pernah terpenuhi lagi. Perintah `gh repo sync vourdev/lch-ins` tetap berhasil karena GitHub mengalihkan nama lama, sehingga masalahnya tidak terlihat. Vercel tidak terdampak.

## Yang berubah

- Workflow deploy mengenali fork lewat ID repo, bukan nama. ID tidak berubah kalau nama akun berganti lagi.
- Repo `agussusanto17/lch-ins` tetap tidak men-deploy ke VPS, seperti sebelumnya.
- Perintah sync fork di `AGENTS.md` memakai nama baru.

## File utama

- `.github/workflows/deploy.yml`: syarat `if` di job deploy.
- `AGENTS.md`: catatan deploy.

## Dampak

- **Database:** tidak ada. Sejak #366 juga tidak ada migrasi baru.
- **Env:** tidak ada.
- **Deploy:** sync fork setelah merge (`gh repo sync muhammad-adhinugroho/lch-ins -b main`). Push itu sekaligus membawa #367 dan #368 ke VPS.

## Verifikasi

- `npx tsc --noEmit` dan `npm run build` lolos.
- ID dicek lewat `gh api repos/muhammad-adhinugroho/lch-ins`: 1425703254. ID repo utama berbeda: 1338290243.
- Workflow dibaca ulang dengan parser YAML. Syarat `if` sendiri baru teruji saat fork disinkronkan, karena hanya fork yang men-deploy.

## Catatan untuk yang melanjutkan

- **Remote git di VPS belum dicek.** Kalau `deploy.sh` masih pull dari `vourdev/lch-ins`, itu jalan karena pengalihan GitHub. Nama `vourdev` sekarang bebas dipakai orang lain, dan pengalihan berhenti kalau pemilik barunya membuat repo `lch-ins`. Sebaiknya remote diganti ke nama baru.
- Catatan lama di `docs/changes/` masih menulis `vourdev/lch-ins` dan sengaja tidak diubah.
- Run berstatus skipped tidak dihitung gagal oleh GitHub, jadi tidak ada notifikasi. Setelah sync, pastikan run di fork berstatus success.
- graphify belum terpasang di mesin ini, jadi graph tidak diperbarui.
