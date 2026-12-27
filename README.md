# VeriKlaimPro v5.0 — Verifikasi Mandiri Internal RS Pra-VEDIKA BPJS

**VeriKlaimPro** adalah sistem audit pra-VEDIKA BPJS Kesehatan untuk tim Case Mix, Koder Rekam Medis, DPJP, Farmasi, dan Admisi Rumah Sakit di Indonesia. Dirancang **offline-first (100% bebas CDN eksternal)** dan siap digunakan baik secara **mandiri di browser (GitHub Pages / PC luring)** maupun **multi-user terpusat pada Server Intranet RS** (Node.js + SQLite + RBAC + Proxy Gemini AI).

---

## Fitur Utama (v5.0)

### 1. Mesin Klinis & Koding Lengkap (Luring 100%)
- **52/52 Aturan BAK Aktif (`R01`–`R52`)**: Seluruh 52 aturan Berita Acara Kesepakatan BPJS memiliki logika deteksi luring generik (bukan sekadar katalog), termasuk rekonsiliasi lintas-halaman (Multi-SEP, Selisih Tanggal Lahir, Hak Kelas/Segmen, Poli vs Unit, Tanggal Surat Kontrol, Irisan RI/RJTL) dan **rekonsiliasi kuantitas obat Resume Pulang vs Rincian Tagihan secara generik (`R39`)**.
- **57 Kasus Uji Akurat (`S01`–`S57`)**: 52 kasus uji terpetakan 1-ke-1 ke `R01`–`R52`, ditambah 5 kasus bundling multi-halaman kompleks (`S53`–`S57`).
- **Optimasi CDI & Proteksi Severity (`C01`–`C16`)**: Mendeteksi peluang kode sekunder klinis yang terlewat (Sepsis, Gagal Napas, AKI, Hipokalemia, Hiponatremia, Malnutrisi Berat, Syok, Ensefalopati, Anemia, Efusi Pleura/Edema Paru, Trombositopenia/DIC, KAD, Disfagia, Preeklampsia Berat) serta menghindari saran duplikat untuk kode yang sudah terinput.
- **Pembanding Tarif INA-CBG vs Billing SIMRS**: Estimasi otomatis grup INA-CBG, perbandingan plafon tarif (Kelas 1/2/3, Tipe RS A–D, Regional 1–5) terhadap tagihan SIMRS, serta proyeksi kenaikan tarif jika peluang CDI terkonfirmasi DPJP.

### 2. Privasi Data Pasien (Kepatuhan UU PDP) & OCR Lokal
- **Sensor PII Medis Indonesia**: Menyamarkan nama pasien (berlabel maupun sapaan `Tn./Ny./An.` di narasi bebas), No. RM, No. SEP, NIK, No. Kartu BPJS, Tanggal Lahir (angka maupun bulan Indonesia), Alamat, No. HP, dan nama DPJP (tetap mempertahankan gelar spesialis `, Sp.X`) dengan token lintas-halaman yang konsisten.
- **Riwayat Audit Bebas PII**: Baik di `localStorage` maupun di SQLite server RS, teks rekam medis mentah **tidak pernah disimpan tanpa sensor**.
- **Pembersihan Memori Penuh saat Keluar**: Tombol **Keluar & Bersihkan** menghapus seluruh formulir, PDF di memori, hasil audit, dan sesi dari DOM (aman untuk PC bersama di RS).
- **OCR Lokal di Browser (`Tesseract.js`)**: Berkas PDF scan/foto dapat diekstrak ke teks secara lokal, lalu disensor PII sebelum masuk mesin 52 BAK atau Gemini AI.

### 3. Integrasi Gemini AI Modern & Server Intranet RS
- **Model Terbaru**: Mendukung `gemini-helium` (default), `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-4-neon`, dan `gemini-4-carbon`.
- **Terstruktur & Akurat**: Mengirim katalog 52 aturan BAK ke prompt, memakai `responseSchema` (Structured Outputs), menghapus parameter `temperature` pada Gemini 4/Helium, serta mengirim API key lewat header **`x-goog-api-key`** (bukan URL `?key=`).
- **Backend Intranet RS (`server/`)**:
  - Autentikasi **JWT** + password *salted `scrypt`* + **RBAC 4 peran** (`admin`, `verifikator`, `koder`, `dpjp`).
  - Database **SQLite lokal (`node:sqlite` bawaan Node 22)** tanpa kompilasi native C++.
  - **Proxy Gemini Server-Side**: `GEMINI_API_KEY` tersimpan aman di `.env` server RS dengan *rate limit* per pengguna & **Audit Trail** lengkap.
  - **Log Kalibrasi Pilot Terpusat**: Menggabungkan penilaian presisi (`Tepat` / `Salah Deteksi` / `Terlewat R53+`) seluruh tim Case Mix dalam satu database RS.

---

## Struktur Proyek

```text
VeriKlaimPro/
├── index.html                  # Entry HTML modular (bebas CDN eksternal)
├── public/
│   ├── manifest.webmanifest    # Manifest PWA untuk instalasi offline di PC RS
│   └── sw.js                   # Service Worker offline-first
├── src/
│   ├── main.js                 # Controller utama UI & dual-mode (Server RS / Luring)
│   ├── styles/main.css         # Tailwind CSS lokal (dikompilasi saat build)
│   ├── data/
│   │   ├── rules.js            # 52 Aturan BAK BPJS (R01–R52)
│   │   ├── samples.js          # 57 Kasus Uji (S01–S57) & 16 Kasus CDI (C01–C16)
│   │   └── inacbg.js           # Pembanding Estimasi Tarif INA-CBG vs Billing SIMRS
│   ├── core/
│   │   ├── bakEngine.js        # Mesin Luring 52/52 Aturan BAK
│   │   ├── cdiEngine.js        # Mesin Detektor CDI / Undercoding
│   │   ├── parser.js           # Parser lintas-halaman & rekonsiliasi obat generik
│   │   ├── pii.js              # Sensor PII Medis Indonesia
│   │   ├── pdf.js              # Ekstraktor & Preview PDF lokal (pdfjs-dist)
│   │   ├── ocr.js              # OCR lokal on-demand (tesseract.js)
│   │   ├── gemini.js           # Klien Gemini API (x-goog-api-key + responseSchema)
│   │   ├── apiClient.js        # Klien REST Server Intranet RS + auto-fallback luring
│   │   ├── export.js           # Ekspor CSV BOM, Laporan Markdown & Query WA per Peran
│   │   └── utils.js            # Utilitas bersama
│   └── ui/
│       ├── renderResult.js     # Renderer hasil verifikasi & kartu INA-CBG
│       └── adminModal.js       # Panel Admin RS (RBAC User & Audit Trail)
├── server/
│   ├── index.js                # Entrypoint Server Intranet RS
│   ├── app.js                  # Express 5 API (Auth, History, Pilot Logs, Proxy AI, Admin)
│   ├── auth.js                 # Hashing scrypt, JWT HMAC-SHA256 & middleware RBAC
│   └── db.js                   # SQLite (node:sqlite) dengan penyimpanan bebas PII
├── tests/                      # 84 Automated Tests (Vitest + Supertest)
├── Dockerfile & docker-compose.yml
└── .github/workflows/ci-pages.yml
```

---

## Cara Menjalankan

### Prasyarat
- **Node.js >= 22.12** (sudah menyertakan `node:sqlite` bawaan)

### 1. Mode Pengembangan (Frontend + Backend)
```bash
npm install
cp .env.example .env   # Opsional: isi GEMINI_API_KEY & JWT_SECRET

# Jalankan pengujian otomatis (84 tests)
npm test

# Jalankan build produksi + server intranet RS di http://localhost:3000
npm start
```

### 2. Deployment Intranet RS dengan Docker
```bash
cp .env.example .env
# Edit .env: WAJIB ganti JWT_SECRET dan isi GEMINI_API_KEY (jika ingin aktifkan Proxy AI RS)
docker compose up -d --build
```
Akses aplikasi dari seluruh PC Case Mix di jaringan LAN RS melalui `http://<IP-SERVER-RS>:3000`.

### Akun Awal Server RS (Seed Default)
> **Penting:** Segera ubah password default atau atur melalui `.env` sebelum dipakai di produksi RS!
- `admin` / `VeriKlaim#2026` (Peran: Admin RS — kelola user & Audit Trail)
- `verifikator` / `VeriKlaim#2026` (Peran: Verifikator Case Mix)
- `koder` / `VeriKlaim#2026` (Peran: Koder RS)
- `dpjp` / `VeriKlaim#2026` (Peran: DPJP)

### 3. Mode Statis / GitHub Pages (Tanpa Server)
Hasil `npm run build` pada folder `dist/` berjalan 100% mandiri di browser (termasuk di GitHub Pages) tanpa memerlukan server backend. Workflow GitHub Actions (`.github/workflows/ci-pages.yml`) otomatis menjalankan pengujian, membangun bundle lokal bebas CDN, dan menerbitkannya ke GitHub Pages.

---

## Lisensi
[MIT License](./LICENSE)
