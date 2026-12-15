# Manajemen sesi Nexora Cloud

| Kontrol | Implementasi Phase B |
| --- | --- |
| Penyimpanan | Dict proses FastAPI pada **satu worker** dengan maksimal 128 sesi aktif dan 64 transaksi tertunda. App password, token poll dan CSRF tersimpan di RAM. Browser menerima ID opak dengan entropi 256 bit. Store memakai hash SHA-256 sebagai indeks ID. |
| Cookie | Host-only dengan atribut `Secure`, `HttpOnly`, `SameSite=Lax`. Cookie sesi dibatasi ke `/nexora-cloud/api/v1/`; cookie transaksi ke `/nexora-cloud/api/v1/auth/`. |
| Siklus hidup | TTL sesi absolut delapan jam dan TTL transaksi 10 menit. Login menerbitkan ID baru. API menolak sesi yang kedaluwarsa. Reaper menghapus sesi habis dan mencoba revoke dalam kelompok kecil. Upstream 401 mengakhiri sesi lokal. |
| CSRF | Origin HTTPS harus sama dengan authority pada Host untuk setiap POST. Poll, pembatalan dan logout juga memerlukan `X-CSRF-Token` yang terikat pada cookie sesi atau transaksi. CORS lintas origin tidak disediakan. |
| Rate limit | Maksimal 40 inisiasi login per menit secara global dan delapan per peer gateway. Limit per peer dapat dipakai bersama pengguna LAN karena gateway melihat alamat Nginx. Maksimal satu poll aktif per transaksi, interval minimal tiga detik. |
| Isolasi | ID pengguna dan app password hanya berasal dari sesi server. Transport HTTPX membuang cookie upstream agar koneksi HTTP pool dapat digunakan tanpa mencampur akun. Query React dipisahkan memakai scope cache per sesi dan dibersihkan saat sesi berganti atau logout. |
| Data dan log | Respons API privat dan avatar memakai `Cache-Control: no-store`. Uvicorn berjalan tanpa access log. BFF mengembalikan kode error terstruktur dan menghindari pencatatan body serta header otorisasi. |

## Alasan memilih memori

SQLite memudahkan persistensi, tetapi diperlukan enkripsi app password dengan kunci dari secret terpisah, prosedur rotasi, serta backup dan pemulihan yang tidak menghidupkan sesi lama. Penyimpanan dalam RAM cukup untuk satu gateway keluarga pada Phase B. Restart, recreation, rebuild, dan penghentian proses mengakhiri semua sesi Nexora. App password pada Nextcloud dapat tetap aktif setelah crash, pemutusan jaringan saat logout, atau grant yang selesai setelah pembatalan. Pengguna bisa mencabutnya dari pengaturan Keamanan Nextcloud.

Evaluasi session storage terenkripsi bila ada kebutuhan nyata untuk persistensi atau lebih dari satu worker. Pertahankan namespace penyimpanan khusus aplikasi dan kebijakan autentikasi per akun. [Alur autentikasi](AUTHENTICATION.md)
