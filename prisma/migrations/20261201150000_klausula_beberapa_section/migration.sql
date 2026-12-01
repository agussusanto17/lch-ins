-- Klausula master yang sama boleh dipasang di beberapa section slip Marine Hull jadwal kapal,
-- misalnya VIOLENT THEFT, PIRACY AND BARRATRY EXCLUSION CLAUSE di Section (A) Hull & Machinery dan
-- Section (B) Increased Value (Harry, 1 Desember 2026). Section Marine Hull disimpan di group_title,
-- jadi keunikan baris klausula slip kini per kelompok juga. Data lama tetap memenuhi index baru.
DROP INDEX "slip_clauses_slip_id_section_clause_id_key";

CREATE UNIQUE INDEX "slip_clauses_slip_id_section_clause_id_group_title_key" ON "slip_clauses"("slip_id", "section", "clause_id", "group_title");
