# Buku Kas + Google Sheets — Panduan Lengkap

Berkas hasil: `index.html` (aplikasi terintegrasi), `Code.gs` (backend), `PANDUAN.md` (ini), folder `tes/` (skrip uji).

---

## 1. Analisis kode asli

- Satu berkas HTML (CSS + JS di dalamnya), tanpa pustaka luar. Nama aplikasi "Buku Kas".
- **Penyimpanan:** objek `Store` punya dua mode. Di Netlify yang aktif mode `local`: `localStorage` key **`bukukas.v1`** berisi `{txs:[…], settings:{name, opening}}`. (Mode `cloud` memakai `window.claude`, hanya ada di platform tempat aplikasi ini dibuat; tidak aktif di Netlify.)
- **Bentuk transaksi:** `{id, createdAt(ms), date("YYYY-MM-DD"), kind("in"|"out"), name, category, method(Tunai|Debit|Transfer|E-wallet), amount(bilangan bulat), note}`.
- **Saldo tidak disimpan**: dihitung di `ledger()` = `settings.opening` + riwayat transaksi. Sudah sesuai syarat Anda; tidak diubah.
- **Fitur yang ada dan dipertahankan:** ringkasan saldo/masuk/keluar, form catat, ubah, hapus (2 klik), grafik arus kas 6 bulan, pengeluaran per kategori, filter periode (bulan), jenis, pencarian, pengaturan (nama & saldo awal), ekspor CSV, data contoh, hapus semua.
- **Fitur yang TIDAK ada di aplikasi asli, jadi tidak saya tambahkan:** anggaran/budgeting, impor data, filter kategori terpisah, filter rentang tanggal. (Impor hanya ada dalam bentuk alat migrasi satu kali.)

## 2. Yang diubah dan alasannya

| Bagian | Perubahan | Alasan |
|---|---|---|
| `Store` | Diganti: semua baca/tulis lewat Google Apps Script. Server = sumber data utama | Sinkron HP ↔ laptop |
| Simpan/ubah/hapus | Menunggu konfirmasi server baru memperbarui layar dan menampilkan "berhasil" | Tidak ada pesan sukses palsu |
| ID transaksi | Dibuat saat form dibuka dan dipakai ulang bila kirim ulang; server menerima per-ID (idempoten) | Tidak ganda walau tombol ditekan berkali-kali / jaringan putus |
| Tombol simpan | Dikunci selama proses | Cegah klik ganda |
| Kategori | Daftar kini dari sheet Kategori; kategori baru yang diketik otomatis tersimpan | Syarat "bisa menambah kategori" |
| localStorage | Hanya untuk: URL & token perangkat, salinan terakhir (cache baca-saja), dan data lama sampai migrasi selesai | Sheets jadi sumber utama |
| Header | Lencana status + tombol **↻ Sinkronkan**; spanduk pesan jika server tak terjangkau | Indikator koneksi |
| Pengaturan | Tombol **Atur koneksi** + panel **Migrasi** | Konfigurasi & migrasi |
| Data contoh / hapus semua | Contoh dikirim sekali jalan; "hapus semua" membuat sheet `Cadangan_…` dulu | Aman |

CSS, tata letak, grafik, tabel, dan teks asli **tidak diubah** (CSS asli utuh; hanya ditambah beberapa gaya untuk lencana, spanduk, dan dialog).

## 5. Membuat Google Sheets & Apps Script

1. Buka sheets.google.com → **Kosong** → beri nama, mis. `Buku Kas Pribadi`. **Jangan dibagikan ke siapa pun** dan jangan "Publikasikan ke web".
2. Menu **Ekstensi → Apps Script**. Hapus isi `Code.gs` bawaan, tempel seluruh isi `Code.gs` dari berkas ini, **Simpan** (ikon disket).
3. **Project Settings (ikon roda gigi)** → Time zone: **(GMT+07:00) Jakarta**.
4. Pada dropdown fungsi di atas editor pilih **`inisialisasi`** → **Jalankan**. Izinkan akses (Review permissions → pilih akun → *Advanced* → *Go to … (unsafe)* → *Allow*; peringatan ini normal untuk skrip pribadi).
5. Buka **Execution log** (di bawah editor). Salin baris **`TOKEN AKSES ANDA: …`** dan simpan di pengelola kata sandi. Token juga tersimpan di *Project Settings → Script properties → API_TOKEN* (bukan di kode).
6. Hasilnya 4 sheet: **Transaksi, Kategori, Pengaturan, Log**.

Struktur **Transaksi**: ID · Tanggal · Jenis (Pemasukan/Pengeluaran) · Kategori · Nominal · Metode · Keterangan · Catatan · Dicatat · Diubah. **Pengaturan**: mata_uang=IDR, nama_buku, saldo_awal, versi_skema. **Log**: setiap tambah/ubah/hapus/impor beserta salinan data lama (riwayat bisa diperiksa dan transaksi yang terhapus bisa dipulihkan manual). Saldo **tidak** disimpan; selalu dihitung dari transaksi.

## 6. Deployment backend & URL

1. Di Apps Script: **Deploy → New deployment** → ikon roda gigi → **Web app**.
2. *Execute as*: **Me**. *Who has access*: **Anyone**. (Wajib agar bisa dipanggil dari Netlify; perlindungan data ada di token, lihat bagian 10.) → **Deploy**.
3. Salin **Web app URL** (berakhiran `/exec`, bukan `/dev`). Tes: buka URL itu di browser; harus muncul `{"ok":true,"service":"Buku Kas API"…}` **tanpa data apa pun**.
4. **Setiap kali Anda mengubah `Code.gs`**: *Deploy → Manage deployments → ✏️ → Version: New version → Deploy*. URL tetap sama.
5. Konfigurasi URL di aplikasi (pilih salah satu):
   - Buka aplikasi → dialog **Hubungkan ke Google Sheets** muncul → tempel URL dan token → **Uji & simpan**. Ulangi di tiap perangkat (cukup sekali per perangkat), atau
   - Isi `const CONFIG={API_URL:"…/exec"}` di `index.html` supaya perangkat baru hanya perlu mengetik token. **Token jangan pernah ditaruh di kode.**

## 7. Memperbarui Netlify

- **Drag-and-drop:** Netlify → situs Anda → **Deploys** → seret folder berisi `index.html` baru ke kotak "drag and drop". URL tidak berubah.
- **Git:** ganti `index.html`, commit, push.
- Penting: gunakan **URL Netlify yang sama** agar localStorage lama (data lama) tetap terbaca untuk migrasi — localStorage terikat pada alamat situs.

## 8. Migrasi data lama

Lakukan di **perangkat & browser yang menyimpan data lama**, lewat URL Netlify yang sama.

1. Buka aplikasi baru → hubungkan (bagian 6). Spanduk "Data lama ditemukan" muncul → **Buka panel migrasi**. Tertera jumlah transaksi, total masuk/keluar, saldo awal, dan saldo.
2. **Langkah 1 – Unduh cadangan (JSON).** Simpan file di Drive/email. Langkah 2 terkunci sebelum ini.
3. **Langkah 2 – Pindahkan.** Transaksi dikirim dengan ID lama; yang sudah ada dilewati (tidak ganda); yang tidak valid ditolak dan dilaporkan. Saldo awal/nama dari data lama dipakai **hanya jika** di Sheets masih bawaan.
4. Muncul tabel **verifikasi**: jumlah transaksi, total masuk, total keluar, saldo awal, saldo akhir (data lama vs Google Sheets, ✓/✗).
5. **Langkah 3 – Hapus data lama** hanya muncul jika transaksi terverifikasi, dan butuh 2 klik. Selama belum diklik, data lama tidak disentuh.
6. Gagal di tengah jalan? Data lama tetap utuh; cukup ulangi langkah 2 (aman). Bila data lokal sudah terhapus dan perlu dipulihkan dari file cadangan: buka aplikasi → DevTools Console (atau bookmarklet) lalu jalankan
   `const d=JSON.parse(prompt('Tempel isi file cadangan'));localStorage.setItem('bukukas.v1',JSON.stringify({txs:d.txs,settings:d.settings}));localStorage.removeItem('bukukas.migrated');location.reload()`
   kemudian ulangi migrasi. Transaksi juga selalu ada di sheet **Log**/**Transaksi**.

## 9. Checklist uji dua perangkat (lakukan sendiri sebelum dipercaya)

- [ ] Buka URL backend di browser → hanya `{"ok":true,"service":…}`.
- [ ] Laptop: hubungkan; lencana "Tersimpan di Google Sheets · jam".
- [ ] Jalankan migrasi; tabel verifikasi semua ✓; bandingkan saldo dengan catatan lama Anda.
- [ ] Laptop: catat 1 pengeluaran → muncul di sheet Transaksi.
- [ ] HP: hubungkan (URL+token) → transaksi dari laptop tampil; saldo sama persis.
- [ ] HP: catat pemasukan → laptop tekan **↻ Sinkronkan** → muncul.
- [ ] Ubah transaksi di HP → laptop sinkron → berubah; kolom Diubah terisi.
- [ ] Hapus (2 klik) → hilang di kedua perangkat; baris tercatat di sheet Log.
- [ ] Tekan Simpan cepat 3× → hanya 1 baris.
- [ ] Mode pesawat → Simpan: muncul pesan "belum terkonfirmasi", tidak ada pesan sukses. Matikan mode pesawat → Simpan lagi → tepat 1 baris.
- [ ] Mode pesawat → buka ulang aplikasi: spanduk merah + data lama tampil (hanya baca).
- [ ] Tutup browser/hapus cache → buka lagi → masukkan token lagi → data utuh.
- [ ] Ketik kategori baru → muncul di sheet Kategori dan di daftar saran.
- [ ] Ekspor CSV, nama kas & saldo awal tersimpan setelah muat ulang.

## 10. Keamanan, keterbatasan, cadangan

**Yang sudah dilakukan:** token acak 44 karakter di Script Properties (bukan di HTML); semua aksi wajib token (bandingan waktu-konstan); `doGet` tidak mengembalikan data; spreadsheet tetap privat (hanya Anda); validasi tanggal/nominal/jenis/metode/panjang teks di server; kunci (`LockService`) untuk tulis bersamaan; tidak ada layanan pihak ketiga; hapus-semua selalu mencadangkan dulu.

**Keterbatasan yang harus Anda ketahui:**
- Ini **bukan login akun**. Deployment "Anyone" berarti URL backend publik; satu-satunya penjaga adalah token. Siapa pun yang memegang URL **dan** token bisa membaca/mengubah semua data. Jangan bagikan; jangan simpan token di tempat umum.
- Token tersimpan di localStorage tiap perangkat. Jangan masukkan token di komputer umum/bersama. HP hilang atau token bocor → jalankan `buatTokenBaru()` (token lama langsung mati), lalu masukkan token baru di perangkat yang masih dipakai.
- Pembatasan percobaan salah hanya berupa penghitung/peringatan; keamanan utamanya adalah token panjang.
- Sinkronisasi saat dibuka, saat kembali ke tab, dan lewat tombol Sinkronkan — bukan real-time. Dua perangkat yang mengubah transaksi yang sama bersamaan: yang terakhir menang.
- Mode offline hanya baca (sengaja, agar tidak ada transaksi ganda atau hilang). Apps Script ada kuota harian dan jawabannya 1–3 detik.
- Bila Anda ingin **login sungguhan** (akun per orang, tanpa token di browser, bisa dipakai bersama keluarga), pendekatan Apps Script tidak memadai; pindah ke **Supabase** atau **Firebase** dengan autentikasi. Struktur data di sini bisa dipindahkan.

**Cadangan rutin:**
1. Otomatis: di Apps Script jalankan sekali **`pasangCadanganOtomatis`** → setiap hari 02.00 seluruh spreadsheet disalin ke folder Drive *Cadangan Buku Kas* (14 salinan terakhir disimpan).
2. Bulanan: Google Sheets → *File → Unduh → Excel/CSV*, simpan di tempat terpisah.
3. *File → Riwayat versi* di Sheets untuk melihat/mengembalikan versi lama; sheet **Log** menyimpan data sebelum ubah/hapus.

## Status pengujian (jujur)

- **Sudah diuji otomatis (lingkungan tiruan di Node):** logika `Code.gs` dengan tiruan layanan Google (**37 pemeriksaan**: validasi, token salah, anti-ganda, bulk, hapus, wipe+cadangan, lock) dan `index.html` terhadap backend tiruan itu (**29 pemeriksaan**: sambungan, migrasi + verifikasi, klik ganda, jaringan putus, balasan hilang, dua perangkat, hapus, offline, token dicabut). Skrip ada di `tes/` (`node tes/test_gs.js`, `node tes/test_app.js`).
- **Belum diuji:** deployment sungguhan di Google dan Netlify, layar izin Google, perilaku CORS dari domain Netlify Anda, kecepatan, dan tampilan di HP Anda. Karena itu **jalankan checklist bagian 9** sebelum menghapus data lama; jangan menganggap integrasi berhasil sebelum checklist lulus.
