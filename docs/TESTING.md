# Pengujian Task 02

## Hasil

| Pemeriksaan | Status | Bukti |
| --- | --- | --- |
| Validasi Compose dan perbandingan dengan Git | PASS | `docker compose config --quiet` lulus. Hanya bagian jaringan yang berubah. |
| Pemeriksaan image lokal, mount, port, dan DB host sebelum deployment | PASS | Lihat [baseline Task 02](NETWORKING.md#baseline-sebelum-task-02). |
| Backup dan uji restore terisolasi | PASS | Arsip dan dump dipulihkan ke volume sementara. File hasil ekstraksi cocok, dan Nextcloud uji dapat membaca database hasil restore. |
| Kedua layanan berjalan dan MariaDB healthy setelah deployment | PASS | Nextcloud merespons `/status.php` dan MariaDB healthy. |
| Log startup tanpa error kritis terdeteksi | PASS | Pemeriksaan pola error pada log startup tidak menemukan kecocokan. |
| Bridge tersedia, backend internal, keanggotaan benar | PASS | Kedua bridge aktif. Nextcloud terhubung ke keduanya dan MariaDB hanya ke backend. Bridge lama kosong. |
| Nextcloud → DNS `db`, TCP `3306`, dan akses database | PASS | DNS cocok dengan IP backend MariaDB. Koneksi TCP dan pembacaan database melalui OCC lulus. |
| Container frontend → MariaDB via hostname dan IP backend terblokir | PASS | Akses kontrol ke `app:80` lulus. DNS dan TCP ke database dari frontend gagal sesuai target. |
| Gateway default Nextcloud melalui frontend | PASS | Gateway default cocok dengan gateway frontend. |
| Binding Nextcloud tetap loopback dan MariaDB tanpa published port | PASS | Binding Nextcloud `127.0.0.1:8080` dan MariaDB tanpa port host. |
| Kedua image dan volume baseline digunakan kembali, instalasi lama tersedia | PASS | Image ID, waktu pembuatan volume, nama dan mount cocok dengan baseline. Nextcloud melaporkan instalasi lamanya siap. |
| Browser Windows untuk login, file lama, dan sharing | NOT TESTED | Verifikasi pengguna. |

## Prosedur setelah deployment

Jalankan pemeriksaan dari Ubuntu WSL pada proyek yang sama. Cocokkan image, volume, dan port dengan [baseline](NETWORKING.md). Periksa log sejak deployment secara lokal dan bagikan hanya kesimpulan yang sudah disensor. Status `running` Nextcloud perlu dilengkapi pemeriksaan HTTP.

```bash
docker compose -p private-cloud ps --all
docker network inspect --format '{{.Name}} driver={{.Driver}} internal={{.Internal}} members={{range .Containers}}{{.Name}} {{end}}' \
  private-cloud_cloud_frontend private-cloud_cloud_backend
docker inspect --format '{{.Name}} {{.Image}} {{json .NetworkSettings.Ports}} {{range .Mounts}}{{.Name}}:{{.Destination}} {{end}}' \
  cloud-nextcloud cloud-database
curl --noproxy '*' --fail --silent --show-error --max-time 5 http://127.0.0.1:8080/status.php
docker exec --user www-data cloud-nextcloud php occ config:system:get dbhost
docker exec --user www-data cloud-nextcloud php occ app:list --output=json >/dev/null
docker exec cloud-nextcloud php -r '$h = "db"; $ip = gethostbyname($h); if ($ip === $h) exit(1); $s = @fsockopen($ip, 3306, $errno, $error, 3); exit($s ? 0 : 1);'
```

Untuk pengujian negatif, gunakan image Nextcloud lokal dengan entrypoint `php` dan tanpa memasang volume maupun kredensial produksi. Uji positif ke `app:80` memastikan container diagnostik benar-benar berada di frontend. Pembanding TCP dari Nextcloud ke IP database harus lulus sebelum hasil negatif dinyatakan PASS. [Jaringan Compose](https://docs.docker.com/compose/how-tos/networking/)

```bash
db_ip=$(docker inspect --format '{{(index .NetworkSettings.Networks "private-cloud_cloud_backend").IPAddress}}' cloud-database)
test -n "$db_ip" && docker run --rm --pull never --read-only \
  --network private-cloud_cloud_frontend --entrypoint php nextcloud:apache \
  -r '$ip = $argv[1]; if (!filter_var($ip, FILTER_VALIDATE_IP) || !@fsockopen("app", 80, $e, $s, 3)) exit(2); $dns = gethostbyname("db") === "db"; $name = !@fsockopen("db", 3306, $e, $s, 3); $address = !@fsockopen($ip, 3306, $e, $s, 3); printf("DNS blocked=%d, hostname TCP blocked=%d, IP TCP blocked=%d\n", $dns, $name, $address); exit($dns && $name && $address ? 0 : 1);' -- "$db_ip"
```

## Verifikasi browser oleh pengguna

1. Buka `http://localhost:8080` dari Windows dan login dengan akun yang sudah ada.
2. Buka dan unduh salah satu file yang sudah diunggah sebelum Task 02.
3. Buka share yang sudah ada dengan akun penerima. Konfirmasi akses ditolak untuk akun yang berada di luar share.
4. Catat hasil login, file lama, dan sharing tanpa menyertakan kredensial atau nama file sensitif.

## Baseline Task 03

Audit pada 12 Desember 2026 memverifikasi proyek Compose `private-cloud`, Nextcloud `35.0.4`, MariaDB `11.4.14`, dan image ID serta mount yang sama dengan [baseline Task 02](NETWORKING.md#baseline-sebelum-task-02). Kedua tag lokal cocok dengan image aktif. Compose tervalidasi dengan file Task 02. Git masih memiliki `docker-compose.yml` yang dimodifikasi oleh Task 02 pada `HEAD` `d645723` dan dokumentasi sebelumnya belum dilacak.

| Pemeriksaan | Status | Hasil |
| --- | --- | --- |
| Segmentasi live sebagai prasyarat Task 03 | FAIL | Kedua layanan hanya memakai `private-cloud_default`, `internal=false`. `cloud_backend` belum tersedia. |
| Nextcloud dan MariaDB aktif | PASS | Nextcloud melaporkan instalasi siap dan tidak memerlukan upgrade DB. MariaDB healthy. Restart count keduanya `0`. |
| Port, mode container, dan kedua volume | PASS | Loopback `127.0.0.1:8080`, MariaDB tanpa published port, mode bridge, tanpa privileged, nama dan mount volume sama. |
| Cache dan locking efektif | PASS | Local cache `\OC\Memcache\APCu`. Cache distributed dan provider locking tidak dikonfigurasi. `filelocking.enabled` memakai default Nextcloud yang aktif. |
| Redis dan APCu pada PHP CLI | PASS | PHP `8.5.13`, phpredis `6.3.0`, APCu `5.1.28`, dan APCu CLI aktif. Tidak ada endpoint atau autentikasi Redis yang dikonfigurasi pada Nextcloud. |
| Baseline sesi PHP | PASS | CLI memakai `files`, path default, dan `redis-session.ini` tidak ditemukan. Verifikasi sesi dari browser tetap diperlukan. |
| Baseline background jobs | PASS | Mode tidak tersimpan saat audit, dengan default AJAX Nextcloud. `lastcron` tercatat sebagai `1797056624`. Cron aktif di dalam `app` tidak terdeteksi. Image memiliki `/cron.sh` dan jadwal lima menit untuk `www-data`. |
| Baseline resource | PASS | Nextcloud `0,01%`, `345 MiB`. MariaDB `0,02%`, `160,3 MiB`. Limit lingkungan untuk sampel `6,628 GiB`. Lima permintaan `/status.php` tercatat `32,9`, `20,7`, `22,4`, `20,2`, `17,6 ms` dengan median `20,7 ms`. |

Periksa cache dan mode background jobs yang efektif dari `app`, termasuk sebelum service `cron` tersedia. `backgroundjobs_mode` adalah pengaturan aplikasi `core` yang tersimpan di database Nextcloud. Jika nilai belum tersimpan, Nextcloud 35 memakai AJAX. Nilai `lastcron` saja belum membuktikan service Cron khusus berjalan.

```bash
docker compose -p private-cloud exec -T -u www-data app php occ config:system:get memcache.distributed
docker compose -p private-cloud exec -T -u www-data app php occ config:system:get memcache.locking
docker compose -p private-cloud exec -T -u www-data app php occ config:app:get core backgroundjobs_mode
```

Setelah Task 03 diterapkan, dua perintah pertama harus menghasilkan `\OC\Memcache\Redis`, dan yang ketiga harus menghasilkan `cron`. Gunakan [prosedur verifikasi Cron](BACKGROUND_JOBS.md#verifikasi-setelah-deployment) untuk memastikan scheduler benar-benar menjalankan pekerjaan.

## Hasil deployment Task 03

| Pemeriksaan | Status | Bukti |
| --- | --- | --- |
| Compose dan snapshot rollback | PASS | Overlay tervalidasi. Salinan privat Compose Task 02, konfigurasi Nextcloud, mode background jobs, dan image ID tersimpan di `backups/task03-RjcAhiFd/`. |
| Health dan keamanan layanan | PASS | `app`, `db`, dan Redis healthy. Cron berjalan. Keempat container tanpa restart loop, Docker socket, privileged, atau host networking. Port host hanya `127.0.0.1:8080` milik `app`. |
| Jaringan | PASS | Redis dan Cron hanya berada di backend. Nextcloud dan Cron menjangkau DB serta Redis. Container frontend-only gagal menjangkau Redis via nama dan IP backend. |
| Autentikasi dan resource Redis | PASS | `PING` tanpa secret menghasilkan `NOAUTH`; dengan secret menghasilkan `PONG`. Redis memakai `maxmemory 128 MiB`, `noeviction`, dan limit container `256 MiB`. |
| Cache efektif dan file locking | PASS | APCu lokal dan Redis untuk distributed cache serta locking pada `app` dan `cron`. Setup check `MemcacheConfigured` dan `FileLocking` menghasilkan `success`. Lock sintetis dari `app` menolak pengambilan lock di Cron dan bisa diperoleh lagi setelah dilepas. |
| Eksekusi Cron dan log | PASS | `backgroundjobs_mode=cron`. Jadwal image memakai `www-data`. `lastcron` bertambah pada `09:30:01` dan `09:35:00` UTC, 12 Desember 2026, berselang 299 detik tanpa pemicu manual. Tidak terdeteksi pola error kritis di log sampel. |
| Persistensi dan sesi | PASS | Nextcloud dan Cron memakai image ID dan volume aplikasi yang sama. MariaDB memakai image dan volume baseline. Instalasi lama siap, akun lama terdeteksi, dan PHP CLI tetap memakai sesi `files`. |
| Fungsi browser dan WebDAV | NOT TESTED | Login admin dan pengguna biasa, file lama, upload, download, rename, sharing, dan kesinambungan sesi web memerlukan verifikasi pengguna. |

Sampel pascadeployment mencatat Nextcloud CPU `0,01%` / RAM `193,1 MiB`, MariaDB `0,02%` / `125,6 MiB`, Redis `0,22%` / `9,945 MiB`, dan Cron `0,00%` / `796 KiB`. Sampel Redis mencatat `used_memory=1408128`, `used_memory_peak=1408128`, `connected_clients=3`, `evicted_keys=0`, dan `rejected_connections=0`. Median lima permintaan `/status.php` adalah `14,8 ms`, dibandingkan `20,7 ms` pada baseline. Sampel status ini tidak mengukur performa transfer atau cache file pada beban representatif.

## Baseline Task 04

Audit 12 Desember 2026 menemukan proyek `private-cloud` masih menggunakan dua image dan volume pada [baseline Task 02](NETWORKING.md#baseline-sebelum-task-02). Compose dasar tetap menghasilkan layanan `app` dan `db`. `HEAD` Git saat audit adalah `d645723`, dan file Compose dasar memiliki perubahan Task 02 yang belum masuk commit.

| Pemeriksaan | Status | Bukti |
| --- | --- | --- |
| Task 02 dan Task 03 siap untuk cutover | FAIL | `app` dan `db` masih memakai `private-cloud_default`. Redis dan Cron belum aktif. Nextcloud melaporkan mode AJAX. |
| Layanan aktif dan volume baseline | PASS | Nextcloud `35.0.4` siap melalui `/status.php`; MariaDB `11.4.14` healthy. Restart count keduanya `0`, dan kedua named volume baseline terpasang pada mount yang sama. |
| Port host dan konfigurasi proxy awal | PASS | Listener Ubuntu terikat ke `127.0.0.1:8080` milik `app`. MariaDB tanpa published port. `trusted_domains` berisi `localhost:8080`, `trusted_proxies` kosong, dan `overwrite.cli.url` memakai `http://localhost:8080`. |
| Batas upload awal | PASS | PHP CLI `upload_max_filesize`, `post_max_size` dan `memory_limit` masing-masing `512M`. Apache `2.4.71` memakai `LimitRequestBody 1073741824`. Nilai web SAPI PHP, kuota akun dan kapasitas fisik SSD Windows belum diuji. |
| Baseline resource | PASS | Nextcloud CPU `0,00%`, RAM `326,2 MiB`; MariaDB CPU `0,02%`, RAM `162,1 MiB`. Lima sampel `/status.php` menghasilkan median `17,6 ms`. |
| Validasi overlay Compose | PASS | Compose gabungan lolos. Nginx menjadi satu-satunya service dengan published port, frontend-only, dan tanpa mount data. Image aktif, definisi network dan named volume baseline identik. |
| Fragment trusted proxy | PASS | Lint PHP lulus pada image Nextcloud aktif. Jawaban DNS sintetis mengonfirmasi satu IP dipercaya dan hasil kosong atau ambigu tidak dipercaya. |
| `nginx -t`, DNS serta konektivitas proxy | NOT TESTED | Image pin belum tersedia secara lokal. Menunggu persetujuan untuk mengunduh dan menguji sementara. |
| Cutover, health semua layanan, dan resource sesudah | NOT TESTED | Menunggu integrasi Task 02, Task 03, dan persetujuan deployment. |
| Host invalid, forwarding, redirect, WebDAV, dan isolasi backend | NOT TESTED | Uji runtime setelah proxy siap. |
| Login, upload kecil dan besar, range download, preview, rename, sharing, dan sinkronisasi | NOT TESTED | Uji dari browser Windows dan klien WebDAV dengan akun serta berkas uji. |
| Data lama dan persistensi setelah cutover | NOT TESTED | Cocokkan mount dan image dengan baseline, serta buka file lama dan uji akses pengguna dari browser. |

Metode cutover dan pemeriksaan terperinci tersedia di [panduan gateway](REVERSE_PROXY.md#cutover-dan-pengujian).

## Hasil deployment Task 04

| Pemeriksaan | Status | Bukti |
| --- | --- | --- |
| Validasi Compose, `nginx -t`, upstream DNS | PASS | Image resmi `nginx:1.30.9-alpine` dipakai. Proxy sementara tanpa port host menjangkau `app` dan `/status.php`. |
| Backup, uji restore, dan persistensi | PASS | Backup Task 04 dipulihkan pada jaringan dan volume terpisah. File cocok dengan arsip, dan salinan Nextcloud membaca database hasil restore. Image serta volume produksi yang sama dipakai setelah cutover. |
| Akses host dan redirect | PASS | Windows mendapat HTTP `200` dari `nginx` pada `/status.php`. Halaman login tampil. Redirect root dan CalDAV/CardDAV memakai `localhost:8080`. WebDAV tanpa autentikasi menghasilkan `401`. |
| Identitas proxy dan headers | PASS | `trusted_proxies` hanya berisi IP frontend Nginx yang sedang aktif. Host invalid menghasilkan `400`. Upstream pengujian terisolasi mengonfirmasi forwarded header palsu diganti atau dibuang. Header keamanan Nextcloud tetap tunggal. |
| Isolasi | PASS | Nginx hanya di frontend. Namespace jaringan Nginx gagal mengakses MariaDB dan Redis melalui hostname maupun IP. Satu-satunya listener proyek pada Windows adalah `127.0.0.1:8080`. |
| Health, cache dan Cron | PASS | Nginx, Nextcloud, MariaDB, dan Redis healthy. Cron berjalan dan `lastcron` maju pada `10:05:01 UTC` setelah cutover. Redis tetap menjadi distributed cache dan locking. Sampel log tidak menemukan pola error kritis. |
| Browser dengan autentikasi | NOT TESTED | Pengguna masih perlu login dari Windows, membuka file lama, menguji upload/download, rename, preview, dan internal sharing. Untuk WebDAV terautentikasi, gunakan akun serta file uji. |
| Browser ponsel pada LAN | NOT TESTED | Task 04 hanya mengikat loopback. Uji fungsional perangkat LAN dilakukan setelah Phase B Task 05. |

Sampel setelah cutover mencatat Nginx CPU `0,08%` dan RAM `4,996 MiB` dengan limit `128 MiB`. Median lima permintaan melalui gateway adalah `20,4 ms`. Direktori cache Nginx menggunakan `24 KiB` pada sampel tanpa transfer besar. Rotasi log memakai driver `local` dengan tiga file hingga `10m` per file. Sampel ini belum mengukur throughput atau penggunaan disk pada upload besar.

## Baseline Task 05

| Pemeriksaan | Status | Bukti |
| --- | --- | --- |
| Task 02 dan Task 03 | PASS | Frontend dan backend aktif. Nextcloud, MariaDB, dan Redis healthy. Cron berjalan dan mode `cron` tersedia. Keempat container memiliki restart count `0`. |
| Task 04 siap sebagai prasyarat TLS | FAIL | Nginx dan image pin belum tersedia. Nextcloud masih menjadi pemilik port `127.0.0.1:8080`. |
| Baseline data, image, dan konfigurasi | PASS | Kedua volume lama tetap terpasang. Nextcloud/Cron memakai Nextcloud `35.0.4` dengan image ID yang sama. MariaDB `11.4.14` dan Redis `8.4.10` aktif. `trusted_domains` lokal, `trusted_proxies` kosong, dan URL CLI masih HTTP. |
| Port lokal `8443` | PASS | Saat audit tidak ditemukan listener pada Ubuntu WSL maupun pada Windows untuk `8443`. |
| Kesiapan jaringan LAN | FAIL | WiFi Windows `192.168.0.160/24` berasal dari DHCP dan profilnya `Public`. Firewall terdeteksi aktif. Efektivitas pembatasan LAN belum teruji. |
| Validasi deklarasi Compose | PASS | Overlay lokal hanya menambah `127.0.0.1:8443`; overlay LAN hanya menambah IPv4 Windows yang ditentukan untuk `8443`. Tidak ada perubahan image, volume persisten atau keanggotaan jaringan dari target Task 04. |
| Fragment HTTPS dan konfigurasi autentikasi awal | PASS | Lint PHP, allowlist localhost, authority LAN teramati, URL CLI, dan penolakan IP tidak sah lulus uji terisolasi. Proteksi brute force, password policy app, dan penyedia TOTP aktif saat audit. |
| Pemeriksaan secret | PASS | `.env` tidak ditemukan di histori Git yang tersedia. Jalur key dan sertifikat pribadi diabaikan Git. Pada sampel 200 baris log setiap container tidak ditemukan kecocokan kredensial database atau Redis. |
| CA, sertifikat server, dan `nginx -t` TLS | NOT TESTED | mkcert belum tersedia di WSL maupun Windows. Sertifikat belum diterbitkan dan image Nginx belum diunduh. |
| HTTPS live, chain, TLS, redirects dan headers | NOT TESTED | Menunggu prasyarat dan persetujuan. |
| Windows/LAN, firewall efektif, dan trust perangkat | NOT TESTED | Memerlukan Phase A lulus dan persetujuan perubahan. |
| Login, upload, sharing, WebDAV, desktop/mobile dan persistensi sesudah | NOT TESTED | Verifikasi setelah gateway diterapkan. |

Sampel resource aktif mencatat Nextcloud CPU `10,43%` / RAM `225,4 MiB`, MariaDB `0,13%` / `126,8 MiB`, Redis `0,22%` / `9,82 MiB`, dan Cron `0,00%` / `2,363 MiB`. Median lima respons status lokal adalah `13,1 ms`. Nilai sesudah TLS belum diukur.

## Verifikasi Phase A

| Pemeriksaan | Status | Bukti |
| --- | --- | --- |
| mkcert dan chain | PASS | mkcert `1.4.4`. Sertifikat server dan root yang ada lolos OpenSSL dengan CA mkcert lokal. |
| SAN, masa berlaku, dan pasangan key | PASS | SAN `localhost`, `127.0.0.1`, dan `192.168.0.160`. Sertifikat berlaku sampai `12 Maret 2029 10:23:11 UTC`. Public key dari sertifikat dan key server cocok. Key server berizin `600`. |
| Empat file Compose | PASS | Nginx adalah satu-satunya service dengan deklarasi published port `127.0.0.1:8080` dan `127.0.0.1:8443`. Image dan volume sama dengan baseline Task 04. |
| Nginx sementara | PASS | `nginx -t`, TLS 1.2, dan TLS 1.3 lulus dengan verifikasi chain dan hostname `localhost` aktif. Container uji tidak menerbitkan port. |
| Rollback | PASS | Snapshot konfigurasi privat disimpan di `backups/task05-phase-a-Yr8O6v14/`, termasuk file Compose dan daftar image serta mount. Restore terisolasi backup data sebelumnya tercatat pada Task 04. |
| HTTPS pada endpoint produksi localhost | NOT TESTED | Menunggu persetujuan recreation `app`, `cron`, dan `nginx`. |
| Trust browser Windows | NOT TESTED | CA publik sudah diekspor dalam format DER. Ikuti [panduan Windows Certificate Store](HTTPS.md#windows-certificate-store). |
| Akses LAN | NOT TESTED | Phase A hanya mencakup loopback. |

## Baseline dan pengujian Task 06

Audit Task 06 mengonfirmasi bahwa HTTPS Phase A pada runtime sudah aktif. `8080` mengembalikan `307` dan `8443/status.php` berhasil diverifikasi dengan root publik mkcert. Kedua listener hanya di loopback. WiFi Windows saat audit memakai profil Private, tetapi Nginx belum memiliki binding LAN. Nextcloud `35.0.4`, MariaDB `11.4.14`, Redis `8.4.10` dan Nginx `1.30.9-alpine` memakai image ID yang sudah tercatat. App, DB, Redis dan Nginx healthy, dan mode Cron aktif.

Dataset saat audit mencakup `data` sekitar `168 MiB`, `config` `164 KiB`, `custom_apps` `884 MiB`, tema `80 KiB`, serta schema MariaDB `11.649.024 byte` pada 204 tabel InnoDB. App `files_external` tidak aktif. WSL melaporkan `950 GiB` bebas pada filesystem virtual, sementara Windows melaporkan `80 GiB` bebas pada drive C. Gunakan ruang bebas Windows sebagai batas tambahan untuk staging dan pertumbuhan penyimpanan WSL. Sampel RAM `app`/`db`/Redis/Cron/Nginx masing-masing `188,3 MiB`, `143,5 MiB`, `11,5 MiB`, `676 KiB`, dan `3,648 MiB`.

| Pemeriksaan | Status | Hasil |
| --- | --- | --- |
| Baseline HTTPS, port, volume, schema dan ruang bebas | PASS | HTTPS diverifikasi dengan CA mkcert; tidak ada listener LAN dalam project. |
| Skrip dan konfigurasi dasar | PASS | Skrip Bash, helper Python, dan template PowerShell lolos pemeriksaan sintaks. Deteksi runtime memilih `docker-compose.yml`, `compose/redis.yml`, `compose/nginx.yml`, dan `compose/https.yml`. |
| Simulasi kegagalan dump | PASS | Dengan command pengganti dalam direktori sementara, dump gagal menghasilkan exit nonzero, app dan Cron dipulihkan dengan maintenance awal tetap aktif, staging dibersihkan, dan log tidak menandai snapshot berhasil atau memuat pesan sensitif pengujian. |
| Restic terpasang dan repository terenkripsi | NOT TESTED | Restic belum ditemukan saat audit; pemasangan paket Ubuntu menunggu persetujuan. |
| Backup awal, incremental, `check`, dan `check --read-data` | NOT TESTED | Memerlukan Restic dan repository. Backup tar manual sebelumnya berada di luar repository Restic. |
| Restore file, checksum, database dan clone Nextcloud | NOT TESTED | Restore manual sebelumnya lulus pada Task 04; snapshot Restic belum tersedia untuk diuji. |
| Penjadwalan dan retensi | NOT TESTED | Template scheduler belum didaftarkan. Retensi hanya mendukung dry-run. |
| Login, file lama, upload/download, sharing, serta akses LAN | NOT TESTED | Verifikasi browser setelah prosedur backup dan sesuai binding yang aktif. |

## Verifikasi Task 05B

| Pemeriksaan | Status | Bukti |
| --- | --- | --- |
| Baseline Phase A | PASS | `https://localhost:8443/status.php` lulus dengan CA mkcert. HTTP `8080` dan HTTPS `8443` hanya loopback. Nextcloud, Redis, MariaDB dan Nginx healthy, serta Cron berjalan. |
| Alamat LAN dan profil Windows | PASS | Wi-Fi `192.168.0.160/24`, subnet `192.168.0.0/24`, profil `Private`. Windows Firewall aktif dengan tindakan inbound default `Block`. |
| Sertifikat dan CA Android | PASS | SAN LAN `192.168.0.160` cocok dengan IP aktual. Chain valid, private key cocok, dan ekspor DER root CA publik cocok dengan CA mkcert. Sertifikat tidak diganti. |
| Overlay dan kandidat TLS | PASS | Compose menambah binding `192.168.0.160:8443:443` sambil menjaga loopback. Nginx sementara tanpa published port lulus `nginx -t`, verifikasi TLS untuk IP LAN, dan pengalihan CalDAV yang mempertahankan authority LAN. Fragment Nextcloud menerima domain LAN tersebut. |
| Backup dan monitoring | PASS | Restic `0.18.1` tersedia. Pada inventaris Docker tidak ditemukan container Prometheus atau Grafana. Tidak ada perubahan runtime backup atau monitoring dalam tahap validasi. |
| Rule `PrivateCloud-HTTPS-LAN` efektif | PASS | ActiveStore menunjukkan inbound allow TCP `8443`, profil Private, interface WiFi, alamat lokal `192.168.0.160`, dan sumber `192.168.0.0/24`. Default inbound profil Private tetap Block. |
| Deployment LAN dan regresi setelah recreation | PASS | Listener Windows dan Docker cocok. HTTPS `/status.php` menghasilkan `200` dari Windows maupun WSL pada kedua alamat dengan CA mkcert dan validasi aktif. Login redirect dan CalDAV memakai authority masing-masing. WebDAV tanpa autentikasi menghasilkan `401`. |
| Persistensi dan layanan | PASS | Image ID dan persistent volume sama dengan snapshot. Redis dan MariaDB healthy dan tidak dibuat ulang. Cache Redis tetap efektif serta Cron berjalan pada `12:00:01 UTC` setelah recreation. Skrip backup mendeteksi kelima overlay aktif termasuk `compose/lan.yml`. |
| Android dan laptop lain | NOT TESTED | Setelah LAN aktif, verifikasi CA serta login, akses file lama, upload, dan download di browser dan Nextcloud Android. |

`PRIVATE_CLOUD_LAN_IP` kini tersimpan di `.env` lokal berizin `600`. Snapshot rollback Phase A disimpan di `backups/task05b-lan-vrG75dIl/`. Rule dan listener terverifikasi di host. Pengujian akses dari sumber di luar subnet serta login Android belum dilakukan.

## Task 05C+ · Phase A

Audit 15 Desember mencatat **PASS** untuk empat kombinasi Compose, sintaks Bash, sertifikat loopback di disk dan checksum arsip rollback gateway. Output operator mengonfirmasi Docker Engine 29.10.1, enam container aktif, overlay frontend C1 tanpa `compose/lan.yml` dan publikasi host hanya di loopback. Dari Ubuntu WSL, operator memverifikasi HTTPS localhost dengan CA mkcert serta status Nextcloud 35.0.4 dan BFF Nexora. Browser Windows berhasil membuka status Nextcloud dan halaman Nexora. Curl Schannel Windows **FAIL** pada pemeriksaan pencabutan dan sertifikat saat ini **FAIL** terhadap kedua hostname LAN yang disebut dalam spesifikasi. Inventaris mount, jaringan dan konfigurasi efektif serta audit Windows **BLOCKED** pada sesi audit. Recovery point Restic juga **BLOCKED** karena listing operator gagal membuka password file default dan repository alternatif belum teridentifikasi. Pengujian login, restart, jaringan fisik dan perangkat lain **NOT TESTED**. [Matriks lengkap dan perintah pemeriksaan host](ZERO_CONFIG_ACCESS.md)

## Matriks penerimaan Task 05C+

| Pemeriksaan | Status | Bukti atau kriteria |
| --- | --- | --- |
| Overlay kandidat 443 dan 8443 | PASS | Kedua konfigurasi lulus `docker compose config --quiet`. |
| Sertifikat kandidat | PASS | Penerbitan serta penggantian di direktori sementara memakai CA yang ada. Chain, SAN, expiry, kecocokan key dan mode key rollback lulus. |
| Pemilihan jaringan dan mDNS sintetis | PASS | DHCP alamat dan subnet baru, disconnect, unknown, lebih dari satu kandidat, adapter tak dikenal, APIPA, profil Public, peer di luar scope dan kondisi firewall terdeteksi. Simulasi library memeriksa tiga query awal, deteksi A asing dan deregistrasi. |
| Recovery point dan restore data | BLOCKED | Backup berhenti pada preflight Docker. Repository lokal yang tersedia belum teridentifikasi. |
| Nginx efektif, dry run runtime, mount dan clone HTTPS | BLOCKED | Perlu akses Docker Engine serta recovery point. |
| Startup Windows, firewall, port conflict, mDNS, dan relay | BLOCKED | Interop Windows ditolak. Audit ActiveStore dan uji dari host masih diperlukan. |
| Perubahan jaringan fisik dan DNS | NOT TESTED | Uji DHCP, perpindahan Wi-Fi dan subnet, hotspot, disconnect/reconnect, unknown, LAN tanpa internet, stale record dan konflik hostname serentak. Ulangi dari Windows dan Android. |
| Aplikasi, restart, resource, dan keamanan | NOT TESTED | Uji Login Flow, OCS, WebDAV, transfer, sharing, cookie, redirect, klien resmi, restart Windows/Docker/container, CPU/RAM idle serta transfer. Verifikasi penolakan peer, interface, jaringan lain, port data/monitoring dan jalur publik. Uji PWA saat manifest tersedia. |

Suite `python3 -B -m unittest discover -s scripts/network -v` mencakup enam pengujian sintetis. Uji lifecycle memeriksa penarikan relay, mDNS dan firewall ketika jaringan berganti menjadi unknown, serta penolakan koneksi yang tiba setelah penutupan relay dimulai. Uji file status mensimulasikan `PermissionError` sementara saat file dibaca. Kedua perbaikan lulus pengujian ulang. Suite memakai mock Windows dan relay untuk uji lifecycle.

[Urutan rollout dan rollback](NETWORK_AUTOMATION.md)

### Percobaan deployment · 15 Desember 2026

| Pemeriksaan sesi deployment | Status | Hasil aktual |
| --- | --- | --- |
| Validasi kandidat | PASS | Compose 5.8.1 memvalidasi overlay untuk port `443` dan `8443`. Sintaks Bash, enam uji sintetis jaringan, izin `.env` `600`, dan checksum arsip rollback gateway lulus. |
| TLS di disk | PASS | Sertifikat loopback lolos verifikasi dengan CA mkcert yang ada. Penerbitan dan penggantian kandidat di direktori sementara lolos untuk `nexora.local`, `localhost`, `127.0.0.1` dan nama gateway Docker. Kunci cocok dan salinan rollback memakai mode `600`. |
| SAN `nexora.local` pada sertifikat loopback lama | FAIL | OpenSSL menolak nama tersebut pada pasangan lama di disk. Penggantian sertifikat aktif menunggu cutover. |
| Docker Engine dan HTTPS localhost dari sesi ini | BLOCKED | Socket Docker mengembalikan `permission denied`. Konteks `desktop-linux` memakai Windows named pipe dan tidak dapat diinisialisasi oleh CLI Linux. Curl Linux dengan CA mkcert gagal membuka socket sebelum TLS. Image ID, mount, overlay aktif, binding dan kesehatan layanan belum diperiksa ulang. Bukti WSL dan Edge yang dilaporkan operator tetap tercatat di Phase A. |
| PowerShell Administrator dan audit Windows | BLOCKED | Interop PowerShell berhenti pada `UtilBindVsockAnyPort: socket failed 1`. Status Administrator, adapter, profil, firewall, portproxy, listener mDNS, bentrok port dan task belum bisa dipastikan. |
| Restic 0.18.1 dengan data sintetis | PASS | Percobaan pertama menemukan field JSON yang salah (`bytes_processed`) dan kegagalan restore ketika Restic mencoba menerapkan kepemilikan direktori induk `stage`. Setelah parser memakai `total_bytes_processed` dan restore dibatasi ke subtree `stage`, inisialisasi, pembacaan ringkasan backup, promosi snapshot, `check --read-data`, restore terverifikasi dan checksum artefak lulus pada repository sementara. |
| Backup produksi dan restore terisolasi | BLOCKED | Preflight berhenti sebelum menjeda Nextcloud Apache atau Cron. Metadata repository dan password file default tidak ditemukan. Pencarian pada lokasi lokal yang dapat diperiksa belum menemukan pasangan alternatif. Jurnal default hanya mencatat satu percobaan `list` yang gagal. Media yang belum dipasang dan direktori Windows yang tidak dapat diperiksa masih menjadi batas pencarian. |
| Clone HTTPS, dry-run, cutover dan otomasi Windows | BLOCKED | Backup produksi dan restore masih menjadi prasyarat. Pemilihan port Windows dan scope jaringan menunggu audit host dan persetujuan jaringan. |
| Pengujian aplikasi dan perangkat | NOT TESTED | HTTPS aktif dengan CA dan hostname kanonis, Nexora, Nextcloud, Login Flow, OCS, WebDAV, transfer, berbagi, penolakan akses, startup dan DHCP fisik perlu diuji setelah prasyarat lulus. Windows dan Android klien serta skenario jaringan fisik belum diuji. |

Tidak ada perubahan pada runtime produksi yang perlu di-rollback. Setelah akses host tersedia, cocokkan image, mount dan binding aktual, tuntaskan identifikasi repository atau bootstrap, lalu verifikasi backup, integritas dan restore. Uji kandidat clone sebelum dry-run dan cutover. Setelah cutover, rollback Docker memakai overlay C1 serta pasangan TLS lama dengan image dan volume yang sama. Rollback Windows menghentikan task serta menghapus dua rule proyek. [Prosedur rollout dan rollback](NETWORK_AUTOMATION.md)

### Verifikasi lanjutan deployment · 15 Desember 2026

| Pemeriksaan | Status | Hasil aktual |
| --- | --- | --- |
| Docker Engine, inventaris dan dry-run | BLOCKED | CLI `29.10.1` dan Compose `5.8.1` tersedia. Socket Unix menolak koneksi dan konteks `desktop-linux` gagal menginisialisasi named pipe dari Linux. Dry-run Compose berhenti sebelum menghasilkan rencana. Image ID, mount, overlay, port dan jaringan aktif belum bisa dicocokkan dari sesi ini. |
| PowerShell Administrator dan Windows | BLOCKED | Interop gagal pada `UtilBindVsockAnyPort: socket failed 1`. Privilege Administrator, adapter, profil, ActiveStore, portproxy, listener mDNS dan konflik port Windows belum dapat diperiksa. |
| Kandidat Compose dan port kanonis | PASS | `config --quiet` lulus untuk C1 dan overlay `443` serta `8443`. Skrip startup Nginx menghasilkan entri hostname hanya untuk port kanonis yang dipilih dan menolak port tidak valid. Fixture memeriksa kedua varian serta perilaku LAN/VPN lama. Pengujian memakai file map sementara. |
| TLS kandidat dan rollback konfigurasi | PASS | Sertifikat di direktori sementara diterbitkan dan diganti memakai CA mkcert yang ada. OpenSSL memverifikasi chain serta SAN `nexora.local`, `localhost`, `127.0.0.1` dan hostname internal. Kunci cocok, key cadangan berizin `600` dan checksum arsip rollback gateway lulus. `.env` berizin `600` dan diabaikan Git. |
| SAN kanonis pada sertifikat loopback lama | FAIL | OpenSSL menolak `nexora.local` pada pasangan lama. Curl Linux ke baseline `localhost` berhenti sebelum negosiasi TLS (`Operation not permitted`). Keberhasilan sebelumnya di Edge dan curl Linux tetap tercatat di Phase A. |
| Restic sintetis dan preflight backup | PASS | Restic `0.18.1` membuat repository sementara dan mempromosikan snapshot sintetis. `check --read-data`, restore dengan `--verify` dan checksum tiga artefak lulus. Fixture metadata Docker juga lulus setelah preflight menangani peta port kosong saat Cron berhenti. |
| Repository lama dan recovery produksi | BLOCKED | Metadata dan password file default belum tersedia. Pemeriksaan nama file dan struktur repository di konfigurasi serta state WSL, direktori backup proyek, dan Desktop, Documents, Downloads serta direktori konfigurasi Windows yang terbaca belum menemukan pasangan alternatif. Lokasi di luar cakupan dan media yang belum terpasang masih mungkin menyimpan repository lama. Preflight `verify-recovery.sh` berhenti karena akses Engine sebelum inisialisasi repository atau jeda Apache dan Cron. Backup produksi, integritas snapshot produksi dan restore dengan database terisolasi masih tertunda. |
| Clone, cutover, relay dan Scheduled Task | BLOCKED | Tahap ini menunggu recovery produksi dan audit host. Port Windows serta adapter belum ditentukan. Persetujuan pengguna diperlukan sebelum menentukan jaringan yang boleh mengakses layanan atau memasang dependensi Windows baru. |
| Logika kebijakan jaringan | PASS | Enam unit test lulus, termasuk perubahan IP DHCP sintetis, penarikan relay saat jaringan menjadi unknown, dan penolakan koneksi yang tiba saat relay sedang ditutup. |
| Uji aplikasi dan perangkat fisik | NOT TESTED | HTTPS aktif dengan hostname kanonis, Nextcloud, Nexora, Login Flow, OCS, WebDAV, transfer, berbagi, penolakan akses, startup dan DHCP fisik masih perlu diuji. Status ini mencakup klien Windows dan Android di LAN. |

Perubahan sesi ini terbatas pada kandidat dan dokumentasi. Produksi belum memerlukan rollback. Sesudah akses host tersedia, ulangi inventaris dan verifikasi recovery produksi sebelum clone maupun cutover. Jika cutover kelak perlu dibalik, tinjau dry-run untuk kembali ke overlay C1 dan pasangan TLS lama dengan image dan volume baseline. Hentikan task Windows dan hapus dua rule proyek melalui prosedur rollback Windows. [Otomasi dan rollback](NETWORK_AUTOMATION.md)

### Pemeriksaan ulang deployment · 15 Desember 2026, 10.16 WIB

| Pemeriksaan | Status | Hasil |
| --- | --- | --- |
| Kandidat Compose dan jaringan | PASS | Baseline C1 serta overlay `443` dan `8443` lulus `config --quiet`. Sintaks Bash dan delapan uji jaringan sintetis lulus, termasuk verifikasi dua path redirect dan penolakan redirect ke authority lain. |
| TLS dan arsip rollback | PASS | Penerbitan dan penggantian pasangan TLS `nexora.local` di direktori sementara lulus dengan CA yang sama. SAN localhost, loopback dan gateway internal Docker turut terverifikasi. Kedua kunci server berizin `600`. Checksum arsip konfigurasi gateway cocok. |
| Docker Engine dan rencana Compose | BLOCKED | Socket Docker dari sesi ini mengembalikan `permission denied`. Konteks `desktop-linux` gagal dengan `protocol not available`. Dry-run berhenti sebelum menghasilkan rencana pembuatan ulang container. |
| Audit Windows dan backup produksi | BLOCKED | Interop Windows gagal membuka vsock. Metadata repository dan file password Restic default belum tersedia. `verify-recovery.sh` berhenti saat preflight Docker sebelum backup dimulai. |

Cutover belum dilakukan. Titik lanjut adalah audit baca saja dari terminal Ubuntu WSL yang terhubung ke Docker Desktop, lalu verifikasi recovery point serta restore sebelum uji clone HTTPS. [Perintah audit](ZERO_CONFIG_ACCESS.md#pemeriksaan-baca-saja-di-laptop-server)

### Alamat masuk HTTP · 15 Desember 2026

| Pemeriksaan | Status | Hasil aktual |
| --- | --- | --- |
| Kandidat redirect dan penarikan listener | PASS | Compose memvalidasi konfigurasi untuk HTTPS `443` dan `8443`. Fixture map memeriksa hostname untuk HTTP `80` dan authority HTTPS yang sesuai. Unit test menguji kedua path, menolak redirect ke authority lain, dan memeriksa bahwa kedua relay ditutup sebelum iklan mDNS ditarik saat jaringan berubah menjadi unknown. |
| Host dan deployment | BLOCKED | Docker socket dan interop PowerShell kembali ditolak. Preflight recovery berhenti sebelum backup. Curl dari sesi ini tidak dapat meresolusi `nexora.local`. Konflik port Windows `80`, redirect HTTP yang disajikan, dan HTTPS aktif masih perlu diverifikasi dari host dan klien LAN. |

Kandidat menambahkan port `80` pada rule TCP proyek untuk redirect HTTP ke HTTPS. Lingkup IPv4, adapter, profil dan peer tetap mengikuti persetujuan jaringan. Rollback Windows yang sama menutup kedua listener proyek. [Otomasi dan rollback](NETWORK_AUTOMATION.md)

### Persiapan cutover · 15 Desember 2026, 10.29 WIB

Sertifikat kandidat tersedia di `secrets/tls/local-dns/` dan diabaikan Git. Verifikasi dengan CA mkcert yang ada lulus untuk `nexora.local`, `localhost`, `127.0.0.1` dan hostname gateway internal. Pasangan key cocok, key berizin `600`, dan sertifikat loopback lama lulus verifikasi terpisah. Compose untuk port `443` dan `8443` serta delapan tes sintetis jaringan lulus.

Dry-run berhenti karena socket Docker menolak koneksi. Interop PowerShell gagal membuka vsock, dan metadata serta file password Restic di lokasi yang dikonfigurasi belum terbaca. Cutover, audit live Windows, backup produksi dan uji restore masih tertunda. Lanjutkan dari audit host dengan akses Docker dan Windows, lalu cocokkan image, mount dan jaringan serta verifikasi restore sebelum cutover. Rollback produksi belum diperlukan. [Audit host](ZERO_CONFIG_ACCESS.md#pemeriksaan-baca-saja-di-laptop-server) · [Urutan rollout dan rollback](NETWORK_AUTOMATION.md)

### Backup produksi, restore, dan dry-run · 15 Desember 2026, 10.51 WIB

| Pemeriksaan | Status | Hasil |
| --- | --- | --- |
| Repository Restic | PASS | Lokasi default dan file password belum ada sebelum backup. Pemeriksaan lokasi lokal WSL dan Windows yang dapat dibaca tidak menemukan repository sebelumnya. Restic `0.18.1` menginisialisasi repository di `~/private-cloud-backup-repo` dengan mode `700` dan file password terpisah dengan mode `600`. Media yang tidak terpasang dan lokasi yang tidak dapat dibaca berada di luar pemeriksaan. |
| Backup dan pemulihan layanan | PASS | Recovery point `ed6b0916d6dc` memproses 2.007.989.060 byte dalam 168 detik. Runbook mencatat 135 detik dari awal prosedur penghentian hingga Apache dan Cron kembali berjalan. HTTPS loopback dengan CA mkcert mengembalikan Nextcloud `35.0.4`, `installed=true`, `maintenance=false`, dan `needsDbUpgrade=false`. Docker masih menerbitkan port produksi hanya pada `127.0.0.1`. |
| Integritas | PASS | `check --read-data` memeriksa struktur, satu snapshot, dan seluruh 48 pack tanpa kesalahan. Checksum dump SQL, arsip volume Nextcloud, dan arsip infrastruktur hasil restore cocok dengan manifest. |
| Restore Nextcloud | PASS | Ekstraksi Restic terverifikasi dan uji clone selesai dalam 100 detik. Proyek `private-cloud-recovery-05b86a2bf8ed` lulus impor MariaDB, pemeriksaan dua akun melalui OCC, checksum, UID, GID dan mode file sampel, serta `/status.php` internal. Kedua container clone berhenti setelah tes. Dua volume clone memakai nama terpisah dan jaringan internal tanpa port host. Login browser dan sharing terautentikasi belum diuji. |
| Dry-run Compose `local-dns` | PASS | `config --quiet` lulus. Dry-run memprediksi pembuatan ulang `app`, `cron`, `nginx`, serta `nexora`. ID image keempat layanan cocok dengan produksi. `db` dan `redis` berada di luar rencana pembuatan ulang. ID container produksi sama sebelum dan sesudah dry-run. Docker Engine `29.10.1` dan Compose `v5.8.1` digunakan. |
| Windows | TERBATAS | PowerShell dari WSL mengembalikan `Administrator=False` setelah akses interop disetujui. Instalasi task, perubahan firewall Windows, serta pengujian relay dan mDNS belum dijalankan. |

Pemeriksaan berhenti sebelum cutover. Repository awal berada pada penyimpanan WSL. Latihan ini belum menguji backup incremental, salinan pada media fisik terpisah, atau pemulihan akses dari perangkat pengguna. [Backup](BACKUP.md) · [Otomasi dan rollback](NETWORK_AUTOMATION.md)

### Uji clone `local-dns` · 15 Desember 2026

Proyek `private-cloud-05c-route-test` memakai dua volume baru, akun sintetis, dan ID image yang cocok dengan produksi untuk lima layanan yang diuji. Gateway clone menerbitkan HTTP pada `127.0.0.1:18080` dan HTTPS pada `127.0.0.1:18443`. Jaringan aplikasi serta database bersifat internal. `curl --connect-to` mengarahkan hostname dan port kanonis ke port clone sambil mempertahankan SNI, authority, serta verifikasi CA mkcert.

| Pemeriksaan | Hasil |
| --- | --- |
| Nginx, TLS, Nextcloud dan Nexora | `nginx -t` lulus pada kedua varian. `https://nexora.local`, `https://nexora.local:8443`, dan `https://localhost:8443` lulus pada konfigurasi port masing-masing. Pemeriksaan mencakup status Nextcloud, shell dan bundle Nexora, serta status BFF melalui gateway internal. API file tanpa sesi mengembalikan `401`. |
| Login Flow v2 | Pada kedua varian port dan pada localhost, uji HTTP mengikuti rute yang dipakai UI untuk inisiasi, polling `pending`, login akun sintetis, grant, polling `authorized`, listing file via Nexora, dan logout. Setelah logout, endpoint profil mengembalikan `401`. |
| WebDAV | `PROPFIND` mengembalikan `401` tanpa autentikasi serta `207 Multi-Status` dengan akun sintetis pada kedua authority. |
| Redirect dan authority | HTTP `307` mempertahankan path dan query untuk `/` serta `/nexora-cloud/`. Redirect `308` menambahkan garis miring Nexora. CalDAV/CardDAV mengalihkan ke DAV melalui HTTPS dengan authority yang sesuai. Authority `nexora.local` pada port kanonis yang berbeda ditolak dengan HTTP `400`. |
| Rencana Compose | Dry-run produksi untuk `443` dan `8443` mencantumkan `app`, `cron`, `nginx`, dan `nexora` untuk dibuat ulang. Dry-run kembali ke overlay C1 pada clone mencantumkan Apache dan Nginx. Cron tidak berjalan di clone dan environment upstream Nexora pada clone sama dalam kedua overlay. Ulangi dry-run C1 terhadap produksi bila rollback diperlukan. |

Instalasi clone awal memerlukan perbaikan izin secret Redis sintetis dan kepemilikan direktori konfigurasi pada volume clone, lalu penyelesaian instalasi lewat OCC. Pengujian autentikasi menggunakan rute `/index.php/login` dan state Login Flow yang dihasilkan Nextcloud. Perbaikan terbatas pada persiapan clone dan alat uji. Container clone dihentikan, port uji kembali bebas, dan kedua volume clone dipertahankan. ID container produksi sama sebelum dan sesudah dry-run. Relay Windows, port LAN, mDNS dari perangkat fisik, dan cutover masih menunggu konfirmasi. [Perintah cutover dan rollback](NETWORK_AUTOMATION.md#perintah-cutover-wsl)

### Kandidat Windows HTTPS-only · 15 Desember 2026

- Tujuh unit test lulus pada Ubuntu WSL dan Python Windows. PowerShell Windows memvalidasi sintaks ketiga skrip serta argumen rule kandidat. Rule TCP memakai satu port HTTPS dan rule mDNS memakai UDP `5353`. Uji lifecycle memastikan hanya ada satu relay, probe HTTPS berhasil sebelum iklan mDNS, dan relay ditutup saat jaringan berubah menjadi tidak disetujui.
- Relay Windows pada port loopback sementara lulus koneksi TLS dengan CA mkcert ke status Nextcloud dan Nexora. Deteksi dari salinan lokal Windows lulus dan menemukan adapter `WiFi` berprofil `Private` dengan firewall aktif dan kebijakan inbound `Block`. Audit sebelum aktivasi menemukan listener Docker `127.0.0.1:8080` dan `127.0.0.1:8443`, tanpa listener TCP `80` atau `443` dan tanpa entri portproxy.
- `docker compose config --quiet` serta dry-run dengan `NEXORA_LAN_PORT=443` lulus. Rencana tetap mencantumkan `app`, `cron`, `nginx`, dan `nexora`. ID container produksi sama sebelum dan sesudah dry-run, dan HTTP loopback mengembalikan `307` ke port HTTPS `8443`. Koreksi hanya mengubah kandidat Windows serta dokumentasi, sehingga uji overlay Docker menggunakan hasil clone sebelumnya.

### Cutover HTTPS-only pada Wi-Fi Private · 15 Desember 2026

Cutover memakai recovery point Restic `ed6b0916d6dc` yang telah lolos pemeriksaan integritas dan restore. Percobaan pertama mencapai localhost sehat, tetapi operasi firewall Windows melewati timeout delapan detik. Task percobaan dibersihkan dan rollback C1 lulus, termasuk status Nextcloud, Nexora, dan redirect loopback. Batas waktu perubahan firewall dinaikkan menjadi 45 detik. Delapan unit test lulus di WSL dan Python Windows khusus Scheduled Task.

Cutover berikutnya membuat ulang `app`, `cron`, `nginx`, dan `nexora` dengan overlay `local-dns`. `nginx -t`, OCC, Nextcloud `35.0.4`, Nexora, dan redirect HTTP loopback `307` lulus sebelum aktivasi Windows. MariaDB dan Redis memakai ID container yang sama. Kedua volume persisten dan jaringan backend internal terverifikasi.

Scheduled Task `NexoraCloud-LocalDNS` aktif sebagai LocalSystem dengan Python embeddable resmi `3.15.3` dalam direktori khusus di Program Files. Installer resmi yang dicoba sebelumnya mengikuti lokasi Python pengguna dan memperbaruinya ke `3.15.3`. Runtime task disiapkan terpisah dengan `zeroconf 0.154.1` serta `ifaddr 0.2.0` yang telah dicocokkan dengan hash paket.

Windows memverifikasi listener relay `192.168.0.160:443`, rule HTTPS inbound efektif dengan port tunggal TCP `443`, dan iklan mDNS. Rule lama `PrivateCloud-HTTPS-LAN` untuk TCP `8443` dinonaktifkan. Tidak ada listener LAN TCP `80`. Probe Windows terhadap record A `nexora.local` mengembalikan IP adapter yang disetujui dan kemudian memverifikasi status Nextcloud serta Nexora lewat TLS. Hasil buka kedua URL dari browser HP pada Wi-Fi yang disetujui masih menunggu konfirmasi.
