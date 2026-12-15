# Audit fitur Nexora Cloud

Audit awal Phase C · 13 Desember 2026. Baseline produksi terakhir yang tercatat adalah Nextcloud 35.0.4. Phase A menghasilkan prototipe desain berdata simulasi. Phase B menambahkan Login Flow v2, OCS profil, daftar WebDAV, metadata, kuota, favorit dan koleksi root. Bukti historis mencakup clone Nextcloud 35.0.4 dan smoke test deployment HTTPS. [Audit Phase A/B](FRONTEND_ARCHITECTURE.md) · [Hasil Phase B](FRONTEND_TESTING.md)

Pada sesi Phase C, Docker API menolak akses ke socket dan koneksi HTTPS localhost ditolak oleh sandbox sebelum koneksi terbuka. Versi aktual, `occ app:list`, capabilities terautentikasi, kesehatan layanan, volume, kuota akun, rute efektif, dan akses LAN aktual berstatus **NOT TESTED**. Dokumen Phase B mencatat OCS capabilities HTTP 200 dan WebDAV HTTP 401 tanpa sesi pada localhost serta LAN. Respons lengkap capabilities dan daftar aplikasi aktif belum tersedia. Remote access di luar proyek belum diverifikasi.

Compose mendefinisikan stack dasar, Redis/Cron, Nginx, HTTPS, LAN dan frontend. Rute kandidat source adalah `/nexora-cloud/` ke Nexora BFF dan rute akar, DAV serta OCS ke Nextcloud Apache. Login Flow v2 memberikan app password per pengguna pada gateway. Cookie sesi Secure/HttpOnly, Origin dan CSRF dipakai untuk perubahan sesi. Cache React Query dipisahkan per sesi. Gateway mengotorisasi request dengan kredensial pengguna dan origin HTTPS upstream tetap.

Upload Phase B belum tersedia karena tombol header dinonaktifkan, frontend produksi tidak memiliki picker atau antrean, dan BFF tidak memiliki rute upload atau transport untuk file. Batas Nginx khusus `/nexora-cloud/` adalah 16 KiB dan timeout respons 45 detik, sehingga menambah tombol saja tetap akan menolak banyak upload. Ruang bebas yang terbaca dari lingkungan kerja sekitar 949 GiB pada filesystem virtual dan 1,9 GiB di tmpfs host, dengan 3,6 GiB RAM tersedia dari 6,6 GiB. Ruang fisik Windows, ruang sementara container, kuota, dan resource saat beban transfer perlu diukur di deployment. Batas historis Apache adalah 1 GiB dan nilai PHP CLI historis adalah 512 MiB untuk multipart/form. [Baseline proxy](REVERSE_PROXY.md)

## Matriks sebelum implementasi

| Fitur | Nextcloud Files asli | Baseline Nexora | API yang diperlukan | Prioritas | Izin | Kompatibilitas | Uji baseline |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Login, profil, daftar, breadcrumb dan kuota | Ada | Implemented | Login v2, OCS, PROPFIND | Pertahankan | Akun dan izin baca | Kuota dapat tidak diketahui | PASS Phase B historis |
| Upload file, banyak file, folder, antrean | Ada | Missing | PUT, DAV Chunked Upload v2 | C1 | C di induk, W untuk replace | Pemilihan folder tergantung browser, batas proxy/kuota | NOT TESTED |
| Buat folder | Ada | Missing | MKCOL | C1 | K pada induk | Nama tunduk aturan server | NOT TESTED |
| Rename dan move | Ada | Missing | MOVE | C1 | N/V dan izin tujuan | Collision dan mount | NOT TESTED |
| Copy | Ada | Missing | COPY | C1 | G dan izin tujuan | Collision, storage backend | NOT TESTED |
| Download file dan ZIP folder | Ada bila diizinkan | Missing | GET, Accept application/zip | C1 | G dan kebijakan download | Plugin ZIP dan limit server | NOT TESTED |
| Delete | Ada | Missing | DELETE | C1 | D | Recovery bergantung Files Trashbin | NOT TESTED |
| Favorit | Ada | Partial, daftar tersedia | REPORT, PROPPATCH | C1 | Akses node | Metadata node dan dukungan DAV | PASS untuk daftar pada Phase B historis |
| Context menu dan detail | Ada | Partial, dialog metadata | PROPFIND | C1 aksi dasar, C2 panel | Izin per node | Properti opsional | PASS untuk metadata pada Phase B historis |
| Seleksi dan bulk | Ada | Missing | Operasi DAV per node/arsip | C2 | Sesuai tindakan | Hasil parsial | NOT TESTED |
| Search, filter dan sort | Ada | Partial, filter nama lokal | DAV SEARCH/OCS dan filter lokal | C2 | Akses node | Full-text memerlukan backend | NOT TESTED |
| Sharing and inventaris share | Ada bila files_sharing aktif | Partial, indikator root | OCS Share API dan sharees | C3 | R dan kebijakan share | Aplikasi dan capabilities aktual perlu dicek | NOT TESTED |
| Tags dan komentar | Ada bila didukung | Missing | DAV systemtags dan comments | C3 | Akses node dan kebijakan tag | Restricted tags dan aplikasi | NOT TESTED |
| Trash dan restore | Ada bila files_trashbin aktif | Missing | DAV trashbin | C3 | Akun pemilik | Retention dan collision | NOT TESTED |
| Versions | Ada bila files_versions aktif | Missing | DAV versions | C3 | Akses file dan hak restore | Retention dan backend | NOT TESTED |
| Preview dan aktivitas | Ada bila format/app mendukung | Partial, flag preview | DAV GET/Range, preview, Activity | C4 | Akses node | MIME, codec, viewer, aplikasi | NOT TESTED |
| Reminder dan notifications | Ada bila aplikasi aktif | Missing | Files Reminders, Notifications | C4 | Akses file/akun | Cron, timezone, versi API | NOT TESTED |
| Terbaru dan kategori | Ada | Partial, mtime root | Activity/DAV search | C4 | Akses node | Aplikasi dan metadata | NOT TESTED |
| Open locally | Bergantung desktop client | Missing | Integrasi native client | C4 | Akses file | Browser/PWA hanya dapat mengakses file sesuai izin platform | NOT TESTED |
| Konsistensi lintas client | Ada melalui Nextcloud | Partial, cache per sesi | Revalidation DAV/ETag | C5 | Kredensial dan jaringan tiap client | Sinkronisasi native milik client resmi | NOT TESTED |
| PWA dan UX | Tergantung platform | Partial, layout dan tema | Shell HTTPS | C5 | Origin tepercaya | Phase B belum mendaftarkan service worker | NOT TESTED |

Acuan perilaku dan tangkapan layar menggunakan dokumentasi antarmuka resmi. [Nextcloud Files](https://docs.nextcloud.com/server/stable/user_manual/en/files/access_webgui.html) · [Metode dan permission WebDAV](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/basic.html) · [Chunked Upload v2](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/chunking.html)

## Gerbang Phase C1

Perubahan dibatasi pada source kandidat untuk operasi inti, transfer dan UX yang diperlukan. Verifikasi dimulai dengan build, konfigurasi Compose dan pengujian kontrak, lalu integrasi kandidat pada clone terisolasi dengan dua akun uji, volume dan port berbeda serta backup terverifikasi. Deployment aktif memerlukan persetujuan dan pemeriksaan rencana recreation. Rollback memakai artefak Phase B serta konfigurasi routing sebelumnya. Lanjut ke C2 setelah operasi inti, cancel, batas upload dan otorisasi lulus pada Nextcloud aktual.

## Status kandidat C1

Upload biasa dan chunked, folder, rename, move, copy, delete, favorit serta download file dan ZIP telah dipetakan ke WebDAV. Uji integrasi Nextcloud aktual tetap **NOT TESTED**. Dialog tindakan dasar tersedia melalui tombol tiga titik dan klik kanan. Uji UI dan Android tetap **NOT TESTED**. Upload chunked dengan replace adalah **NOT SUPPORTED** di kandidat. C2 sampai C5 menunggu validasi C1. [Bukti dan runbook](FRONTEND_TESTING.md#phase-c1)

**File Saya** pada kandidat menampilkan pencarian nama di folder aktif, filter jenis/favorit, urutan nama natural serta pilihan tanggal/ukuran, dan aksi **Pilih hasil**. Detail menyediakan unduh jika metadata mengizinkan. Halaman koleksi berbagi masih menampilkan metadata root dan menyediakan tautan ke Nextcloud untuk pengelolaan share. Pratinjau isi, Trashbin dan pengelolaan share di Nexora masih tertunda. [Pengelolaan file](FILE_MANAGEMENT.md)

### Berkas Phase C1

| Area | Baru | Diperbarui |
| --- | --- | --- |
| Browser | `frontend/src/FileControls.tsx`, `FolderPicker.tsx`, `UploadManager.tsx`, `upload.ts` | `frontend/src/CloudApp.tsx`, `CloudFiles.tsx`, `account.ts`, `api.ts`, `styles.css`, `ui.tsx`, `frontend/tests/phase-b.spec.ts` |
| Gateway | `gateway/app/file_actions.py`, `downloads.py`, `uploads.py`, `gateway/tests/test_file_actions.py` | `gateway/app/api.py`, `config.py`, `dav.py`, `main.py`, `nextcloud.py`, `schemas.py` |
| Deployment | `compose/frontend-c1.yml`, `config/nginx/frontend-c1-tls.d/nextcloud.conf` | `.env.example`, `scripts/start-cloud.sh`, `scripts/backup/runtime.py` |
| Dokumentasi | `FEATURE_PARITY.md`, `FILE_MANAGEMENT.md`, `UPLOAD_MANAGER.md`, `FILE_SHARING.md`, `FILE_PREVIEW.md` | `API_REFERENCE.md`, `API_INTEGRATION.md`, `FRONTEND_TESTING.md`, `DESIGN_SYSTEM.md`, `SECURITY.md`, `TASKS.md`, `README.md` |

Skrip penerimaan clone `scripts/test-c1.py` memakai akun uji aktual dan membaca ulang file lewat WebDAV. Sesi sandbox ini belum dapat menjangkau clone. [Uji otomatis terhadap clone](FRONTEND_TESTING.md#uji-otomatis-terhadap-clone-aktual)

## Perluasan kandidat setelah C1

- **Pencarian** memakai WebDAV SEARCH untuk nama file dan folder, dengan maksimal 100 hasil dari root akun dan subfolder. Halaman **Terbaru** menampilkan hingga 100 file terakhir diubah. Pencarian lokal, filter, pengurutan, dan pilihan beberapa item tetap tersedia di folder aktif. [WebDAV Search](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/search.html)
- **Pratinjau dan versi** tersedia dari panel file. Daftar versi menyaring entri file aktif yang juga dilaporkan endpoint Nextcloud. [Pratinjau dan riwayat](FILE_PREVIEW.md)
- **Tempat sampah** menampilkan tanggal dihapus dan lokasi asal. Pemulihan melalui Nextcloud mengikuti aturan nama, lokasi asal, dan retensi server. [Nextcloud Trashbin](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/trashbin.html)
- **Berbagi** memakai inventaris OCS masuk dan keluar, dengan pembuatan share pengguna atau tautan, perubahan izin share pengguna, dan pencabutan akses. [Pengelolaan berbagi](FILE_SHARING.md)

Tag, komentar, aktivitas, notifikasi, pengingat, PDF dan media, pengeditan dokumen, serta integrasi aplikasi desktop masih tersedia melalui antarmuka atau klien Nextcloud sesuai aplikasi yang terpasang. [Hasil pengujian](FRONTEND_TESTING.md#kandidat-perluasan-fitur-files)
