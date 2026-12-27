import { BPJS_RULES_DB } from './rules.js';

// 57 Kasus Uji Rawan Pending (S01–S57):
// - S01–S52 dipetakan 1-ke-1 secara akurat ke Aturan BAK R01–R52 (setiap kasus benar-benar menguji aturannya!).
// - S53–S57 adalah kasus bundling multi-halaman kompleks yang memicu beberapa aturan lintas-halaman sekaligus.

const SPECIFIC_RULE_SAMPLES = {
  R01: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'A15.0', diagSekunder: 'J18.9', prosedur: '', readmission: false,
    body: 'Pasien batuk berdahak 1 bulan, BTA positif (+2), foto thorax infiltrat apeks paru.\nDiagnosa Utama: TB Paru BTA+ (A15.0) | Sekunder: Pneumonia (J18.9).\nTidak ditemukan bukti kultur sputum bakteri sekunder tersendiri.\nGrand Total: Rp 5.200.000'
  },
  R02: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'A09.9', diagSekunder: 'E45', prosedur: '', readmission: false,
    body: 'Diagnosa Utama: Gastroenteritis Akut (A09.9) | Sekunder: Stunting (E45).\nRiwayat nutrisi singkat, namun tidak ada kurva Z-score WHO maupun catatan intervensi ahli gizi.\nGrand Total: Rp 3.150.000'
  },
  R03: {
    service: 'IGD', kelas: 'Kelas 3', diagUtama: 'Z09.8', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Poli Tujuan: IGD | Diagnosa Utama: Follow-up examination (Z09.8).\nPasien datang ke IGD hanya untuk kontrol rutin pasca perawatan tanpa keluhan gawat darurat.\nGrand Total: Rp 310.000'
  },
  R04: {
    service: 'IGD', kelas: 'Kelas 3', diagUtama: 'R00.0', diagSekunder: 'K30', prosedur: '89.52', readmission: false,
    body: 'TTV IGD: TD 130/80 mmHg, Nadi 86 x/menit, RR 18 x/m, SpO2 99%.\nHasil EKG: Sinus Rhythm, HR 80 bpm, tidak ada iskemia.\nDiagnosa Utama: Tachycardia Unspecified (R00.0) | Sekunder: Dyspepsia (K30).\nGrand Total: Rp 420.000'
  },
  R05: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'I10', diagSekunder: 'I50.0, N18.4', prosedur: '', readmission: false,
    body: 'Pasien sesak napas dan edema tungkai, riwayat hipertensi 10 tahun.\nDiagnosa Utama: Hipertensi Esensial (I10) | Sekunder: Gagal Jantung (I50.0), CKD Stage 4 (N18.4).\nFoto thorax kardiomegali, terapi furosemide IV.\nGrand Total: Rp 6.100.000'
  },
  R06: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'E11.9', diagSekunder: 'L97', prosedur: '86.28', readmission: false,
    body: 'Pasien DM tipe 2 dirawat karena ulkus kaki diabetik pedis dekstra dengan jaringan nekrotik.\nDiagnosa Utama: DM Tipe 2 tanpa komplikasi (E11.9) | Sekunder: Ulkus tungkai bawah (L97).\nGrand Total: Rp 6.300.000'
  },
  R07: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'D64.9', diagSekunder: 'N18.5', prosedur: '', readmission: false,
    body: 'Pasien CKD Stage 5 (N18.5) dengan anemia kronis, dikoding D64.9 sebagai diagnosis utama tanpa kode dagger-asterisk D63.8 dan tanpa lampiran hasil Hb pre-post.\nGrand Total: Rp 4.400.000'
  },
  R08: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'A41.9', diagSekunder: 'N39.0', prosedur: '', readmission: false,
    body: 'Diagnosa Utama: Sepsis Unspecified (A41.9) | Sekunder: ISK (N39.0).\nTTV stabil TD 120/80 mmHg, terapi ceftriaxone IV, tidak tercantum perhitungan skor SOFA, kadar laktat, maupun kultur darah.\nGrand Total: Rp 11.800.000'
  },
  R09: {
    service: 'Rawat Inap', kelas: 'Kelas 1', diagUtama: 'J96.0', diagSekunder: 'J18.9', prosedur: '', readmission: false,
    body: 'Diagnosa Utama: Acute Respiratory Failure (J96.0) | Sekunder: Pneumonia (J18.9).\nFoto thorax infiltrat bilateral, terapi nasal kanul 3 lpm, tidak terdapat hasil AGD maupun catatan SpO2 < 90%.\nGrand Total: Rp 12.400.000'
  },
  R10: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'I63.9', diagSekunder: 'I10', prosedur: '', readmission: false,
    body: 'Pasien hemiparesis kanan mendadak, TD 170/100 mmHg.\nDiagnosa Utama: Cerebral Infarction / Stroke Iskemik (I63.9) | Sekunder: Hipertensi (I10).\nBelum dilakukan pencitraan kepala pada episode perawatan ini.\nGrand Total: Rp 7.800.000'
  },
  R11: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'J18.9', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Pasien batuk 4 hari, suhu 37.8 C, terapi antibiotik oral dan infus RL.\nDiagnosa Utama: Pneumonia Unspecified (J18.9).\nTidak dilampirkan hasil pemeriksaan radiologi paru.\nGrand Total: Rp 4.150.000'
  },
  R12: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'N39.0', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Pasien nyeri pinggang dan anyang-anyangan 2 hari.\nDiagnosa Utama: Infeksi Saluran Kemih (N39.0).\nHanya terdapat hasil darah rutin, belum ada pemeriksaan laboratorium urin.\nGrand Total: Rp 3.250.000'
  },
  R13: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'A01.0', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Pasien demam naik turun 5 hari, mual, lidah kotor.\nDiagnosa Utama: Demam Tifoid (A01.0).\nPemeriksaan hanya darah rutin Hb 12.4, leukosit 6.800, tanpa pemeriksaan serologi tifoid atau kultur.\nGrand Total: Rp 3.450.000'
  },
  R14: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'A91', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Pasien demam 3 hari, nyeri kepala, mual.\nHasil Lab: Trombosit 135.000/uL, Hematokrit 40% (stabil), Hb 13.5 g/dL.\nDiagnosa Utama: Dengue Haemorrhagic Fever / DBD (A91).\nGrand Total: Rp 3.400.000'
  },
  R15: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'A09.9', diagSekunder: 'E87.6', prosedur: '', readmission: false,
    body: 'Pasien diare akut 6x/hari, terapi infus RL dan zinc.\nDiagnosa Utama: GEA (A09.9) | Sekunder: Hipokalemia (E87.6).\nTidak ada hasil pemeriksaan elektrolit serum maupun pemberian koreksi kalium di tagihan obat.\nGrand Total: Rp 3.850.000'
  },
  R16: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'P59.9', diagSekunder: '', prosedur: '99.83', readmission: false,
    body: 'Bayi usia 3 hari tampak kuning Kramer III, dilakukan tindakan sinar fototerapi (99.83) selama 24 jam.\nDiagnosa Utama: Ikterus Neonatorum (P59.9).\nTidak dilampirkan hasil laboratorium serum bayi.\nGrand Total: Rp 4.100.000'
  },
  R17: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'O82.9', diagSekunder: '', prosedur: '74.1', readmission: false,
    body: 'Ibu G1P0A0 hamil 39 minggu datang inpartu, dilakukan operasi Sectio Caesarea Transperitonealis Profunda (74.1).\nDiagnosa Utama: Delivery by Caesarean Section (O82.9).\nLaporan operasi singkat hanya menuliskan operasi berjalan lancar, bayi lahir sehat BB 3100 gr.\nGrand Total: Rp 8.750.000'
  },
  R18: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'O14.1', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Ibu hamil 35 minggu keluhan pusing ringan. TTV: TD 140/90 mmHg, nadi 84 x/m.\nDiagnosa Utama: Preeklampsia Berat (O14.1).\nTerapi nifedipine oral, tidak ada hasil urinalisis protein maupun protokol MgSO4.\nGrand Total: Rp 5.900.000'
  },
  R19: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'O06.4', diagSekunder: '', prosedur: '69.02', readmission: false,
    body: 'Pasien perdarahan pervaginam usia kehamilan 10 minggu, dilakukan tindakan kuretase (69.02).\nDiagnosa Utama: Abortus Inkomplit (O06.4).\nHanya ada catatan klinis di IGD tanpa hasil pencitraan konfirmasi sisa jaringan.\nGrand Total: Rp 4.300.000'
  },
  R20: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'P21.0', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Bayi lahir spontan cukup bulan menangis kuat, tonus otot baik, APGAR 8/9.\nDiagnosa Utama: Asfiksia Neonatorum Berat (P21.0).\nGrand Total: Rp 4.950.000'
  },
  R21: {
    service: 'Rawat Jalan', kelas: 'Kelas 2', diagUtama: 'H25.1', diagSekunder: 'H27.0', prosedur: '13.41, 13.71', readmission: false,
    body: 'Rincian Tagihan: Phacoemulsification Rp 4.850.000 + Aspheric Foldable IOL Lens Rp 736.069.\nLaporan Operasi: Diagnosa Paska Bedah OS AFAKIA. No. Seri Implant: -\nGrand Total: Rp 5.950.000'
  },
  R22: {
    service: 'Rawat Jalan', kelas: 'Kelas 3', diagUtama: 'H25.9', diagSekunder: '', prosedur: '13.41, 13.71', readmission: false,
    body: 'Riwayat klaim: Pasien sebelumnya sudah pernah operasi katarak mata kanan (2024) dan mata kiri (2025), kini diajukan operasi katarak ke-3 (OTOVER) pada kartu yang sama.\nGrand Total: Rp 5.600.000'
  },
  R23: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'K35.8', diagSekunder: '', prosedur: '47.09, 86.59', readmission: false,
    body: 'Dilakukan operasi Apendektomi (47.09) pada apendisitis akut, sekaligus dikoding terpisah penjahitan kulit luka operasi (86.59).\nGrand Total: Rp 7.200.000'
  },
  R24: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'K80.2', diagSekunder: '', prosedur: '88.76', readmission: false,
    body: 'Rincian Tagihan: Pemeriksaan USG Abdomen (88.76) Rp 350.000.\nPada seluruh berkas resume dan lampiran hanya tertulis permintaan pemeriksaan, tidak ditemukan lembar uraian hasil bacaan organ abdomen.\nGrand Total: Rp 4.750.000'
  },
  R25: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'D64.9', diagSekunder: '', prosedur: '99.04', readmission: false,
    body: 'Pasien tampak pucat, dilakukan transfusi darah PRC 2 kolf (99.04).\nDiagnosa Utama: Anemia (D64.9).\nTidak terlampir nilai Hb pre-transfusi maupun nomor kantong darah PMI.\nGrand Total: Rp 4.600.000'
  },
  R26: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'L97', diagSekunder: 'E11.5', prosedur: '86.22', readmission: false,
    body: 'Perawatan luka kaki diabetik di bangsal oleh perawat: dilakukan pencucian luka dengan NaCl 0.9%, pengolesan salep, dan ganti perban steril biasa.\nProsedur dikoding: Excisional Debridement (86.22).\nGrand Total: Rp 6.800.000'
  },
  R27: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'K29.7', diagSekunder: '', prosedur: '45.13', readmission: false,
    body: 'Pasien melena dilakukan tindakan Endoskopi saluran cerna atas (45.13) di ruang tindakan.\nBerkas hanya berisi tagihan tindakan tanpa laporan temuan mukosa maupun foto dokumentasi.\nGrand Total: Rp 6.400.000'
  },
  R28: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'K30', diagSekunder: '', prosedur: '57.94', readmission: false,
    body: 'Pasien dispepsia sadar penuh, dapat mobilisasi dan BAK spontan ke kamar mandi.\nPada rincian tagihan & prosedur dikoding pemasangan kateter urin menetap (57.94) tanpa catatan indikasi retensi urin atau monitoring ketat di CPPT.\nGrand Total: Rp 2.950.000'
  },
  R29: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'J18.9', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP ===\nNo. SEP: 1801R0010626V002901 | Kls. Hak: 2\n=== HALAMAN 2: RESUME MEDIS ===\nNo. SEP: 1801R0010626V002999 | Foto thorax infiltrat paru kanan, leukosit 15.200.\nDPJP: dr. Andi Wijaya, Sp.P (TTE terverifikasi)\nGrand Total: Rp 5.300.000'
  },
  R30: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'A09.9', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP ===\nNo. SEP: 1801R0010626V003001 | Tgl. Lahir: 12/05/1970\n=== HALAMAN 2: RINCIAN TAGIHAN ===\nTgl. Lahir: 12/05/1972 | GEA dehidrasi sedang.\nDPJP: dr. Rina Sari, Sp.PD (TTD)\nGrand Total: Rp 2.800.000'
  },
  R31: {
    service: 'Rawat Inap', kelas: 'Kelas 1', diagUtama: 'J18.9', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP ===\nNo. SEP: 1801R0010626V003101 | Kls. Hak: 1 | Peserta: Pensiun PNS\n=== HALAMAN 2: TAGIHAN ===\nCara Bayar: BPJS PBI | Kelas Rawat: KELAS III\nFoto thorax infiltrat lobus bawah kanan, terapi ceftriaxone IV.\nDPJP: dr. Hendro, Sp.P (TTD)\nGrand Total: Rp 5.400.000'
  },
  R32: {
    service: 'Rawat Jalan', kelas: 'Kelas 3', diagUtama: 'M54.5', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP ===\nNo. SEP: 1801R0010626V003201 | Poli Tujuan: PENYAKIT DALAM\n=== HALAMAN 2: RESUME POLI ===\nUnit Pelayanan: SARAF | DPJP: dr. Bima, Sp.N (TTD)\nKeluhan: Low Back Pain.\nGrand Total: Rp 315.000'
  },
  R33: {
    service: 'Rawat Jalan', kelas: 'Kelas 3', diagUtama: 'I10', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP ===\nNo. SEP: 1801R0010626V003301 | Tgl. SEP: 15/06/2026 | Poli Tujuan: JANTUNG\n=== HALAMAN 2: SURAT KONTROL ===\nTgl. Rencana Kontrol: 15/06/2026 | DPJP: dr. Laila, Sp.JP (TTD)\nGrand Total: Rp 290.000'
  },
  R34: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'J18.9', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP ===\nNo. SEP: 1801R0010626V003401 | Kls. Hak: 2\n=== HALAMAN 2: RESUME MEDIS ===\nHasil Radiologi Thorax: \nHasil Laboratorium: (belum dilampirkan)\nDPJP: dr. Agung, Sp.P (TTD)\nGrand Total: Rp 4.900.000'
  },
  R35: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'A09.9', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP ===\nNo. SEP: 1801R0010626V003501 | Kls. Hak: 3\n=== HALAMAN 2: RESUME MEDIS PULANG ===\nDiagnosa Utama: Gastroenteritis Akut dengan dehidrasi sedang (A09.9).\nTerapi: Infus RL 20 tpm, Ondansetron IV, Oralit.\nKeadaan pulang: Membaik.\nGrand Total: Rp 2.650.000'
  },
  R36: {
    service: 'Rawat Jalan', kelas: 'Kelas 3', diagUtama: 'H25.1', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP ===\nNo. SEP: 1801R0010626V003601 | Poli Tujuan: MATA | Kls. Hak: 3\nStatus Validasi Biometrik / FRISTA: Belum divalidasi.\nDPJP: dr. Citra, Sp.M (TTD)\nGrand Total: Rp 295.000'
  },
  R37: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'J18.9', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP RAWAT INAP ===\nNo. SEP: 1801R0010626V003701 | Tgl. SEP: 18/06/2026 | Jenis Rawat: Rawat Inap\n=== HALAMAN 2: KUNJUNGAN POLI ===\nTercatat kunjungan Rawat Jalan Poli Paru pada tanggal yang sama 18/06/2026 dengan penagihan terpisah.\nFoto thorax infiltrat, DPJP: dr. Agung, Sp.P (TTD)\nGrand Total: Rp 5.100.000'
  },
  R38: {
    service: 'Rawat Jalan', kelas: 'Kelas 3', diagUtama: 'K30', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: SEP ===\nNo. SEP: 1801R0010626V003801 | Catatan: PRB: Prolanis HT | Poli Tujuan: PENYAKIT DALAM\n=== HALAMAN 2: RESEP ===\nDiagnosa Utama: Dispepsia (K30).\nObat Pulang: Omeprazole 20 mg (10 kapsul), Amlodipine 10 mg (7 tablet).\nDPJP: dr. Ratna, Sp.PD (TTD)\nGrand Total: Rp 285.000'
  },
  R39: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'A09.9', diagSekunder: '', prosedur: '', readmission: false,
    body: '=== HALAMAN 1: RESUME MEDIS PULANG ===\nDiagnosa Utama: GEA (A09.9) | DPJP: dr. Budi, Sp.PD (TTD)\nObat Pulang: Paracetamol 500 mg (10 tablet), Domperidone 10 mg (10 tablet).\n=== HALAMAN 2: RINCIAN TAGIHAN ===\n1. Paracetamol 500 mg (20 tablet) : Rp 24.000\n2. Domperidone 10 mg (10 tablet) : Rp 18.000\nGrand Total: Rp 2.450.000'
  },
  R40: {
    service: 'Rawat Jalan', kelas: 'Kelas 2', diagUtama: 'H25.1', diagSekunder: '', prosedur: '13.41, 13.71', readmission: false,
    body: '=== HALAMAN 1: RESUME MEDIS PULANG ===\nDiagnosa Paska Bedah: Pseudofakia | No. Seri Implant: IOL-2026-99812\nObat Pulang: Levofloxacin ED 1 fls, Spuit 3cc 2 pcs, Benang Vicryl 8-0 1 pcs, Kasa Steril OK.\nDPJP: dr. Citra, Sp.M (TTD)\nGrand Total: Rp 5.450.000'
  },
  R41: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'J18.9', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Pasien Pneumonia (J18.9), foto thorax infiltrat paru kanan.\nTerapi obat di tagihan: Meropenem 1 gr injeksi (15 vial) sejak hari pertama perawatan.\nTidak terdapat hasil kultur resistensi bakteri maupun kegagalan antibiotik lini pertama.\nDPJP: dr. Hendra, Sp.P (TTD)\nGrand Total: Rp 8.900.000'
  },
  R42: {
    service: 'Rawat Inap', kelas: 'Kelas 1', diagUtama: 'K74.6', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Pasien Sirosis Hepatis dengan asites ringan.\nRincian Farmasi: Human Albumin 20% 100 mL (2 flabot) Rp 3.200.000.\nHasil Lab: Albumin serum 3.2 g/dL.\nDPJP: dr. Ratna, Sp.PD (TTD)\nGrand Total: Rp 9.100.000'
  },
  R43: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'J06.9', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Keluhan: Batuk pilek ringan 2 hari, nafsu makan baik, intake oral baik.\nTTV: TD 120/80 mmHg, Nadi 80 x/m, RR 18 x/m, Suhu 36.8 C, SpO2 99%.\nTerapi hanya paracetamol tablet dan ambroxol oral selama rawat inap 2 hari.\nDPJP: dr. Santi, Sp.PD (TTD)\nGrand Total: Rp 2.150.000'
  },
  R44: {
    service: 'IGD', kelas: 'Kelas 3', diagUtama: 'L02.9', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Poli Tujuan: IGD | Triase: Hijau (Non-Urgent).\nKeluhan: Pasien datang ke IGD untuk ganti perban rutin dan lepas jahitan luka lama yang sudah kering.\nTTV: TD 120/80, Nadi 78 x/m, Suhu 36.5 C, SpO2 99%.\nDPJP: dr. Eko (TTD)\nGrand Total: Rp 325.000'
  },
  R45: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'N17.9', diagSekunder: 'A09.9', prosedur: '', readmission: false,
    body: 'Diagnosa Utama: Acute Kidney Injury (N17.9) | Sekunder: GEA (A09.9).\nHasil Lab: Kreatinin 0.9 mg/dL, Ureum 28 mg/dL, diuresis normal 1.2 cc/kg/jam.\nDPJP: dr. Ratna, Sp.PD (TTD)\nGrand Total: Rp 5.800.000'
  },
  R46: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'A15.0', diagSekunder: 'E43', prosedur: '', readmission: false,
    body: 'Diagnosa Utama: TB Paru (A15.0) | Sekunder: Malnutrisi Energi Protein Berat (E43).\nTidak tercantum pengukuran berat badan, tinggi badan, IMT, maupun catatan asuhan ahli gizi di berkas.\nDPJP: dr. Agung, Sp.P (TTD)\nGrand Total: Rp 6.200.000'
  },
  R47: {
    service: 'Rawat Inap', kelas: 'Kelas 2', diagUtama: 'I50.0', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Diagnosa Utama: Congestive Heart Failure / Gagal Jantung (I50.0).\nPemeriksaan fisik paru vesikuler tanpa ronki, ekstremitas tidak edema, tidak ada hasil foto thorax maupun ekokardiografi.\nDPJP: dr. Laila, Sp.JP (TTD)\nGrand Total: Rp 5.450.000'
  },
  R48: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'J44.1', diagSekunder: 'J45.9', prosedur: '', readmission: false,
    body: 'Pasien usia 28 tahun tidak merokok, riwayat alergi debu sejak kecil.\nDiagnosa Utama: PPOK Eksaserbasi Akut (J44.1) | Sekunder: Asma Bronkial (J45.9).\nDPJP: dr. Agung, Sp.P (TTD)\nGrand Total: Rp 4.650.000'
  },
  R49: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'J44.1', diagSekunder: '', prosedur: '', readmission: true,
    body: 'Pasien baru pulang rawat inap 10 hari lalu dengan diagnosis PPOK Eksaserbasi Akut yang sama (Readmisi <= 30 hari).\nBelum dilampirkan resume episode sebelumnya maupun penjelasan medis kekambuhan akut baru.\nDPJP: dr. Agung, Sp.P (TTD)\nGrand Total: Rp 6.100.000'
  },
  R50: {
    service: 'Rawat Jalan', kelas: 'Kelas 3', diagUtama: 'M17.9', diagSekunder: '', prosedur: '', readmission: false,
    body: 'Poli Tujuan: ORTOPEDI | Catatan: Kunjungan poli ulangan beruntun (kontrol kembali dalam 3 hari berturut-turut) untuk keluhan osteoartritis kronis stabil tanpa indikasi mendesak.\nDPJP: dr. Farhan, Sp.OT (TTD)\nGrand Total: Rp 310.000'
  },
  R51: {
    service: 'Rawat Inap', kelas: 'Kelas 3', diagUtama: 'S52.5', diagSekunder: 'V29.9', prosedur: '79.32', readmission: false,
    body: 'Pasien korban kecelakaan lalu lintas (KLL) sepeda motor tabrakan di jalan raya, fraktur radius distal dilakukan ORIF (79.32).\nBelum terlampir Laporan Polisi maupun surat penjaminan Jasa Raharja.\nDPJP: dr. Farhan, Sp.OT (TTD)\nGrand Total: Rp 13.500.000'
  },
  R52: {
    service: 'Rawat Jalan', kelas: 'Kelas 2', diagUtama: 'Z51.1', diagSekunder: 'C50.9', prosedur: '99.25', readmission: false,
    body: 'Pasien Ca Mammae menjalani tindakan Kemoterapi (99.25) siklus lanjutan.\nTidak dilampirkan protokol regimen siklus kemoterapi maupun hasil Patologi Anatomi (PA).\nDPJP: dr. Nadia, Sp.B(K)Onk (TTD)\nGrand Total: Rp 4.800.000'
  }
};

// Kasus S53–S57: Kasus Bundling Multi-Halaman Realistis (Multi-Temuan)
const MULTI_FINDING_SAMPLES = [
  {
    id: 's53',
    badge: 'Bedah • KLL & Unbundling',
    category: 'Fragmentasi',
    service: 'Rawat Inap',
    kelas: 'Kelas 2',
    diagUtama: 'S82.2',
    diagSekunder: 'V23.4',
    prosedur: '79.36, 86.59',
    readmission: false,
    title: 'S53 — Fraktur KLL Tanpa Jasa Raharja + Unbundling 86.59 + Tanpa TTD DPJP',
    text:
      '=== HALAMAN 1: SURAT ELIGIBILITAS PESERTA (SEP) ===\n' +
      'No. SEP: 1801R0010626V005301 | Tgl. SEP: 10/06/2026 | Kls. Hak: 2\n' +
      'Nama Pasien: TN. RIZKY DUMMY | No. RM: 00-53-11-02 | Tgl. Lahir: 05/03/1991\n' +
      'Poli Tujuan: IGD | Kasus: Kecelakaan Lalu Lintas (KLL) Sepeda Motor\n\n' +
      '=== HALAMAN 2: RESUME MEDIS RAWAT INAP ===\n' +
      'Diagnosa Utama: Fraktur Tibia (S82.2) akibat KLL | Prosedur: ORIF Tibia (79.36), Jahit Kulit (86.59).\n' +
      'Laporan Polisi dan Surat Jasa Raharja belum ada.\n' +
      'Grand Total: Rp 14.200.000'
  },
  {
    id: 's54',
    badge: 'Admin • Z09.8 di IGD',
    category: 'Administrasi',
    service: 'IGD',
    kelas: 'Kelas 3',
    diagUtama: 'Z09.8',
    diagSekunder: '',
    prosedur: '',
    readmission: false,
    title: 'S54 — Penggunaan Kode Z09.8 di IGD Non-Emergensi (Lepas Jahitan)',
    text:
      '=== HALAMAN 1: SEP & ASESMEN IGD ===\n' +
      'No. SEP: 1801R0010626V005400 | Kls. Hak: 3 | Nama Pasien: TN. DUMMY IGD | No. RM: 00-54-09-00 | Tgl. Lahir: 11/09/1984\n' +
      'Poli Tujuan: IGD | Triase: Hijau (Non-Urgent) | TTV: TD 120/80, Nadi 78 x/m, SpO2 99%.\n' +
      'Diagnosa Utama: Follow-up examination (Z09.8).\n' +
      'Pasien datang ke IGD hanya untuk melepas jahitan rutin tanpa kegawatdaruratan.\n' +
      'DPJP: dr. Budi Santoso (TTD)\n' +
      'Grand Total: Rp 310.000'
  },
  {
    id: 's55',
    badge: 'Katarak • Afakia vs IOL',
    category: 'Operasi',
    service: 'Rawat Jalan',
    kelas: 'Kelas 2',
    diagUtama: 'H25.1',
    diagSekunder: 'H27.0',
    prosedur: '13.41, 13.71',
    readmission: false,
    title: 'S55 — Operasi Katarak: Afakia & Seri IOL Kosong + BMHP di Obat Pulang + Selisih Obat & Tgl Lahir',
    text:
      '=== HALAMAN 1: SURAT ELIGIBILITAS PESERTA (SEP) ===\n' +
      'No. SEP: 1801R0010626V001122 | Tgl. SEP: 08/06/2026 | Kls. Hak: 2 | Peserta: Pensiun PNS\n' +
      'Nama Pasien: TN. AHMAD DUMMY | No. RM: 00-44-10-24 | Tgl. Lahir: 15/04/1952\n' +
      'Poli Tujuan: MATA | DPJP: dr. Citra Pratama, Sp.M\n\n' +
      '=== HALAMAN 3: RESUME MEDIS PULANG ===\n' +
      'Nama Pasien: TN. AHMAD DUMMY | No. RM: 00-44-10-24 | Tgl. Lahir: 15/04/1952\n' +
      'Diagnosa Utama: Senile Nuclear Cataract OS (H25.1) | Prosedur: Phacoemulsification + IOL (13.41, 13.71)\n' +
      'Obat Pulang: Levofloxacin ED (1 fls), Prednisolone ED (1 fls), Spuit 3cc 2 pcs, Vicryl 8-0 1 pcs, Benang Prolene\n' +
      'DPJP: dr. Citra Pratama, Sp.M (TTD)\n\n' +
      '=== HALAMAN 4: RINCIAN TAGIHAN PASIEN ===\n' +
      'Cara Bayar: BPJS PBI | Kelas Rawat: KELAS III | Tgl. Lahir: 15-04-1953\n' +
      '1. Tindakan Phacoemulsification OS : Rp 4.850.000\n' +
      '2. Aspheric Foldable IOL Lens 21.0D : Rp 736.069\n' +
      '3. Levofloxacin ED (2 fls) : Rp 92.000\n' +
      'Grand Total: Rp 6.128.069\n\n' +
      '=== HALAMAN 7: LAPORAN OPERASI ===\n' +
      'Diagnosa Pra Bedah: OS Katarak Senilis Matur\n' +
      'Diagnosa Paska Bedah: OS AFAKIA\n' +
      'No. Seri Implant / Stiker IOL: (kosong / tidak diisi)\n' +
      'Operator: dr. Citra Pratama, Sp.M'
  },
  {
    id: 's56',
    badge: 'IGD • Tachycardia & PRB',
    category: 'Klinis',
    service: 'IGD',
    kelas: 'Kelas 3',
    diagUtama: 'R00.0',
    diagSekunder: 'K30',
    prosedur: '89.52',
    readmission: false,
    title: 'S56 — IGD Tachycardia Kontradiksi EKG Sinus 80 bpm + PRB Obat HT 7 Hari + Selisih Obat',
    text:
      '=== HALAMAN 1: SURAT ELIGIBILITAS PESERTA (SEP) ===\n' +
      'No. SEP: 1801R0010626V008841 | Tgl. SEP: 12/06/2026 | Kls. Hak: 3 | Catatan: PRB: Prolanis HT\n' +
      'Nama Pasien: NY. SITI CONTOH | No. RM: 00-51-22-09 | Tgl. Lahir: 20/08/1964\n' +
      'Poli Tujuan: IGD | DPJP: dr. Budi Santoso\n\n' +
      '=== HALAMAN 2: ASESMEN IGD & RESUME ===\n' +
      'Keluhan: Nyeri ulu hati dan berdebar ringan sejak pagi. TTV: TD 135/85 mmHg, Nadi 93 x/menit, RR 20 x/m, Suhu 36.7 C, SpO2 99%.\n' +
      'Hasil EKG (Hal. 5): Sinus Rhythm, HR 80 bpm, normoaxis, tidak ada iskemia.\n' +
      'Diagnosa Utama: Tachycardia Unspecified (R00.0) | Sekunder: Dyspepsia (K30)\n' +
      'Obat Pulang: Omeprazole 20 mg (10 kapsul), Candesartan 8 mg (7 tablet)\n' +
      'DPJP: dr. Budi Santoso (TTD)\n\n' +
      '=== HALAMAN 4: RINCIAN TAGIHAN ===\n' +
      'Kunjungan IGD + EKG + Obat: Omeprazole 20 mg (14 kapsul), Candesartan 8 mg (7 tablet)\n' +
      'Grand Total: Rp 485.000'
  },
  {
    id: 's57',
    badge: 'Admin • Multi-SEP & Kelas',
    category: 'Administrasi',
    service: 'Rawat Inap',
    kelas: 'Kelas 1',
    diagUtama: 'J18.9',
    diagSekunder: 'I10, N18.5',
    prosedur: '88.76',
    readmission: true,
    title: 'S57 — Multi-SEP Berbeda, Beda Kelas Hak, USG Tanpa Ekspertise, I10+N18 & Readmisi',
    text:
      '=== HALAMAN 1: SURAT ELIGIBILITAS PESERTA (SEP) ===\n' +
      'No. SEP: 1801R0010626V009001 | Tgl. SEP: 14/06/2026 | Kls. Hak: 1 | Peserta: PNS Daerah\n' +
      'Nama Pasien: TN. HENDRA SIMULASI | No. RM: 00-63-77-18 | Tgl. Lahir: 02/11/1958\n' +
      'Poli Tujuan: PENYAKIT DALAM | DPJP: dr. Ratna Wijaya, Sp.PD\n\n' +
      '=== HALAMAN 3: RESUME MEDIS RAWAT INAP ===\n' +
      'No. SEP: 1801R0010626V009099 | Kelas Rawat: KELAS II | Tgl. Lahir: 02/11/1958\n' +
      'Poli/Unit: PARU | DPJP: dr. Agung Pratama, Sp.P (TTD)\n' +
      'Riwayat: Pasien baru pulang rawat inap 11 hari lalu dengan keluhan sesak serupa.\n' +
      'Hasil Radiologi Thorax: (kolom kosong / belum dilampirkan)\n' +
      'Hasil USG Abdomen (88.76): tidak ada lembar bacaan.\n' +
      'Diagnosa Utama: Pneumonia (J18.9) | Sekunder: Hipertensi Esensial (I10), CKD Stage 5 (N18.5)\n\n' +
      '=== HALAMAN 5: RINCIAN TAGIHAN ===\n' +
      'Perawatan Rawat Inap 5 hari + USG Abdomen + Obat\n' +
      'Grand Total: Rp 9.450.000'
  }
];

function build57Samples() {
  const list = BPJS_RULES_DB.map((rule, idx) => {
    const num = idx + 1;
    const id = 's' + String(num).padStart(2, '0');
    const spec = SPECIFIC_RULE_SAMPLES[rule.code];
    const hasCustomHeader = spec.body.includes('=== HALAMAN');
    const header = hasCustomHeader
      ? ''
      : `=== HALAMAN 1: SEP & RESUME DUMMY ===\n` +
        `No. SEP: 1801R0010626V00${String(1000 + num)} | Kls. Hak: ${spec.kelas.replace('Kelas ', '')}\n` +
        `Nama Pasien: PASIEN UJI ${id.toUpperCase()} | No. RM: 00-88-${String(num).padStart(2, '0')}-01 | Tgl. Lahir: 14/05/197${num % 9}\n` +
        `DPJP: dr. Verifikasi Uji, Sp.PD (TTD)\n\n`;
    return {
      id,
      expectedRule: rule.code,
      badge: `${rule.code} • ${rule.category}`,
      category: rule.category,
      service: spec.service,
      kelas: spec.kelas,
      diagUtama: spec.diagUtama,
      diagSekunder: spec.diagSekunder,
      prosedur: spec.prosedur,
      readmission: spec.readmission,
      title: `${id.toUpperCase()} — Uji ${rule.code}: ${rule.title}`,
      text: header + spec.body
    };
  });

  MULTI_FINDING_SAMPLES.forEach((m) => list.push(m));
  return list;
}

export const SAMPLE_CASES = build57Samples();

export const CDI_SAMPLES = [
  { id: 'c01', expectedCode: 'A41.9', title: 'C01 — Sepsis (A41.9) Terlewat pada Pneumonia Berat', hint: 'SOFA >= 2, prokalsitonin tinggi, laktat 3.4, norepinefrin', text: 'Pasien Pneumonia J18.9, TD 82/50 mmHg, laktat 3.8 mmol/L, prokalsitonin 12.5, skor SOFA 4, mendapat meropenem IV dan norepinefrin. Hanya dikoding J18.9.' },
  { id: 'c02', expectedCode: 'J96.0', title: 'C02 — Gagal Napas Akut (J96.0) Belum Dikoding', hint: 'SpO2 84%, AGD PaO2 52 mmHg, NRM 15 lpm / intubasi', text: 'Pasien PPOK eksaserbasi datang sesak berat, SpO2 83%, AGD PaO2 51 mmHg PaCO2 62 mmHg, terpasang NRM 15 lpm lanjut NIV. Hanya dikoding J44.1.' },
  { id: 'c03', expectedCode: 'N17.9', title: 'C03 — Acute Kidney Injury (N17.9) dari Lab Kreatinin', hint: 'Kreatinin naik 0.9 -> 2.8 mg/dL, oliguria', text: 'Pasien GEA dehidrasi berat, kreatinin masuk 2.9 mg/dL (baseline 0.9), ureum 98, urin 0.3 cc/kg/jam, mendapat rehidrasi ketat. Hanya dikoding A09.9.' },
  { id: 'c04', expectedCode: 'E87.6', title: 'C04 — Hipokalemia Berat (E87.6) + Koreksi KCl', hint: 'Kalium 2.4 mEq/L, drip KCl 50 mEq', text: 'Pasien muntah profus, hasil elektrolit Kalium 2.3 mEq/L, diberikan koreksi drip KCl 50 mEq dalam NaCl 0.9%. Belum masuk diagnosis sekunder.' },
  { id: 'c05', expectedCode: 'E87.1', title: 'C05 — Hiponatremia Berat (E87.1) + Koreksi NaCl 3%', hint: 'Natrium 118 mEq/L, kesadaran somnolen', text: 'Pasien lansia lemah somnolen, Natrium serum 117 mEq/L, mendapat koreksi infus NaCl 3% dan monitoring elektrolit serial.' },
  { id: 'c06', expectedCode: 'E43', title: 'C06 — Malnutrisi Protein-Energi Berat (E43)', hint: 'IMT 14.2, albumin 2.1, konsul gizi klinik', text: 'Pasien keganasan paru, BB 36 kg TB 160 cm (IMT 14.1), albumin 2.1 g/dL, dikonsulkan ke ahli gizi mendapat diet TKTP cair khusus.' },
  { id: 'c07', expectedCode: 'R57.x', title: 'C07 — Syok Hipovolemik / Septik (R57.1 / R57.2)', hint: 'TD 70/40, akral dingin, loading kristaloid + vasopresor', text: 'Pasien perdarahan saluran cerna atas, TD 70/40 mmHg, nadi 128 x/m, akral dingin, loading RL 2000 cc + dopamin + PRC 3 kolf.' },
  { id: 'c08', expectedCode: 'G93.4/K72.9', title: 'C08 — Ensefalopati Metabolik / Hepatik (G93.4 / K72.9)', hint: 'GCS 11, amonia meningkat, flapping tremor / asterixis', text: 'Pasien sirosis hepatis gelisah, GCS E3V3M5, asterixis positif, mendapat terapi laktulosa dan LOLA IV.' },
  { id: 'c09', expectedCode: 'D64.9/D62', title: 'C09 — Anemia Berat (D64.9 / D62) Pasca Perdarahan', hint: 'Hb 6.1 g/dL, transfusi PRC 3 kantong', text: 'Pasien melena, Hb 5.9 g/dL, dilakukan transfusi PRC 3 kantong hingga Hb 9.4 g/dL. Hanya dikoding K92.1.' },
  { id: 'c10', expectedCode: 'J90/J81', title: 'C10 — Efusi Pleura Masif (J90) + Pungsi Pleura', hint: 'Foto thorax perselubungan hemithorax, torakosentesis', text: 'Pasien gagal jantung kongestif dengan efusi pleura kanan masif, dilakukan pungsi pleura evakuasi 1200 cc cairan serosa.' },
  { id: 'c11', expectedCode: 'D65/D69.6', title: 'C11 — Trombositopenia Berat (D69.6)', hint: 'Trombosit 24.000/uL, petekie, monitoring ketat', text: 'Pasien infeksi virus dengan trombosit turun hingga 22.000/uL, muncul epistaksis ringan, observasi ketat serial darah rutin.' },
  { id: 'c12', expectedCode: 'E11.1', title: 'C12 — Asidosis Metabolik / KAD (E11.1 / E87.2)', hint: 'GDS 480, keton +3, pH 7.18, drip insulin', text: 'Pasien DM tipe 2 napas Kussmaul, GDS 495 mg/dL, keton urin +3, AGD pH 7.18 HCO3 11, diberikan drip insulin reguler dan rehidrasi.' },
  { id: 'c13', expectedCode: 'R13', title: 'C13 — Disfagia & Pemasangan NGT pada Stroke (R13)', hint: 'Tersedak saat minum, terpasang NGT', text: 'Pasien stroke iskemik akut dengan gangguan menelan berat (disfagia), dilakukan pemasangan NGT untuk nutrisi enteral.' },
  { id: 'c14', expectedCode: 'J90/J81', title: 'C14 — Edema Paru Akut (J81) pada Gagal Jantung', hint: 'Ronki basah kasar seluruh paru, furosemide IV bolus/pump', text: 'Pasien datang ortopnea berat, ronki basah kasar bilateral, foto thorax bat-wing appearance, terapi furosemide syringe pump dan NTG.' },
  { id: 'c15', expectedCode: 'O14.1', title: 'C15 — Preeklampsia Berat (O14.1) + Protokol MgSO4', hint: 'TD 170/110, proteinuria +3, MgSO4 40%', text: 'Ibu hamil 36 minggu TD 172/110 mmHg, nyeri epigastrium, proteinuria +3, mendapat loading & maintenance MgSO4 40%.' },
  { id: 'c16', expectedCode: 'D65/D69.6', title: 'C16 — Koagulopati / DIC (D65) pada Sepsis', hint: 'D-dimer melonjak, PT/aPTT memanjang, transfusi FFP', text: 'Pasien sepsis berat dengan PT 26 detik, aPTT 68 detik, D-dimer > 4000, perdarahan gusi, mendapat transfusi FFP 4 unit.' }
];
