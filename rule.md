# Rule — Website SPPG Kemantan Agung

Aturan ini wajib diikuti setiap kali menambah atau mengubah website, supaya kode dan konten tetap konsisten.

## 1. Teknologi

- **Hanya situs statis**: HTML, CSS, JavaScript. Di-hosting di **GitHub Pages**.
- **Dilarang**: React, Vue, Next.js, Node.js/Express, PHP, database, atau proses build apa pun. Semua file harus bisa langsung dibuka browser apa adanya.
- **Library yang dipakai** (dimuat lewat CDN di `index.html`):
  | Library | Versi | Kegunaan |
  |---|---|---|
  | Bootstrap | 5.3.3 | Grid, layout, komponen |
  | jQuery | 3.7.1 | DOM & AJAX (`$.getJSON`) |
  | Font Awesome | 6.5.2 | Ikon |
  | Google Fonts – Plus Jakarta Sans | – | Font utama |
| SheetJS (xlsx) | 0.20.3 | Impor/ekspor Excel di admin panel (dimuat hanya saat dibutuhkan) |
| Select2 (+ tema bootstrap-5 1.3.0) | 4.1.0-rc.0 | Dropdown nama yang bisa dicari di Rekap Absen (hanya `admin.html`) |
| GoatCounter (`gc.zgo.at/count.js`) | – | Statistik pengunjung tanpa cookie (hanya `index.html`) |
| qrcode-generator | 1.4.4 | QR code pada tombol *Download Label QR* (dimuat hanya saat tombol diklik) |
| pdf.js + jsPDF | 3.11.174 / 2.5.1 | Kompres PDF lampiran sebelum diunggah (hanya `admin.html`, dimuat saat dibutuhkan) |
| JSZip | 3.10.1 | Tombol *Unduh Semua (ZIP)* di Rekap Absen & Distribusi (hanya `admin.html`, dimuat saat dibutuhkan) |
- Library baru boleh ditambah asal berbasis CDN dan tidak butuh build. Catat di tabel di atas.

## 2. Struktur folder

```
/
├── index.html          # Website publik (one page)
├── admin.html          # Admin panel (login passcode)
├── rule.md             # Dokumen ini
├── .nojekyll           # Agar GitHub Pages tidak memproses Jekyll
├── assets/
│   ├── css/style.css   # Style website (+ variabel warna)
│   ├── css/admin.css   # Style khusus admin panel
│   ├── js/main.js      # Logika website (baca JSON + render)
│   ├── js/admin.js     # Logika admin panel
│   └── img/
│       ├── logo/       # bgn.png, mbg.png, sppg.png
│       ├── staff/      # Foto staff
│       └── relawan/    # Foto relawan
└── data/               # SEMUA konten yang bisa diedit
    ├── profil.json
    ├── staff.json
    ├── relawan.json
    ├── penerima.json   # Sekolah & 3B
    ├── menu.json
    ├── pic.enc.json    # Data PIC sekolah/posyandu, TERENKRIPSI (JANGAN diedit manual)
    ├── absen.enc.json  # Rekap absen relawan, TERENKRIPSI (JANGAN diedit manual)
    ├── absen-lampiran/ # Scan daftar hadir (.bin terenkripsi), dikelola dari admin
    ├── distribusi.enc.json  # Rekap distribusi harian + jadwal lembaga, TERENKRIPSI (JANGAN diedit manual)
    ├── distribusi-lampiran/ # Bukti distribusi (.bin terenkripsi), dikelola dari admin
    └── admins.json     # Daftar admin + token terenkripsi (JANGAN diedit manual)
```

## 3. Prinsip data (JSON)

- **Semua konten berasal dari `data/*.json`.** Jangan menulis nama orang, menu, angka gizi, alamat, atau kontak langsung di HTML/JS. Teks di HTML hanya judul section dan teks cadangan.
- JSON harus valid: pakai tanda kutip ganda `"`, tidak ada koma di item terakhir, tidak ada komentar. Cek di <https://jsonlint.com> sebelum commit.
- Encoding UTF-8, indentasi 2 spasi.
- Nama key: `snake_case`, bahasa Indonesia (contoh: `nama_lengkap`, `batas_konsumsi`).
- Tanggal: format `YYYY-MM-DD` (contoh `2026-11-29`). Jam: `HH:MM` 24 jam (contoh `13:00`).
- Angka gizi ditulis sebagai **angka**, bukan teks (`535.9`, bukan `"535,90"`). Tampilan 2 desimal format Indonesia diatur oleh JS.
- Foto: isi path relatif, misalnya `"assets/img/staff/kepala.jpg"`. Kosongkan (`""`) jika belum ada, maka inisial nama yang tampil.
- Ikon: nama class Font Awesome lengkap, misalnya `"fa-solid fa-truck"`. Cari di <https://fontawesome.com/search?ic=free>.

### 3.1 `profil.json` — profil singkat

| Key | Tipe | Keterangan |
|---|---|---|
| `nama_singkat` | string | Nama di navbar, judul tab, footer |
| `nama_lengkap` | string | Judul besar di hero |
| `label_lokasi` | string | Baris lokasi di hero |
| `naungan` | string | "Badan Gizi Nasional (BGN)" |
| `url_situs` | string | Alamat website, tujuan QR code di label yang diunduh. Kosong = alamat halaman saat ini |
| `logo` | string | Path logo di navbar (opsional, kosong = ikon default) |
| `logo_mitra` | object[] | `{ "nama", "file" }` — deretan logo di hero (BGN, MBG, SPPG). Isi `file` dengan path logo; kosongkan (`""`) jika belum ada agar tidak tampil |
| `tagline`, `deskripsi`, `visi` | string | Teks profil |
| `misi` | string[] | Daftar misi |
| `alamat` | object | `jalan`, `kecamatan`, `kabupaten`, `provinsi`, `kode_pos` |
| `maps_embed` | string | URL iframe Google Maps (`...&output=embed`) |
| `maps_link` | string | URL tombol "Buka di Google Maps" |
| `jam_operasional` | string | Teks bebas |
| `kontak` | object | `email`, `telepon`, `whatsapp` (format `62812...`), `instagram {username,url}`, `tiktok {username,url}`. Yang kosong tidak ditampilkan |

**Mengganti titik peta:** buka Google Maps → cari lokasi → Bagikan → Sematkan peta → salin URL di dalam `src="..."` ke `maps_embed`.

### 3.2 `staff.json` — staff inti

Array objek, ditampilkan **sesuai urutan** di file. Urutan baku:
Kepala SPPG → Pengawas Keuangan → Pengawas Gizi → Asisten Lapangan → Admin Gudang.
Penulisan gelar: `Nama, Gelar.` (contoh `Saripuddin, S.H.`).

```json
{ "nama": "Budi Santoso", "jabatan": "Kepala SPPG", "foto": "assets/img/staff/kepala.jpg", "moto": "Bekerja ikhlas, melayani dengan hati.", "deskripsi": "..." }
```
`moto` opsional, tampil sebagai kutipan di kartu staff. Kartu staff bisa diklik untuk membuka modal profil (foto besar, moto, tugas).

### 3.3 `relawan.json` — relawan per tim

Array tim. Jumlah relawan dan jumlah tim dihitung otomatis.
Tim baku: Chef, Tim Persiapan, Tim Pengolahan, Tim Pemorsian, Tim Packing, Tim Cuci Ompreng, Distribusi / Sopir, Asisten Distribusi / Sopir, Keamanan, Kebersihan.
Relawan **tidak memakai foto** (cukup inisial). Koordinator tim diletakkan **paling atas** dengan `"peran": "Koordinator"` (tampil sebagai label kuning). Anggota biasa: `"peran": ""`.

```json
{
  "tim": "Driver",
  "ikon": "fa-solid fa-truck",
  "deskripsi": "Mengantar makanan ke sekolah tepat waktu.",
  "anggota": [ { "nama": "Andi", "peran": "" } ]
}
```

### 3.3b `penerima.json` — sekolah & 3B

Array lembaga. Angka di hero (penerima manfaat, jumlah sekolah, posyandu, relawan) dihitung otomatis dari file ini dan `relawan.json`.

```json
{ "id": "pm009", "nama": "SD 03/III Sungai Deras", "jenis": "SD/MI", "porsi_kecil": 60, "porsi_besar": 67 }
```

- `jenis` salah satu dari: `SD/MI`, `SMP`, `SMA`, `PAUD/KB/TK`, `Posyandu (3B)`.
- 3B = ibu hamil, ibu menyusui, balita (dilayani lewat posyandu).
- Total = porsi kecil + porsi besar (dihitung otomatis, jangan disimpan).
- `id` unik dan tidak boleh diubah — dipakai untuk menghubungkan data PIC.
- **PIC (nama, jabatan, no. HP) tidak disimpan di file ini.** Karena repo publik, data pribadi disimpan terenkripsi di `pic.enc.json` (`{ id: { nama, jabatan, hp } }`, AES-GCM dengan `dataKey`) dan hanya bisa dibaca/diedit lewat admin panel. Jangan pernah menulis nomor HP di file JSON biasa.

### 3.4 `menu.json` — menu harian & gizi (fitur utama)

| Key | Keterangan |
|---|---|
| `batas_konsumsi` | Batas jam per kelompok: `[{ "kelompok", "jam", "jenis": [jenis penerima], "ikon" }]`. Baku: PAUD/TK/SD 12:00, SMP/SMA 13:00, Posyandu (3B) 14:00 |
| `zona_waktu` | Label zona, `"WIB"` (perhitungan selalu memakai waktu Asia/Jakarta) |
| `pesan_peringatan` | Teks di bawah jam batas |
| `aturan` | `[teks kecil, teks besar]` untuk banner bawah |
| `komponen_menu` | 5 komponen baku: `karbohidrat`, `protein_hewani`, `protein_nabati`, `sayur` (boleh diganti susu), `buah` — `{ "key", "label", "ikon", "contoh" }` |
| `komponen_gizi` | Daftar baris tabel gizi: `{ "key", "label", "satuan" }` |
| `daftar_menu` | Array menu per tanggal (lihat di bawah) |

```json
{
  "tanggal": "2026-11-30",
  "menu": ["Nasi Putih", "Ayam Bakar", "Tempe Goreng", "Tumis Buncis", "Jeruk"],
  "komponen": {
    "karbohidrat":    { "nama": "Nasi Putih",   "bahan": "Nasi Putih" },
    "protein_hewani": { "nama": "Ayam Bakar",   "bahan": "Ayam" },
    "protein_nabati": { "nama": "Tempe Goreng", "bahan": "Tempe" },
    "sayur":          { "nama": "Tumis Buncis", "bahan": "Buncis" },
    "buah":           { "nama": "Jeruk",        "bahan": "Jeruk" }
  },
  "pelengkap": [],
  "komposisi": "Nasi Putih + Ayam + Tempe + Buncis + Jeruk",
  "gizi": {
    "porsi_kecil": { "kalori": 530.5, "protein": 21.2, "lemak": 20.1, "karbohidrat": 60.0, "serat": 6.5 },
    "porsi_besar": { "kalori": 610.0, "protein": 24.0, "lemak": 22.3, "karbohidrat": 70.2, "serat": 7.1 }
  },
  "catatan": ""
}
```

Aturan menu:
- **Satu tanggal = satu entri.** Tambahkan entri baru setiap hari layanan; boleh diisi beberapa hari ke depan sekaligus.
- `komponen` = sumber utama. `menu` (urutan komponen + pelengkap) dan `komposisi` (gabungan `bahan`) diturunkan darinya — admin panel mengisinya otomatis, jadi sebaiknya menu diisi lewat admin panel.
- `pelengkap` untuk item di luar 5 komponen (saos, kerupuk, sambal).
- `komposisi` opsional (kosongkan jika tidak ada). Nilai "energi" dari ahli gizi diisi ke key `kalori`.
- Key di `gizi.porsi_*` harus sama dengan `key` di `komponen_gizi`.
- Logika tampil otomatis: menu bertanggal hari ini (WIB) → jika tidak ada, menu terakhir sebelum hari ini → jika tidak ada, menu terdekat berikutnya. Pengunjung bisa memilih tanggal lain lewat dropdown.
- Status "Aman dikonsumsi / Batas waktu terlewati" hanya muncul untuk menu hari ini.
- **Label QR**: tombol *Download Label QR* di bawah banner aturan membuat PNG hitam-putih 1260×840 px (QR ke `url_situs`, koreksi error H, modul kotak menyambung agar tahan cetak HVS & noda, ikon kecil di tengah) + kartu batas jam konsumsi per kelompok dari `batas_konsumsi`. Digambar dengan canvas di `main.js` (`gambarLabel`).
- Menu lama boleh dihapus berkala agar file tetap ringan (misalnya simpan 30 hari terakhir).

## 3.5 Admin panel (`admin.html`)

**Cara kerja:** token GitHub disimpan **terenkripsi** (PBKDF2-SHA256 310.000 iterasi + AES-GCM) di `data/admins.json`, satu salinan per admin, dikunci dengan passcode masing-masing. Login = passcode membuka paket `{ token, dataKey }` di browser. `dataKey` (kunci acak, sama untuk semua admin) dipakai mengenkripsi `pic.enc.json`; ikut diwariskan saat menambah admin atau mengganti token, sehingga data PIC tetap terbaca. Setiap Simpan = 1 commit ke `main` lewat GitHub Contents API, atas nama akun pemilik token. Pesan commit mencantumkan nama admin. Website ter-update ±1–2 menit kemudian.

| Level | Akses |
|---|---|
| `admin` | Menu & nilai gizi (dengan asisten: tempel tabel ahli gizi, isi otomatis dari riwayat, pemeriksaan). Daftar menu punya 4 tampilan: Kartu (default), Tabel, Daftar, Kalender — pilihan disimpan di browser. Kartu *Perlu Perhatian* menandai gizi belum lengkap, komponen kosong, lauk berulang ≤7 hari, dan porsi besar < porsi kecil |
| `superadmin` | Semua: menu, staff, relawan, rekap absen, rekap distribusi, sekolah & 3B, informasi, log pengunjung, admin |

**Rekap Absen** (superadmin, biasanya tiap Jumat): peserta = semua relawan + staff yang jabatannya mengandung *Admin* atau *Asisten Lapangan* (`ABSEN_STAFF` di `admin.js`). 1 periode **selalu Senin–Jumat**. Semua otomatis dihitung **hadir**; yang diinput hanya siapa tidak masuk (pilih nama lewat dropdown yang bisa dicari, boleh beberapa sekaligus), hari apa, dan keterangannya (Sakit / Izin / Alpa / Cuti). Hari yang tidak beroperasi ditandai dengan klik nama hari di tabel hasil, dan **penyebabnya wajib diisi** (tanggal merah, karhutla, dll.); hari itu tidak dihitung. Tidak ada kolom catatan. Tahap 1 = simpan rekap di web, tahap 2 = unggah scan daftar hadir (gambar/PDF, maks 50 MB, gambar besar dikecilkan ke 2400 px). Daftar peserta disimpan sebagai salinan per rekap, jadi rekap lama tidak berubah walaupun data relawan berubah (ada tombol *Perbarui daftar peserta*). Rekap dan lampiran **dienkripsi** dengan `dataKey` yang sama dengan PIC, karena repo publik. Tiap rekap bisa diunduh sebagai Excel.

**Rekap Distribusi** (superadmin, harian, biasanya sore): 1 rekap = 1 tanggal. Normalnya **semua** sekolah & 3B menerima porsi kecil/besar sesuai `penerima.json`, jadi rekap langsung terisi otomatis; yang diinput hanya pengecualiannya:
1. **Hari tanpa distribusi** (tanggal merah, dll.): nyalakan sakelar *tidak ada distribusi sama sekali*, penyebab **wajib** diisi. Tidak perlu bukti.
2. **Jadwal lembaga** (tombol *Jadwal Lembaga*): bawaan semua Senin–Jumat, **PAUD/KB/TK Senin–Kamis** (Jumat libur). PAUD/TK yang juga libur Kamis cukup dimatikan kotak *Kam*-nya sekali. Lembaga yang libur sesuai jadwal otomatis ditandai *Libur sesuai jadwal* (status `jadwal`), tetapi bisa diklik jika tetap dikirim. Jadwal hanya memengaruhi rekap baru.
3. **Perubahan harian**: ganti angka porsi (mis. SMA kelas 12 libur → jumlah PM berkurang) atau klik ✓ untuk *tidak dikirim* (status `batal`); keterangan opsional. Jika rekap hari kerja sebelumnya punya perubahan, muncul tombol *Pakai lagi* untuk menyalinnya.
Total, selisih terhadap normal, dan perubahan dihitung otomatis. Tahap 1 = simpan rekap di web, tahap 2 = unggah bukti distribusi (tanda terima / BAST, gambar/PDF, sama seperti scan absen). Daftar lembaga & porsi normal disimpan sebagai salinan per rekap (ada tombol *Perbarui daftar lembaga* jika data Sekolah & 3B berubah). Panel mengingatkan hari kerja yang belum direkap (45 hari terakhir). Riwayat per bulan; Excel per hari, dan Excel bulanan (sheet *Ringkasan* per hari + *Per Lembaga* × tanggal). Data & lampiran **dienkripsi** dengan `dataKey`.

**Lampiran (absen & distribusi)** — aturan bersama:
- **Kompres otomatis** (dicentang bawaan di jendela upload): gambar dikecilkan ke 2000 px; PDF tiap halamannya digambar ulang jadi JPEG ±170 dpi lalu disatukan lagi (pdf.js + jsPDF). PDF scan 20–30 MB biasanya jadi 1–3 MB. Teks di PDF jadi tidak bisa di-copy. Jika hasilnya tidak lebih kecil, file asli dipakai. File asli boleh sampai 300 MB jika dikompres; hasil akhir maksimal **50 MB** (batas aman GitHub API).
- **Kapasitas**: situs GitHub Pages maksimal ±1 GB. Bar *Penyimpanan lampiran* tampil di tab Rekap Absen, Rekap Distribusi, dan jendela upload. Isinya total lampiran absen + distribusi. Kuning mulai 70%, merah mulai 90%; upload ditolak jika melewati batas.
- **Unduh Semua (ZIP)** di header *Riwayat Rekap*: satu klik mengunduh semua Excel rekap + semua lampiran yang sudah didekripsi, untuk dipindah manual ke Google Drive. Distribusi per bulan (`2026-12/Rekap Distribusi 2026-12.xlsx`, `2026-12/2026-12-01 - nama.pdf`); absen per periode. File yang gagal diambil dicatat di `GAGAL DIUNDUH.txt` di dalam ZIP. Setelah dipindah, lampiran lama boleh dihapus (tombol ×) agar kapasitas kembali lega.

**Log Pengunjung** (superadmin): statistik lewat **GoatCounter** (akun `sppgkemantanagung`, dashboard https://sppgkemantanagung.goatcounter.com). Script dipasang di `index.html` saja, tanpa cookie dan tanpa data pribadi. Dashboard menampilkan kunjungan per hari/jam, ukuran layar (HP/tablet/komputer), sistem operasi, browser, referrer, dan lokasi. Perangkat yang login admin diberi `localStorage.skipgc = "t"` sehingga tidak dihitung (bisa diubah di tab Log). Halaman `admin.html` tidak memuat GoatCounter.

**Impor / ekspor Excel** (tab Relawan dan Sekolah & 3B): unduh template (berisi data saat ini untuk update, atau kosong untuk data baru), isi di Excel, unggah `.xlsx/.xls/.csv`. Pratinjau (baru / diubah / dihapus / error) tampil sebelum disimpan. Pencocokan: penerima lewat `ID` (atau nama), relawan lewat `Tim + Nama`. Mode *Sinkron penuh* menghapus data yang tidak ada di file. Kolom yang tidak ada di file tidak diubah.

Aturan keamanan:
- **Token asli tidak boleh ditulis di file mana pun** di repo. Hanya bentuk terenkripsi di `admins.json`.
- Passcode minimal 12 karakter dan harus unik antar admin. File terenkripsi bersifat publik, jadi passcode lemah bisa ditebak secara offline.
- Pembatasan level hanya di tampilan; semua admin memegang token yang sama. Beri akses hanya ke orang yang dipercaya.
- Menghapus admin **tidak** mencabut aksesnya. Setelah menghapus admin atau jika token/passcode bocor: buat token baru → tab Admin → **Ganti Token GitHub** → cabut token lama di GitHub.
- `CONFIG.owner/repo/branch` di `admin.js` harus sesuai repo.

**Membuat token GitHub** (akun `sppgkemantanagung`): Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.
- Repository access: *Only select repositories* → `sppgkemantanagung.github.io`
- Permissions: **Contents: Read and write** (Metadata read-only otomatis). Lainnya *No access*.
- Expiration: maksimal 1 tahun; catat tanggalnya. Saat kedaluwarsa, semua admin gagal menyimpan (error 401) sampai token diganti.

## 4. Desain & warna (tema biru BGN)

Gunakan variabel CSS di `:root` (`assets/css/style.css`). **Jangan menulis kode warna langsung** di komponen baru.

| Variabel | Warna | Pemakaian |
|---|---|---|
| `--bgn-primary` | `#0b3a8c` | Warna utama, judul, header tabel |
| `--bgn-primary-dark` | `#072a66` | Navbar, footer, gradasi gelap |
| `--bgn-secondary` | `#1666c5` | Link, ikon, gradasi terang |
| `--bgn-light` | `#eaf1fc` | Latar section selang-seling |
| `--bgn-accent` | `#f5b301` | Aksen emas: tombol utama, ikon sorotan |
| `--bgn-danger` | `#d62f2f` | Peringatan (jam batas, lewat waktu) |
| `--bgn-success` | `#1f9d55` | Tanda centang, status aman |

- Font: Plus Jakarta Sans. Judul `font-weight: 800`.
- Sudut membulat `var(--radius)` (16px), bayangan `var(--shadow)`.
- Kartu memakai class `.card-bgn`; judul kartu `.card-bgn-title`.
- Section memakai pola: `<section id="..." class="section">` + `.section-head` (`.section-kicker`, `.section-title`, `.section-sub`). Section berselang-seling latar putih dan `.bg-soft`.
- Mobile first; pastikan tampilan rapi di lebar 360px.

## 5. Konvensi kode

**HTML**
- Satu halaman `index.html`; tiap section punya `id` yang sama dengan link navbar.
- Elemen yang diisi JS diberi `id` camelCase (contoh `#daftarStaff`). Teks sederhana dari `profil.json` cukup dengan atribut `data-bind="nama_key"`.
- Setiap gambar wajib punya `alt`; setiap tombol ikon wajib punya `aria-label`.

**CSS**
- Semua style kustom hanya di `assets/css/style.css`; tidak ada `style="..."` inline.
- Nama class `kebab-case`. Utamakan utility Bootstrap sebelum membuat class baru.

**JavaScript**
- Semua kode di `assets/js/main.js`, dibungkus IIFE `(function ($) { ... })(jQuery);` dengan `'use strict'`.
- Data dibaca dengan `loadJSON('nama.json')` (pakai `$.getJSON`, cache dimatikan supaya perubahan JSON langsung terlihat).
- Satu fungsi render per section: `renderProfil`, `renderStaff`, `renderRelawan`, `renderMenu`.
- **Semua teks dari JSON wajib melalui `esc()`** sebelum dimasukkan ke HTML (mencegah HTML/script tak sengaja ikut tampil). Untuk teks biasa boleh `.text()`.
- Setiap `loadJSON` wajib punya `.fail()` yang menampilkan pesan, bukan halaman kosong.
- Nama variabel/fungsi camelCase, bahasa Indonesia atau Inggris secara konsisten dalam satu fungsi.

## 6. Menjalankan & deploy

- **Tes lokal:** JSON tidak bisa dibaca jika `index.html` dibuka langsung (`file://`). Jalankan server lokal, misalnya:
  - VS Code → ekstensi *Live Server* → "Open with Live Server", atau
  - `npx serve .` (butuh Node.js) atau `python -m http.server 8000`, lalu buka alamat yang muncul.
- **Deploy:** push ke branch `main` → GitHub repo *Settings → Pages* → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
- Perubahan di GitHub Pages butuh ±1–2 menit untuk tampil.

### Cache browser (penting)

GitHub Pages menyuruh browser menyimpan CSS/JS selama 10 menit. Agar pengunjung langsung mendapat versi baru, **setiap kali mengubah file di `assets/css` atau `assets/js`, naikkan nomor versi** di `index.html` dan `admin.html`:

```html
<script src="assets/js/main.js?v=20261130-1"></script>   <!-- ganti jadi 20261201-1, dst. -->
```

Format: `YYYYMMDD-urutan`, sama untuk semua file dalam satu rilis. File JSON tidak perlu, karena sudah dimuat tanpa cache.

## 7. Checklist sebelum commit

- [ ] Jika CSS/JS berubah: nomor `?v=` sudah dinaikkan.

- [ ] JSON valid (cek jsonlint).
- [ ] Tidak ada konten yang di-hardcode di HTML/JS.
- [ ] Warna memakai variabel `--bgn-*`.
- [ ] Sudah dicek di tampilan HP dan desktop lewat server lokal.
- [ ] Console browser tidak ada error.
