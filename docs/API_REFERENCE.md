# Referensi API Phase B

Seluruh endpoint eksternal Nexora berawal dari `/nexora-cloud/api/v1` pada origin HTTPS gateway. Rute respons privat memakai `Cache-Control: no-store`. POST autentikasi Phase B memakai Origin HTTPS yang sama dan cookie flow atau sesi sesuai rute, tanpa body JSON.

| Route | Sesi | Respons |
| --- | --- | --- |
| `POST /auth/login/start` | Belum masuk | `login_url`, `csrf_token` transaksi, `expires_in`, `poll_after`, dan cookie flow. |
| `POST /auth/login/poll` | Cookie flow + CSRF | `state` berupa `pending`, `authorized`, `cancelled`, atau `expired`. `session` dan cookie baru saat authorized. |
| `POST /auth/login/cancel` | Cookie flow + CSRF bila flow masih ada | Status `cancelled` dan hapus cookie flow. |
| `GET /auth/me` | Cookie sesi | `user` (ID, nama, email sendiri dan status bila diberikan), `csrf_token` sesi dan `cache_scope` opak. |
| `GET /auth/avatar` | Cookie sesi | Avatar akun yang sama dalam format PNG, JPEG, atau WebP, atau HTTP 404 bila tidak tersedia. |
| `POST /auth/logout` | Cookie sesi + CSRF | `revoked` menunjukkan hasil pencabutan atau bahwa kredensial sudah tidak valid. Sesi lokal dihapus pada kedua hasil revoke. |
| `GET /files?path=` | Cookie sesi | Path relatif dan metadata anak langsung folder. Path kosong berarti root pengguna. |
| `GET /files/metadata?path=` | Cookie sesi | Metadata satu node. |
| `GET /favorites` | Cookie sesi | Metadata file dan folder dari DAV REPORT favorit. HTTP 501 bila metode ini tidak didukung upstream. |
| `GET /storage/quota` | Cookie sesi | `state`, `used`, `available`, `total`, `percentage`. Nilai yang belum diketahui berbentuk `null`. |
| `GET /dashboard` | Cookie sesi | Kuota akun, jumlah anak root, paling banyak empat favorit root dan delapan file root yang terakhir dimodifikasi. |
| `GET /server/status` | Publik | `available` dan `version`, jika dapat dibaca. Status ini hanya menggambarkan kesiapan server. |

Metadata dapat mencakup ID, nama, path relatif, jenis folder, size, MIME, mtime, ETag, izin DAV, favorit, nama tampilan pemilik, preview availability dan indikasi sharing. Propstat yang gagal menghasilkan field yang tidak tersedia. Path diproses per segmen dan Nextcloud tetap memutuskan akses. Isi file dan gambar pratinjau file berada di luar Phase B.

BFF mengembalikan error `{"error":{"code":"session_invalid"}}` untuk sesi tidak berlaku. Kode lain meliputi `origin_not_allowed` dan `csrf_invalid` (403), `file_not_found` (404), `invalid_file_path` (400), `poll_rate_limited` (429, dengan `Retry-After`), `ocs_response_invalid` (502), `server_unavailable` (503), dan `upstream_timeout` (504). Endpoint internal container `/healthz` memeriksa proses FastAPI. [Integrasi Nextcloud](API_INTEGRATION.md)

## Tambahan Phase C1

Semua rute ditulis relatif terhadap `/nexora-cloud/api/v1`. Rute baca memerlukan cookie sesi. Rute tulis juga memerlukan Origin HTTPS yang sama dan `X-CSRF-Token`. Respons mutasi sukses adalah `{"ok": true}`. `GET /files` juga mengembalikan metadata `folder` untuk path yang dilihat.

| Rute | Input | Respons |
| --- | --- | --- |
| `POST /files/mkdir` | JSON `path`, opsi boolean `ensure` untuk parent folder upload | Sukses bila dibuat atau folder sudah ada pada mode ensure. |
| `POST /files/transfer` | JSON `path`, `destination`, `operation` berupa `move` atau `copy`, dan `source_etag` opsional | Rename memakai MOVE di induk yang sama. MOVE dan COPY memakai `Overwrite: F`. |
| `POST /files/delete` | JSON `path` dan `source_etag` opsional | Delete WebDAV biasa. Path root ditolak. |
| `POST /files/favorite` | JSON `path`, boolean `favorite` | Status properti DAV telah dikonfirmasi. |
| `GET /files/download?path=` | Path file atau folder, `Range` satu interval untuk file | Lampiran stream dari Nextcloud. ZIP untuk folder jika didukung. |
| `GET /uploads/limits` | Sesi pengguna | `max_bytes`, `threshold_bytes`, `chunking`. |
| `PUT /uploads/file?path=` | Body mentah dengan `Content-Length`, `If-Match` opsional untuk replace PUT biasa | Sukses setelah penyimpanan final. |

HTTP 412 memakai `source_changed` jika ETag sumber sudah berubah, `destination_conflict` jika 412 dari MOVE atau COPY diikuti konfirmasi bahwa tujuan sudah ada, dan `file_conflict` untuk bentrok lain. `source_etag` harus berupa ETag kuat atau dihilangkan. Operasi massal menggunakan rute yang sama untuk setiap item, dengan hasil terpisah.

Status lain mencakup 401 (`session_invalid`), 403 (`file_forbidden`, `csrf_invalid`), 409 (`destination_unavailable`), 411 (`upload_length_required`), 413 (`upload_too_large`), 423 (`file_locked`), 429 (`transfer_busy`, `file_rate_limited`), 501 (kemampuan khusus tidak tersedia), 504 (`upstream_timeout`) dan 507 (`storage_insufficient`). Nginx dapat mengembalikan 413 sebelum request tiba di gateway. Gunakan rute kanonis untuk C1.

## Pencarian, riwayat, dan berbagi

Rute berikut memakai sesi akun yang sama dengan API file. Semua perubahan memakai header `Origin` dan `X-CSRF-Token` serta pembatas tindakan file. Rute publik Nexora tetap berada di bawah `/nexora-cloud/api/v1`.

| Metode dan rute | Parameter atau isi | Hasil |
| --- | --- | --- |
| `GET /files/search` | `q` antara 2 dan 120 karakter | Hingga 100 file atau folder berdasarkan nama di seluruh direktori akun |
| `GET /files/recent` | — | Hingga 100 file berdasarkan waktu perubahan |
| `GET /files/preview` | `path` | Gambar raster atau JSON berisi teks. Izin unduh dan batas ukuran tetap berlaku |
| `GET /files/versions` | `path` | Versi historis yang tersedia |
| `GET /files/versions/download` | `path`, `version` | Unduhan versi sesuai izin |
| `POST /files/versions/restore` | `path`, `version` | Pemulihan versi ke file aktif |
| `GET /trash` | — | File dan folder yang dapat dipulihkan oleh akun tersebut |
| `POST /trash/restore` | `id` dari daftar sampah | Pemulihan melalui Nextcloud |
| `GET /shares` | Opsional `incoming=true` atau `path` | Inventaris share akun |
| `POST /shares/create` | `path`, `kind`; `recipient` dan `writable` untuk pengguna, `password` opsional untuk tautan | Share baru sesuai kebijakan Nextcloud |
| `POST /shares/update` | `id`, `writable` | Perubahan izin share pengguna |
| `POST /shares/revoke` | `id` | Pencabutan share yang dikelola akun tersebut |

Sesi gateway meneruskan autentikasi per akun ke Nextcloud. Rute riwayat mengambil ID file dari metadata akun dan rute berbagi memeriksa kepemilikan share sebelum mengubah akses. Tautan publik dikembalikan sebagai path relatif dari token Nextcloud.
