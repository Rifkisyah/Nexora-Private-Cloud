# Integrasi API Nextcloud

Phase B memakai FastAPI, Pydantic, HTTPX async dan defusedxml. Gateway menjalankan adapter Login Flow, OCS, status dan WebDAV pada Nextcloud 35.0.4. Kredensial user berasal dari sesi yang diverifikasi dan masing-masing panggilan memakai origin HTTPS tetap.

| Area | Implementasi |
| --- | --- |
| Login | `POST /index.php/login/v2`, polling melalui endpoint resmi, dan revoke app password melalui OCS. [Alur autentikasi](AUTHENTICATION.md) |
| OCS | `GET /ocs/v2.php/cloud/user` dengan `OCS-APIRequest: true`, JSON, serta validasi `ocs.meta.status` dan `statuscode`. Profil hanya mengirim data pengguna saat ini. [OCS Nextcloud](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/OCS/ocs-api-overview.html) |
| Folder dan detail | DAV `PROPFIND` Depth 1 atau 0 sesuai kebutuhan. Parser menerima Multi-Status, memilih propstat sukses, memeriksa namespace, dan membatasi hasil ke root ID kanonis. Metadata yang hilang tetap opsional. [WebDAV Nextcloud](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/basic.html) |
| Favorit | DAV `REPORT` dengan `oc:filter-files` saat membuka halaman Favorit. Dasbor menampilkan favorit dari metadata root yang sudah tersedia. [WebDAV Nextcloud](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/basic.html#favorites) |
| Kuota | DAV root Depth 0. `-1` berarti uncomputed, `-2` unknown, `-3` unlimited. Kuota terbatas memperoleh total dari jumlah terpakai dan tersedia bila kedua field ada. Kapasitas disk host tidak dipakai. |
| Terbaru dan berbagi | Daftar perubahan terbaru berdasarkan mtime file tingkat root. Tampilan berbagi menggunakan metadata sharing pada root. Semantik ini tidak mencakup riwayat aktivitas atau inventaris share seluruh akun. |
| Status dan avatar | `/status.php` untuk kesiapan server, dan avatar milik user berdasarkan ID kanonis. |

Transport menjaga koneksi persisten, menolak redirect dan memvalidasi rantai CA serta nama host upstream. GET dapat mencoba kembali satu kali pada kegagalan koneksi. Polling, revoke, PROPFIND dan REPORT tidak diulang otomatis pada tingkat transport. Masing-masing upaya mempunyai deadline; pembacaan respons JSON/XML dibatasi. Batas DAV 8 MiB memerlukan strategi pagination atau listing incremental untuk folder yang melebihi kapasitas itu.

Rute Phase B menyediakan metadata dan status aktual. Unduh atau pratinjau isi file, operasi tulis, permission management dan pemulihan sampah ditangani pada fase berikutnya. [Referensi API](API_REFERENCE.md)

## Operasi Phase C1

`FileActions`, `Uploads` dan `Downloads` memakai kredensial sesi dan root WebDAV berdasarkan ID kanonis OCS. Service membentuk URL tujuan dari origin tetap dan path relatif tervalidasi. Mutasi memetakan ke MKCOL, MOVE, COPY, DELETE, PROPPATCH dan PUT. Download membuka GET sebagai stream dengan range opsional. Daftar, favorit dan kuota mempertahankan integrasi sebelumnya. [Pengelolaan file](FILE_MANAGEMENT.md) · [Arsitektur upload](UPLOAD_MANAGER.md) · [Referensi API](API_REFERENCE.md)

MOVE/COPY dengan `Overwrite: F` memeriksa ulang sumber saat ada syarat versi dan memeriksa keberadaan tujuan setelah 412. Klien kemudian dapat membedakan versi sumber yang berubah dari bentrok nama tujuan. Operasi massal diorkestrasi oleh frontend sebagai permintaan per item sehingga izin dan hasil diperiksa untuk masing-masing item. [Keamanan operasi file](FILE_SECURITY.md)
