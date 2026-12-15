# Akses saat berpindah Wi-Fi

Gunakan `https://localhost:8443` untuk Nextcloud dan `https://localhost:8443/nexora-cloud/` untuk Nexora pada laptop Windows yang menjalankan Docker Desktop. HP memakai `https://<hostname-vpn>:8443` atau alamat yang sama dengan akhiran `/nexora-cloud/`, setelah VPN dan HTTPS dikonfigurasi. Laptop server harus menyala dan terhubung ke jaringan. Putusnya Wi-Fi dapat menghentikan transfer yang sedang berlangsung. Alamat layanan tetap sama setelah koneksi pulih.

## Jika `localhost:8443` tidak bisa dibuka

Jalankan pemeriksaan baca-saja berikut di PowerShell Windows pada laptop server. Perintah terakhir menguji HTTPS lewat IPv4 loopback dengan hostname `localhost` dan tetap memverifikasi sertifikat.

```powershell
docker ps -a --filter label=com.docker.compose.project=private-cloud --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
Test-NetConnection 127.0.0.1 -Port 8443 -InformationLevel Quiet
curl.exe --noproxy '*' --resolve localhost:8443:127.0.0.1 --max-time 5 -sS -o NUL -w '%{http_code}' https://localhost:8443/status.php
```

| Hasil | Pemeriksaan lanjutan |
| --- | --- |
| Nginx tidak aktif atau `8443` tidak tercantum di kolom `PORTS` | Periksa overlay HTTPS yang dipakai saat container dibuat. Jika deployment mengikat IP rumah dan laptop sedang di jaringan lain, siapkan konfigurasi loopback pada panduan ini. |
| Binding tercatat tetapi Nginx terus `Restarting` | Periksa pesan startup. Jika muncul `could not build map_hash`, pastikan konfigurasi Nginx yang dipasang memuat `map_hash_bucket_size 128` untuk hostname upstream internal. |
| Binding `127.0.0.1:8443->443/tcp` tercantum, tetapi uji TCP mengembalikan `False` | Periksa `Get-NetTCPConnection -State Listen -LocalPort 8443` di Windows dan status Docker Desktop. Binding di konfigurasi container menunjukkan port yang diminta, sedangkan uji TCP memeriksa listener yang bisa dijangkau. |
| TCP berhasil dan `curl.exe` melaporkan kesalahan sertifikat | Periksa trust CA mkcert dan SAN untuk `localhost`. [Panduan trust](LAN_ACCESS.md#trust-pada-perangkat-klien) |
| `/status.php` mengembalikan `200` | Jalankan perintah `curl.exe` yang sama untuk `/nexora-cloud/api/v1/server/status`. Jika endpoint itu gagal, periksa Nexora dan alamat upstream yang digunakan. Jika keduanya `200`, periksa browser atau pengaturan proxy Windows. |
| `/status.php` mengembalikan `502` atau `503` | Gateway dapat dijangkau. Periksa kesehatan Nextcloud dan konektivitas Nginx ke `app` di jaringan Compose sebelum menyesuaikan binding. |

Jika `8443` tidak diterbitkan dan `8080` tersedia, cek `http://localhost:8080/status.php` melalui browser. Respons JSON menunjukkan jalur HTTP lokal aktif. Redirect ke `https://localhost:8443` menunjukkan bahwa `8080` berfungsi sebagai pengarah ke HTTPS. Gunakan endpoint status saja untuk pemeriksaan HTTP.

Jika `curl.exe` mengembalikan `CRYPT_E_NO_REVOCATION_CHECK` untuk sertifikat mkcert lokal, ulangi dengan `--ssl-revoke-best-effort`. Pemeriksaan trust CA dan hostname tetap berlaku.

### Memulihkan port lokal Nginx

Pemeriksaan dari Windows menunjukkan Nginx `healthy` dengan `80/tcp, 443/tcp` dan uji TCP `8443` gagal. Kolom port tersebut menunjukkan port di dalam container. Untuk memulihkan akses dari Windows, publikasikan port melalui overlay HTTPS. Siapkan backup konfigurasi dan tinjau rencana sebelum membuat ulang Nginx. Jalankan dari root proyek di Ubuntu WSL yang terhubung ke Docker Desktop.

```bash
docker inspect --format '{{.Config.Image}} {{range .Mounts}}{{if eq .Destination "/etc/nginx/conf.d"}}{{.Source}}{{end}}{{end}}' private-cloud-nginx-1
stack=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml
    -f compose/nginx.yml -f compose/https.yml -f compose/frontend.yml -f compose/frontend-c1.yml)
"${stack[@]}" config --quiet &&
    "${stack[@]}" --dry-run up -d --no-deps --no-build --pull never nginx
```

Contoh memakai rute terakhir yang tercatat, `frontend-c1-tls.d`, dan image `nginx:1.30.9-alpine`. Jika metadata menunjukkan `frontend-tls.d`, hapus `-f compose/frontend-c1.yml` dari daftar. Jika image atau rutenya berbeda dari kedua konfigurasi itu, cocokkan definisi Compose dengan deployment sebelum melanjutkan. Catat overlay semula untuk rollback. Setelah persetujuan dan rencana hanya membuat ulang Nginx, jalankan perintah berikut dari sesi yang sama.

```bash
"${stack[@]}" up -d --no-deps --no-build --pull never --wait nginx
docker port private-cloud-nginx-1 443/tcp
```

Hasil yang diharapkan adalah `127.0.0.1:8443`. Uji `/status.php` dari Windows sebelum menguji `/nexora-cloud/api/v1/server/status`. Jika status Nextcloud berfungsi dan Nexora gagal, lanjutkan migrasi upstream Nexora ke DNS Docker sesuai rencana di bawah. Untuk rollback, gunakan overlay dan konfigurasi Nginx yang dicatat dengan image lokal yang sama, lalu periksa ulang rencananya sebelum membuat ulang Nginx.

Skrip [restore-loopback.sh](../scripts/restore-loopback.sh) memilih overlay Nexora dari mount aktif dan memeriksa kesamaan ID image Nginx. Jalankan `bash scripts/restore-loopback.sh` untuk melihat dry run. Setelah rencana diperiksa dan backup siap, jalankan kembali dengan `--apply` untuk menerapkan dan memeriksa binding serta sintaks Nginx.

## Hasil pemeriksaan

Konfigurasi LAN rumah mengikat HTTPS ke `192.168.0.160`. IP yang sama tercantum pada sertifikat dan dipakai `NEXORA_UPSTREAM` untuk menghubungi Nextcloud. Di Wi-Fi lain, IP rumah dapat hilang dari Windows sehingga binding lama berpotensi menggagalkan startup Nginx, dan Nexora kehilangan jalur backend yang dikonfigurasi. Firewall LAN sebelumnya membatasi akses ke subnet rumah pada profil Private. Kampus dapat mengisolasi perangkat sesama Wi-Fi. [Jaringan Docker Desktop](https://docs.docker.com/desktop/features/networking/networking-how-tos/) · [Konfigurasi LAN rumah](LAN_ACCESS.md)

Kandidat konfigurasi mempertahankan HTTPS di `127.0.0.1:8443` dan memberi Nexora jalur HTTPS internal melalui DNS Docker `nextcloud-gateway.private-cloud.invalid:8443`. Hostname opsional `PRIVATE_CLOUD_VPN_HOST` diterima oleh Nginx dan Nextcloud untuk koneksi VPN. Perangkat klien perlu mempercayai CA publik mkcert yang menandatangani sertifikat server. [Jaringan Docker Compose](https://docs.docker.com/compose/how-tos/networking/) · [Trust perangkat klien](LAN_ACCESS.md#trust-pada-perangkat-klien)

## Jalur VPN

- Untuk infrastruktur yang dikelola sendiri, sediakan endpoint WireGuard yang dapat dijangkau laptop dan HP dari jaringan masing-masing. Siapkan DNS privat yang memetakan hostname ke alamat VPN Windows serta penerusan TCP `8443` dari antarmuka VPN Windows ke `127.0.0.1:8443`. Batasi sumber ke peer yang diizinkan. Konfigurasi penerusan dan firewall bergantung pada topologi VPN yang tersedia. [WireGuard](https://www.wireguard.com/quickstart/)
- Jika layanan koordinasi eksternal disetujui, Tailscale Serve dapat meneruskan TCP `8443` dari jaringan privat perangkat ke loopback Windows. Laptop dan HP harus masuk ke tailnet. Pilih nama DNS lengkap laptop dari tailnet untuk `PRIVATE_CLOUD_VPN_HOST`, dan tinjau kebijakan akses agar hanya perangkat atau identitas yang dimaksud dapat menjangkau endpoint. Tailnet dapat memakai relay terenkripsi saat jalur langsung terhalang. [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) · [Jenis koneksi Tailscale](https://tailscale.com/docs/reference/connection-types)

## Persiapan dan rencana penerapan

1. Catat project, mount, binding port, overlay dan image yang sedang dipakai dengan keluaran terpilih. Siapkan backup yang dapat dipulihkan, termasuk `.env` dan pasangan TLS, serta verifikasi restore pada proyek terpisah sesuai [panduan recovery](DISASTER_RECOVERY.md). Jalankan dari direktori proyek di Ubuntu WSL.
2. Gunakan kembali CA mkcert yang ada. Buat ulang sertifikat dengan SAN untuk `localhost`, `127.0.0.1` dan DNS internal Docker melalui `bash scripts/generate-cert.sh --loopback-only --replace`. Bila VPN sudah disiapkan, tambahkan `--vpn-host=<hostname-vpn>` pada perintah yang sama dengan mengganti placeholder dengan nama DNS aktual. Skrip menyimpan pasangan sebelumnya di `secrets/tls/previous.*`. Pertahankan izin privat pada `.env`, kunci, dan backup.
3. Perbarui konfigurasi lokal `.env` dengan editor. Isi `PRIVATE_CLOUD_VPN_HOST` dan tambahkan `https://<hostname-vpn>:8443` ke `NEXORA_ORIGINS` bila jalur VPN sudah disiapkan. Tampilan lokal tetap memiliki origin berikut.

   ```dotenv
   NEXORA_UPSTREAM=https://nextcloud-gateway.private-cloud.invalid:8443
   NEXORA_ORIGINS=https://localhost:8443,https://127.0.0.1:8443
   ```

4. Hapus `-f compose/lan.yml` dari perintah deployment agar Nginx memakai loopback. Contoh ini mengikuti Nexora Phase C1. Cocokkan overlay Nexora dengan runtime sebelum menerapkan. Periksa dry run untuk recreation, publikasi port, jaringan, dan volume. Setelah persetujuan perubahan runtime, targetkan hanya layanan yang dikonfigurasi ulang dengan image lokal yang sama.

   ```bash
   stack=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml
       -f compose/nginx.yml -f compose/https.yml -f compose/frontend.yml -f compose/frontend-c1.yml)
   "${stack[@]}" config --quiet
   "${stack[@]}" --dry-run up -d --no-deps --no-build --pull never app cron nginx nexora
   # Jalankan setelah rencana sesuai dan backup siap.
   "${stack[@]}" up -d --no-deps --no-build --pull never --wait app cron nginx nexora
   "${stack[@]}" ps --all
   "${stack[@]}" exec -T nginx nginx -t
   ```

5. Jika Tailscale dipilih dan akses lokal sudah lulus, periksa konfigurasi Serve di PowerShell Windows. Pastikan port pilihan tersedia untuk layanan ini sebelum menambah penerusan.

   ```powershell
   tailscale serve status
   tailscale serve --bg --tcp=8443 tcp://127.0.0.1:8443
   tailscale serve status
   ```

## Verifikasi dan pemulihan

1. Dari Windows, buka `/status.php` dan `/nexora-cloud/api/v1/server/status` pada `https://localhost:8443`. Pastikan Nextcloud terpasang, tidak dalam maintenance, dan Nexora dapat menghubunginya. Uji login, buka file lama, unggah dan unduh file uji. Ulangi dari Windows sesudah pindah Wi-Fi.
2. Saat VPN tersedia dan CA publik dipercaya HP, buka kedua endpoint dengan hostname VPN. Uji dari Wi-Fi yang sama lalu dari data seluler ketika laptop tersambung ke Wi-Fi berbeda. Periksa redirect serta login Nexora, dan coba Nextcloud Android jika dipakai. Verifikasi HTTPS hanya diterbitkan Docker di loopback serta endpoint VPN tidak dapat dijangkau dari perangkat di luar kebijakan akses.
3. Untuk menonaktifkan akses HP lewat Tailscale sambil mempertahankan akses Windows, jalankan `tailscale serve --tcp=8443 off` pada Windows. Jika memakai VPN sendiri, nonaktifkan aturan penerusan khusus proyek.
4. Untuk memulihkan konfigurasi rumah, pulihkan versi konfigurasi, `.env`, dan pasangan sertifikat yang dicatat, lalu kembalikan overlay LAN dalam urutan asal. Pastikan IP rumah kembali tersedia sebelum menjalankan rencana lama. Validasi Compose dan periksa dry run sebelum recreation.

Validasi kandidat `docker compose config --quiet` lulus untuk konfigurasi LAN, loopback, dan loopback dengan hostname VPN. Pengujian kandidat mencakup pembuatan sertifikat memakai CA sementara, validasi hostname pada map TLS, dan pemilihan overlay saat startup dengan Docker tiruan.

## Pemulihan loopback 14 Desember 2026

Docker sudah mencatat binding `127.0.0.1:8443`, tetapi Nginx terus restart karena ukuran bucket hash bawaan terlalu kecil untuk hostname upstream internal. HTTPS dari Windows gagal tersambung. Nginx memakai `map_hash_bucket_size 128` setelah pemulihan. Nexora memakai `https://nextcloud-gateway.private-cloud.invalid:8443` melalui jaringan Compose, dengan sertifikat dari CA mkcert yang sama dan SAN untuk DNS internal, `localhost`, serta `127.0.0.1`.

- Arsip konfigurasi sebelum penerapan tersimpan di `backups/roaming-loopback.Ww8WfBfH/config-before.tar` dengan checksum SHA-256. Arsip berisi konfigurasi, `.env`, dan pasangan TLS. Konfigurasi diekstrak dan diuji pada proyek terpisah di port loopback `18443` dengan backend status tiruan. Uji ini hanya memulihkan konfigurasi gateway dan tidak memerlukan mount volume data produksi.
- Validasi Compose dan dry run lulus. Compose membuat ulang Nginx serta Nexora saja dengan image yang sama. Keduanya `healthy`, dan `nginx -t` lulus. Pemeriksaan sebelum dan sesudah mengonfirmasi container aplikasi, Cron, Redis, dan MariaDB, jaringan, serta volume data tetap sama. Docker menerbitkan HTTPS di `127.0.0.1:8443` dan redirect HTTP di `127.0.0.1:8080`.
- Dari Windows, kedua alamat loopback memberi HTTP 200 pada endpoint status Nextcloud dan Nexora. Nextcloud 35.0.4 terpasang, di luar mode pemeliharaan, dan tidak memerlukan upgrade database. Nexora melaporkan `available=true`. Halaman login Nextcloud, halaman Nexora, serta aset JavaScript dan CSS merespons HTTP 200. WebDAV mengembalikan HTTP 401 tanpa sesi. Login Flow v2 Nexora berhasil dimulai, mengarahkan ke halaman login Nextcloud melalui loopback, lalu dibatalkan. Pengujian memakai `curl.exe` dengan verifikasi trust CA dan hostname, tanpa masuk ke akun. Operasi file, restore data penuh, VPN, dan perpindahan Wi-Fi belum diuji. URL CLI Nextcloud masih memakai konfigurasi LAN yang lama.

Untuk rollback, verifikasi checksum dan ekstrak arsip ke staging privat. Pulihkan hanya file yang terkait dengan kegagalan, pertahankan izin `600` untuk `.env` dan kunci, lalu tinjau dry run sebelum membuat ulang gateway dengan image lokal yang sama. Konfigurasi lengkap sebelum pemulihan memuat ukuran hash yang menyebabkan Nginx gagal start dan upstream Nexora yang bergantung pada IP Wi-Fi rumah. Mengembalikan kedua nilai tersebut akan mengembalikan kondisi awal gangguan.
