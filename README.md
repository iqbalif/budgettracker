# Budget Tracker — PWA

Aplikasi budget tracker pribadi berbasis web (PWA) yang terhubung ke Google Sheets milikmu sendiri sebagai database. Tidak ada server, tidak ada backend berbayar — semua jalan di browser.

---

## Fitur

### Dashboard
- Total pemasukan & pengeluaran bulan ini, lengkap dengan indikator perubahan vs bulan lalu (↑/↓ %)
- Persentase pengeluaran dari pemasukan ("Pengeluaran X% dari pemasukan")
- Info H-X menuju akhir bulan & rata-rata pengeluaran harian
- Kartu pengingat tagihan aktif di bagian paling atas dengan tombol Input (auto-fill form) dan Selesai
- Rekap pemasukan per kategori dengan toggle Kategori/Sub dan tampilan Ringkas/Rincian
- Rekap pengeluaran per kategori dengan fitur yang sama + shortcut langsung ke Riwayat
- Matrix 2×2 Utilitas × Urgensi (Consumptive/Productive × Kebutuhan/Keinginan)
- Stacked bar chart Kebutuhan vs Keinginan per utilitas
- Top 3 transaksi terbesar bulan ini
- Notifikasi otomatis jika pengeluaran kategori tertentu naik >50% vs bulan lalu
- Indikator overbudget langsung di Dashboard jika ada aturan anggaran yang terlampaui

### Input Transaksi
- Mode AI: ketik bebas dalam bahasa Indonesia → Gemini mengklasifikasikan otomatis → preview yang bisa diedit sebelum disimpan
- Mode Manual: form dropdown bertingkat sesuai kategori dari spreadsheet
- Tambah kategori atau sub kategori baru langsung dari dropdown ("+ Kategori baru…" / "+ Sub kategori baru…") di form Manual, Edit, Duplikasi, dan hasil AI
- Fallback multi-model Gemini otomatis jika satu model tidak tersedia

### Riwayat
- Search bar + filter bulan, tipe (masuk/keluar), dan urgensi
- Ringkasan total masuk/keluar/saldo untuk filter aktif
- Tap transaksi → modal detail dengan opsi Edit, Duplikasi, Hapus
- Filter kategori langsung dari Dashboard (tap "Lihat di Riwayat" pada rekap)
- Export ke CSV

### Budgeting
- **Multi-Scope:** Aturan anggaran bisa diset untuk seluruh pengeluaran, per kategori, atau per sub-kategori
- **Nominal Tetap (Fixed):** Mematok batas angka pasti, misal maksimal Rp 1.500.000 untuk kategori Makan
- **Persentase Dinamis:** Batas berbasis persentase yang mengikuti total pemasukan, total pengeluaran, atau nominal kategori/sub-kategori lain
- **Indikator Waspada (80%):** Peringatan kuning ⚠️ saat pengeluaran mendekati batas
- **Indikator Overbudget (100%):** Peringatan merah 🚨 saat batas sudah terlampaui, disertai progress bar dan detail kalkulasi
- Aturan tersinkronisasi otomatis ke sheet `BudgetRules` di Google Sheets — lintas perangkat, tidak hilang saat cache dibersihkan

### Pengingat Tagihan *(baru)*
- **Frekuensi Fleksibel:** Mendukung tagihan sekali saja, harian, mingguan, bulanan (termasuk opsi akhir bulan), hingga tahunan dengan interval kustom
- **Auto-Fill ke Form Input:** Setiap pengingat bisa dihubungkan ke metadata transaksi (Kategori, Sub, Urgensi, Utilitas) — klik tombol "Input" di kartu pengingat dan seluruh form transaksi manual langsung terisi otomatis
- **Tombol Selesai:** Tandai tagihan sebagai lunas untuk bulan ini tanpa harus mencatat transaksi; status pelunasan tersinkronisasi lintas perangkat tanpa membutuhkan sheet atau kolom tambahan
- **Badge "Sudah Lewat":** Penanda visual merah pada tagihan sekali saja yang tanggalnya sudah kedaluwarsa
- **Sistem Pengaman Cloud (Fail-Safe):** Proteksi yang mencegah browser baru menimpa data cloud jika sinkronisasi belum selesai dimuat saat startup
- Konfigurasi pengingat tersimpan di sheet `Reminders` di Google Sheets — tidak hilang meski ganti perangkat atau bersihkan cache

### Pengaturan
- Semua credentials disimpan di localStorage browser — tidak pernah dikirim ke server manapun selain Google & Gemini
- Tema Otomatis / Terang / Gelap
- Ringkasan jumlah kategori dan sub kategori, plus tombol tambah kategori atau sub

### PWA
- Bisa di-install ke homescreen seperti app native
- Bekerja di mobile maupun desktop

---

## Struktur File

```
budget-tracker/
├── index.html
├── vercel.json
├── apps-script/
│   └── Code.gs     ← backend Google Apps Script (salin ke editor Apps Script)
├── template/
│   └── Template Budget Tracker.xlsx   ← template spreadsheet
├── css/
│   └── style.css
└── js/
    ├── config.js   ← helper, formatter, kategori (diisi otomatis dari Sheets)
    ├── sheets.js   ← Google Sheets API (read) + Apps Script (write/edit/hapus)
    ├── ai.js       ← Gemini AI parsing natural language
    └── app.js      ← seluruh logika UI, routing, dan render dashboard
```

---

## Deploy ke Vercel

1. Upload semua file ke GitHub (buat repo baru, upload seluruh folder)
2. Login ke [vercel.com](https://vercel.com) → **Add New Project** → Import dari GitHub → **Deploy**
3. Tidak ada environment variable yang perlu diset — semua konfigurasi diisi langsung di halaman Pengaturan aplikasi

---

## Template Google Sheets

### Cara termudah: salin dari Google Sheets

👉 [Buka Template](https://docs.google.com/spreadsheets/d/1zzMD-OxKCT0OVzp-138lZ9ZT3uf8Ya1iYPx69wXYnGI/edit?usp=sharing), lalu klik **File → Make a copy** untuk menyalinnya ke Google Drive kamu sendiri.

### Alternatif: pakai file di repo ini

Isi template yang sama tersedia di [`template/Template Budget Tracker.xlsx`](template/Template%20Budget%20Tracker.xlsx).

1. Unduh file tersebut, lalu unggah ke Google Drive kamu
2. Buka filenya dengan Google Sheets
3. Klik **File → Save as Google Sheets**, lalu pakai spreadsheet hasil salinannya

> **Langkah 3 wajib.** Selama masih berformat `.xlsx` (ada label XLSX di samping judulnya), Google Sheets API dan Apps Script tidak bisa dipakai.

### Setelah menyalin: izinkan aplikasi membaca spreadsheet

Klik **Share → General access → Anyone with the link → Viewer**. Aplikasi membaca data lewat Google API Key, yang hanya bisa membuka spreadsheet dengan akses ini.

> **Perhatian:** siapa pun yang punya link spreadsheet-mu bisa melihat seluruh isinya. Jangan bagikan link atau Spreadsheet ID-nya, dan jangan pilih akses **Editor**.

---

## Format Google Sheets

Spreadsheet membutuhkan enam sheet berikut. Nama sheet `Pemasukan` dan `Pengeluaran` bisa diganti di Pengaturan aplikasi; nama empat sheet lainnya harus persis seperti di bawah.

### Sheet: `Pemasukan`
| A | B | C | D | E | F | G |
|---|---|---|---|---|---|---|
| ID Transaksi | Tanggal | Year Mon | Kategori | Sub Kategori | Deskripsi | Nominal |

### Sheet: `Pengeluaran`
| A | B | C | D | E | F | G | H | I |
|---|---|---|---|---|---|---|---|---|
| ID Transaksi | Tanggal | Year Mon | Kategori | Sub Kategori | Deskripsi | Nominal | Urgensi | Utilitas |

> **Urgensi:** `Kebutuhan` atau `Keinginan`  
> **Utilitas:** `Consumptive` atau `Productive`  
> **Format tanggal:** `9-Mei-2026` (ditulis otomatis oleh aplikasi)  
> **Format Year Mon:** `'2026 05` (dengan apostrof di depan agar tidak dibaca sebagai tanggal)  
> **ID Transaksi** wajib terisi di setiap baris: edit dan hapus dari aplikasi mencari baris lewat ID ini

#### Dropdown di kedua sheet transaksi
- **Kategori (kolom D)** mengambil daftar dari kolom A sheet `Kategori In` / `Kategori Out`, rentang baris 2–1000
- **Sub Kategori (kolom E)** menyesuaikan kategori yang dipilih: hanya sub milik kategori itu yang muncul. Penyaringan ini dijalankan oleh Apps Script, jadi baru aktif setelah [Apps Script](#setup-google-apps-script) dipasang. Sebelum itu, dropdown berisi semua sub
- Mengganti kategori sebuah baris langsung di sheet akan mengosongkan sub yang bukan milik kategori barunya

### Sheet: `Kategori In` & `Kategori Out`
Daftar kategori dan sub kategori untuk dropdown di aplikasi dan di sheet transaksi. Format 2 kolom, satu baris per sub kategori:

| A | B |
|---|---|
| Kategori | Sub Kategori |
| Gaji & Penghasilan Pokok | Gaji Pokok |
| Gaji & Penghasilan Pokok | Tunjangan Kinerja |
| Investasi | SBN / Sukuk |

Aplikasi membaca daftar ini setiap kali memuat data, jadi tidak perlu mengubah kode saat kategori berubah.

**Aturan kategori** (juga tercantum di kolom D sheet-nya):

1. **Cara utama: tambah dari aplikasi**, lewat Pengaturan → Kategori, atau pilihan "+ Kategori baru…" / "+ Sub kategori baru…" di dropdown. Aplikasi menyisipkan barisnya di tempat yang benar dan memperbarui dropdown di sheet transaksi
2. **Kalau menambah langsung di sheet:** satu kategori harus berurutan dalam satu kelompok. Sisipkan sub baru di mana saja di dalam kelompoknya
3. **Kategori baru:** sisipkan sebelum kelompok terakhir (`Lain-lain` / `Lainnya`), supaya kelompok terakhir tetap paling bawah
4. **Nama unik:** nama kategori unik per jenis, dan nama sub unik di dalam kategorinya (huruf besar-kecil dianggap sama)
5. **Mengganti nama:** ubah juga di transaksi lama (Find & replace kolom D/E sheet transaksi) dan di sheet `BudgetRules` kolom C. Nama kategori disimpan sebagai teks di setiap transaksi, jadi tanpa langkah ini rekap dan aturan budget akan terpecah
6. **Menghapus:** pindahkan dulu transaksinya ke sub lain. Jangan hapus sub atau kategori yang masih dipakai
7. **Setelah menambah sub langsung di sheet**, klik menu **Budget Tracker → Segarkan dropdown sub** supaya sub barunya muncul di dropdown baris transaksi lama

Named range per kategori tidak diperlukan.

### Sheet: `BudgetRules`
Menyimpan aturan anggaran. Aplikasi mengelola sheet ini sendiri, jadi tidak perlu diisi manual.

| A | B | C | D | E | F | G |
|---|---|---|---|---|---|---|
| id | scope | target | type | base | baseTarget | limit |

Template sudah berisi dua aturan awal: Kebutuhan maksimal 50% dan Keinginan maksimal 30% dari pemasukan. Keduanya bisa diubah atau dihapus dari halaman Budgeting di aplikasi, seperti aturan lainnya.

### Sheet: `Reminders`
Menyimpan pengingat tagihan beserta riwayat pelunasannya. Aplikasi mengelola sheet ini sendiri, jadi tidak perlu diisi manual.

| A | B | C | D | E | F | G | H | I | J | K | L |
|---|---|---|---|---|---|---|---|---|---|---|---|
| id | name | nominal | freq | interval | timing | date | kategori | sub_kategori | urgensi | utilitas | settled_history |

> Jangan hapus baris header di kedua sheet ini. Aplikasi membaca data mulai dari baris kedua, berdasarkan urutan kolom, bukan nama header.

---

## API Keys

Semua diisi di halaman **Pengaturan** dalam aplikasi.

### 1. Spreadsheet ID
Ambil dari URL Google Sheets:
```
https://docs.google.com/spreadsheets/d/[SPREADSHEET_ID]/edit
```

### 2. Google API Key — untuk READ data
- Buka [console.cloud.google.com](https://console.cloud.google.com)
- Library → cari **Google Sheets API** → Enable
- Credentials → Create Credentials → **API Key**
- Restrict key: Application restrictions → HTTP referrers (domain Vercel-mu), API restrictions → Google Sheets API

### 3. Gemini API Key — untuk AI parsing (gratis)
- Buka [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey) → **Get API Key**
- Gratis: 15 request/menit, 1 juta token/hari
- Aplikasi otomatis mencoba beberapa model Gemini jika satu gagal

### 4. Apps Script URL — untuk WRITE, EDIT, HAPUS
Lihat bagian setup di bawah.

---

## Setup Google Apps Script

Google Sheets API dengan API Key hanya bisa membaca. Untuk menulis, mengedit, menghapus transaksi, serta menyinkronkan aturan budgeting dan pengingat tagihan, kamu perlu Google Apps Script yang di-deploy sebagai Web App.

### Kode Apps Script

Buka Google Sheets → **Extensions → Apps Script**, lalu paste seluruh isi file [`apps-script/Code.gs`](apps-script/Code.gs). Tidak ada yang perlu diisi: script yang dibuat dari dalam spreadsheet otomatis memakai spreadsheet itu. (`SPREADSHEET_ID` di baris atas hanya diisi jika script-mu dibuat terpisah dari script.google.com.)

Yang dilakukan script ini:

- `append` — menulis transaksi baru di baris kosong pertama
- `update` / `delete` — mencari baris berdasarkan **ID Transaksi** (kolom A), bukan nomor baris, sehingga perangkat dengan data yang belum tersinkron tidak bisa mengenai transaksi yang salah. Nomor baris hanya dipakai untuk baris lama yang tidak punya ID
- `upsert` / `remove` — dipakai modul Budgeting & Pengingat untuk menyimpan atau menghapus **satu baris** berdasarkan ID. Baris lain tidak disentuh, sehingga perangkat yang datanya belum termuat tidak bisa menimpa aturan atau pengingat dari perangkat lain
- `add_category` — menambah kategori atau sub kategori dari aplikasi. Barisnya disisipkan di dalam daftar (sub di bawah sub terakhir kelompoknya, kategori baru sebelum kelompok terakhir), lalu dropdown sub di baris transaksi berkategori itu ikut diperbarui
- Setiap kali aplikasi menulis transaksi, dropdown Sub Kategori di baris itu dilepas dulu lalu dipasang ulang sesuai kategorinya, supaya mengganti kategori dari aplikasi tidak ditolak oleh dropdown lama
- `overwrite_all` — hanya dipertahankan untuk aplikasi versi lama
- Setiap perintah membalas `{ ok: true }` atau `{ ok: false, error }`; aplikasi membaca balasan ini dan menampilkan pesan gagal jika penyimpanan tidak berhasil

Bagian yang berjalan di spreadsheet (tidak lewat aplikasi, tidak perlu deploy ulang):

- `onEdit` — saat kolom Kategori diubah langsung di sheet, dropdown Sub Kategori di baris itu disaring sesuai kategorinya
- Menu **Budget Tracker → Segarkan dropdown sub** — menyalin ulang daftar sub terbaru ke dropdown semua baris transaksi. Isi sel tidak diubah. Menu muncul setiap spreadsheet dibuka; saat dipakai pertama kali Google akan meminta izin

### Cara Deploy

1. Di editor Apps Script, klik **Deploy → Manage Deployments → New Deployment**
2. Type: **Web App**
3. Execute as: **Me**
4. Who has access: **Anyone**
5. Klik **Deploy** → copy URL yang muncul
6. Paste URL tersebut ke field **Apps Script URL** di halaman Pengaturan aplikasi

> **Catatan:** Setiap kali kamu mengubah kode Apps Script, perubahan baru aktif setelah di-deploy ulang. Agar URL tidak berubah: **Deploy → Manage deployments → ikon pensil (Edit) → Version: New version → Deploy**. Jika kamu memilih **New deployment**, URL-nya baru dan harus di-update di Pengaturan aplikasi.

### Kenapa `clearContent` bukan `deleteRow`?
Aplikasi menyimpan nomor baris (`_row`) saat membaca data. Kalau baris dihapus dengan `deleteRow`, nomor baris semua data di bawahnya bergeser dan operasi edit/hapus berikutnya bisa mengenai baris yang salah. `clearContent` mengosongkan baris tanpa menggeser apapun.

---

## Keamanan

- Semua credentials (API Key, Apps Script URL) disimpan **hanya di localStorage browser kamu** — tidak pernah disimpan di server manapun
- Google API Key hanya punya akses READ ke spreadsheet
- Apps Script URL berfungsi seperti password untuk operasi tulis — jangan dibagikan ke orang lain
- Tidak ada autentikasi login — aplikasi ini memang dirancang untuk penggunaan pribadi di perangkat sendiri

---

## Install ke Homescreen

Di Chrome (Android) atau Safari (iOS): buka URL aplikasi → menu browser → **"Add to Home Screen"** → beri nama "Budget Tracker". Aplikasi akan jalan seperti app native, tanpa address bar.

---

## Tips

- Tambah kategori atau sub kategori langsung dari aplikasi; untuk mengganti nama atau menghapus, ikuti [aturan kategori](#sheet-kategori-in--kategori-out)
- Gunakan mode AI untuk input cepat: ketik saja "makan siang padang 35rb" dan biarkan Gemini yang mengklasifikasikan
- Filter bulan di Dashboard dan Riwayat bisa diset ke "Semua Waktu" untuk melihat akumulasi seluruh data
- Export CSV tersedia di halaman Riwayat untuk analisis lebih lanjut di Excel/Sheets
- Aturan budgeting dan konfigurasi pengingat tersimpan di Google Sheets sehingga tetap ada meski cache browser dibersihkan atau kamu ganti perangkat
- Klik tombol "Input" di kartu pengingat untuk langsung membuka form transaksi manual dengan semua field sudah terisi — cocok untuk tagihan rutin yang nominalnya selalu sama
