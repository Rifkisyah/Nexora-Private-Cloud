# Keamanan infrastruktur

Kandidat Task 05C+ menerbitkan TCP hanya pada IPv4 adapter Windows yang disetujui. Nginx tetap menerima koneksi dari loopback Docker. Relay membuka koneksi TCP baru, sehingga aplikasi dapat melihat alamat peer relay atau Docker sebagai sumber bersama. Nginx membentuk sendiri forwarded headers dari koneksi yang diterimanya. Batas koneksi pada relay membantu membatasi satu peer. Dampak pada rate limit dan proteksi brute-force Nextcloud harus diuji di clone dan pada perangkat yang disetujui. [Kebijakan jaringan](DYNAMIC_NETWORK.md) · [Matriks keamanan](TESTING.md#matriks-penerimaan-task-05c)

## Kontrol jaringan Task 02

- Nextcloud memublikasikan `127.0.0.1:8080` ke port `80/tcp` untuk akses lokal. MariaDB melayani `3306/tcp` di `cloud_backend` internal tanpa publikasi port host.
- Nextcloud mengakses `db` melalui Docker DNS. Anggota yang hanya berada di `cloud_frontend` tidak memiliki jalur langsung ke MariaDB. Verifikasi dari container diagnostik sementara tercatat di [hasil pengujian](TESTING.md).
- Konfigurasi layanan menggunakan bridge Docker tanpa network mode host atau privileged. Subnet dialokasikan Docker dan layanan menggunakan nama DNS internal. [Driver bridge Docker](https://docs.docker.com/engine/network/drivers/bridge/) · [Publikasi port Docker](https://docs.docker.com/engine/network/port-publishing/)

## Akses administratif dan batas kontrol

- Pertahankan izin `600` untuk `.env`, abaikan file itu di Git, dan saring pemeriksaan Compose, Docker, serta log sebelum membagikan hasil. Akses Docker daemon harus dibatasi karena dapat membuka metadata kredensial dan memberi akses administratif pada jaringan serta volume. [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/)
- Layanan masih menggunakan HTTP pada loopback. Segmentasi ini tidak memberi enkripsi, melindungi dari administrator Docker, atau membatasi akses database dari Nextcloud yang sah. Lihat [batas isolasi jaringan](NETWORKING.md#batas-isolasi-pada-satu-host).

## Rancangan kontrol Task 03

Batasi Redis dan Cron ke `cloud_backend`, tanpa published port, privileged mode, atau Docker socket. Gunakan Compose secret Redis yang terpisah dari kredensial MariaDB. Uji penolakan `PING` Redis tanpa autentikasi dan penolakan koneksi dari frontend-only. Simpan salinan konfigurasi Nextcloud dengan izin terbatas di luar folder konfigurasi aktif. [Autentikasi dan prosedur rollback](CACHING.md)

## Kontrol gateway Task 04

- Overlay memublikasikan hanya port loopback Nginx dan membatasi Nginx ke frontend. Gateway menolak Host di luar `localhost:8080` dan mengganti forwarded IP dengan alamat peer yang benar-benar terlihat dari Nginx.
- Nextcloud mempercayai tepat satu IP untuk alias Docker khusus gateway. Jika alias hilang atau ambigu, daftar trusted proxy menjadi kosong. Pertahankan alias unik dan jangan hubungkan container yang tidak dipercaya ke frontend.
- Access log ringkas tidak memuat path, query, Authorization, atau cookie. Error log tetap ditinjau secara privat karena diagnostik Nginx dapat menampilkan URI. [Konfigurasi, logging, dan pengujian](REVERSE_PROXY.md)

## Penguatan Task 05

- Overlay TLS hanya mengaktifkan TLS 1.2 dan TLS 1.3, menonaktifkan session tickets, dan menyiapkan `no-new-privileges` untuk Nginx. Dampak pada image, privilege drop, healthcheck, dan upload masih memerlukan uji runtime. Pertahankan lifecycle root awal image resmi dan filesystem yang dapat ditulis di lokasi runtime yang diperlukan. Pengurangan capabilities dan filesystem root read-only seluruh service belum diterapkan karena kebutuhan startup Apache, MariaDB, Redis, dan Cron belum diuji dengan pembatasan tersebut.
- Audit respons login HTTP menemukan masing-masing satu CSP, `X-Content-Type-Options`, `X-Frame-Options`, dan `Referrer-Policy`. HSTS serta `Permissions-Policy` tidak terdeteksi. Overlay meneruskan header Nextcloud tanpa duplikasi. Tunda HSTS sampai chain dan trust teruji. Evaluasi pada hostname khusus karena HSTS berlaku per hostname dan dapat mengganggu rollback HTTP pada skema dua port ini. Jika diperlukan, mulai dengan durasi pendek tanpa `includeSubDomains` atau preload. [Konfigurasi HTTPS](HTTPS.md)
- Cookie login sampel HTTP memiliki `HttpOnly` dan `SameSite`; `Secure` perlu diuji setelah Nextcloud mengenali HTTPS. Audit menemukan proteksi brute force, aplikasi kebijakan password, dan penyedia TOTP aktif. TOTP yang tersedia belum membuktikan setiap akun menggunakannya. Untuk pengguna yang memilih TOTP, siapkan recovery codes dan gunakan app password per klien WebDAV atau desktop bila diperlukan. [2FA Nextcloud](https://docs.nextcloud.com/server/stable/user_manual/en/user_2fa.html)
- Tidak ditemukan file `.env` pada histori Git yang tersedia. Pemeriksaan 200 baris log terakhir per container tidak mencocokkan nilai kredensial database atau Redis yang diperiksa. Hasil ini terbatas pada log yang disampel. Simpan root CA private key di luar repositori dan jangan mount CA key ke service mana pun. [Penyimpanan sertifikat dan key](HTTPS.md#ca-dan-sertifikat-server)

## Keamanan backup Task 06

Repository Restic berada di luar proyek dan memakai password terpisah dengan izin `600`. Sumber data dibaca dari volume read-only. Tar dan dump sementara disimpan dengan izin privat, dihapus oleh trap setelah proses, dan perlu ditangani manual bila host terhenti paksa. CA private key dan password Restic tidak menjadi sumber snapshot. Lingkungan recovery hanya menggunakan image yang cocok dan jaringan internal tanpa Docker socket atau port host. [Keamanan repository dan staging](BACKUP.md)

## Nexora Cloud Phase B

Gateway baru memakai Login Flow v2, cookie sesi opak, pembatasan jaringan dan origin, serta pintu API yang spesifik per operasi. Browser menerima profil akun sendiri dan metadata dari izin Nextcloud. BFF menjaga app password serta token poll dalam memori satu proses. HTTPX memakai validasi rantai CA dan nama host, origin Nextcloud tetap, dan tidak meneruskan cookie upstream ke akun lain.

Peninjauan tahap ini mencakup cookie Secure dan HttpOnly, CSRF, kedaluwarsa serta pencabutan sesi, pemisahan dua akun, dan pembatasan path DAV. Pertahankan gateway di balik Nginx HTTPS dan alokasikan CA publik yang tepat untuk koneksi upstream. Aplikasi resmi masih memakai autentikasi Nextcloud pada rute semula. [Alur autentikasi](AUTHENTICATION.md) · [Kontrol sesi](SESSION_MANAGEMENT.md)

## Mutasi dan transfer Nexora C1

Mutasi memerlukan sesi, Origin HTTPS yang disetujui, dan CSRF. Gateway menolak root sebagai target operasi item, segmen traversal, karakter kontrol dan tujuan absolut. Kredensial dan ID akun diambil dari sesi, sehingga parameter URL tidak dapat memilih akun atau origin lain. Permission diperiksa dari metadata DAV dan Nextcloud melakukan otorisasi atas request akhir. Upload baru memakai `If-None-Match: *` atau `Overwrite: F`. Replace kecil membutuhkan ETag kuat dan `If-Match`. Path collection upload dibentuk oleh server dari ID akun dan UUID. Saat dibatalkan, gateway hanya mencoba menghapus collection tersebut.

Unduhan memakai lampiran dengan `nosniff` dan CSP sandbox. Respons API privat menggunakan `Cache-Control: no-store`. Akses Nginx dan gateway mempertahankan format log yang tidak memuat cookie atau Authorization. Uji kontrak berjalan menggunakan kredensial sintetis. Otorisasi aktual antara dua akun serta regresi backup dan proxy masih memerlukan uji clone. [Hasil pengujian](FRONTEND_TESTING.md#phase-c1)

Kandidat C1 membatasi laju mutasi metadata per sesi dan paralelisme di proses gateway. MOVE, COPY dan DELETE meneruskan syarat ETag sumber kuat jika tersedia. [Matriks izin, validasi path dan batas mutasi](FILE_SECURITY.md)
