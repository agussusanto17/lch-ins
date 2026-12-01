-- Daftar peserta slip Health (1 Desember 2026): nama peserta dan plannya dicetak sebagai lampiran.
-- Hubungan peserta dengan karyawan (Karyawan, Istri, Suami, Anak) disimpan per peserta; plan memakai
-- kolom level yang sudah ada.
ALTER TABLE "slip_participants" ADD COLUMN "relationship" TEXT;
