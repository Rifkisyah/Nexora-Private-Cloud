# HTTPS lokal dan siklus hidup sertifikat

Mode kandidat `bash scripts/generate-cert.sh --local-dns` memakai CA mkcert yang sudah ada dan menyiapkan pasangan terpisah di `secrets/tls/local-dns/`. SAN meliputi `nexora.local`, `localhost`, `127.0.0.1`, dan DNS internal Docker yang masih dipakai BFF. Periksa dengan `bash scripts/check-cert.sh --local-dns`. Saat mendekati ambang 30 hari, uji renewal di clone, lalu gunakan `--replace` untuk menyimpan pasangan kandidat sebelumnya dan siapkan cutover Nginx yang terkontrol. Karena sertifikat berupa bind mount per file, verifikasi bahwa Nginx benar-benar menyajikan pasangan baru setelah cutover. Perubahan DHCP tidak memicu renewal. [Rollout dan rollback](NETWORK_AUTOMATION.md#tls-dan-compose)

## Status dan batas TLS

Phase A menetapkan `http://localhost:8080` sebagai pengalihan sementara ke `https://localhost:8443`. Kedua port hanya terikat pada `127.0.0.1`. Sertifikat mkcert yang sudah tersedia dan konfigurasi overlay lulus verifikasi awal. Lihat [hasil pengujian Phase A](TESTING.md#verifikasi-phase-a) untuk status deployment aktual.

Nginx mengakhiri TLS 1.2 dan 1.3. Nginx meneruskan request ke `app:80` melalui Docker DNS pada frontend. Proteksi TLS berlaku dari klien sampai Nginx. Jalur Nginx ke Apache masih HTTP, dan Task 05 tidak mengubah protokol MariaDB atau Redis. [HTTPS Nginx](https://nginx.org/en/docs/http/configuring_https_servers.html)

## CA dan sertifikat server

Pakai satu CA mkcert untuk proyek. Periksa `mkcert -version` dan `mkcert -CAROOT` di platform pembuat sertifikat. Jika mkcert belum ada, minta persetujuan untuk pemasangan. Di Windows, gunakan executable dari rilis resmi mkcert atau pemasangan Chocolatey/Scoop yang dirujuk proyek. Di Ubuntu WSL, gunakan paket distribusi resmi bila tersedia atau executable Linux dengan arsitektur yang tepat dari rilis resmi. Untuk mempertahankan pengelolaan melalui skrip proyek, pilih WSL sebagai pembuat sertifikat dan impor hanya root publik ke Windows jika disetujui. [mkcert](https://github.com/FiloSottile/mkcert) · [Rilis resmi](https://github.com/FiloSottile/mkcert/releases)

Skrip memakai CA dari `mkcert -CAROOT` atau direktori yang telah ditetapkan melalui `CAROOT`. Jangan salin CA private key ke klien atau direktori proyek. `mkcert -install` memasang trust dan merupakan tindakan terpisah yang memerlukan persetujuan. Skrip pembuatan sertifikat tidak menjalankan perintah tersebut.

1. Cocokkan IPv4 Windows dengan adapter yang telah diperiksa. Audit mencatat `192.168.0.160` melalui DHCP. Verifikasi ulang sebelum memakainya. SAN server berisi `localhost`, `127.0.0.1`, dan IPv4 Windows yang diverifikasi. Tambahkan hostname LAN hanya setelah DNS lokal teruji dan allowlist proxy serta Nextcloud ikut disesuaikan.
2. Dari root proyek, jalankan `scripts/generate-cert.sh "$windows_lan_ip"`. Isi variabel dengan alamat yang diverifikasi. Jika belum ada CA dan pembuatannya telah disetujui, tambahkan `--allow-new-ca`. Skrip menolak penggantian pasangan aktif kecuali `--replace` diberikan dan menyimpan salinan pasangan lama secara privat.
3. Jalankan `scripts/check-cert.sh "$windows_lan_ip"`. Skrip memeriksa izin key, kecocokan pasangan, SAN, chain, masa berlaku, dan sisa masa berlaku 30 hari tanpa menampilkan private key. Hanya `server.pem` dan `server-key.pem` yang di-mount read-only ke Nginx. Key server berizin `600` dan direktori TLS berizin `700`.

## Penerapan Phase A

Simpan konfigurasi dan Compose Task 04 secara privat, lalu dapatkan persetujuan restart. Gunakan urutan file berikut. `run` sementara tidak menerbitkan port dan memerlukan sertifikat yang sudah dibuat serta image Nginx yang tersedia.

```bash
compose_tls=(docker compose -p private-cloud -f docker-compose.yml -f compose/redis.yml -f compose/nginx.yml -f compose/https.yml)
"${compose_tls[@]}" config --quiet
"${compose_tls[@]}" run --rm --no-deps --pull never nginx nginx -t
```

Setelah validasi, lakukan recreation terkontrol pada Apache dan Cron dengan image lokal yang sama untuk memuat fragment HTTPS. Terapkan overlay ke Nginx setelah upstream siap. Pastikan Nextcloud tidak lagi memiliki published port dan MariaDB/Redis tetap sehat. Kuasai rollback sebelum menutup sesi. Pengalihan 307 hanya menerima authority loopback yang telah diizinkan dan menuju port `8443`; konfigurasi mempertahankan timeout, streaming, WebDAV, dan rotasi log.

Nextcloud hanya mempercayai IP Nginx yang ditemukan melalui alias Docker khusus gateway. Nginx mengganti forwarded IP dan proto dari klien. Fragment HTTPS bersama pada `app` dan `cron` membatasi `trusted_domains` serta menetapkan URL CLI. Apache menerima `X-Forwarded-Proto: https` dari proxy tepercaya. `overwritehost`, `overwriteprotocol`, dan `overwritecondaddr` tidak diisi global, sehingga URL mengikuti authority localhost atau LAN yang dipakai klien. [Reverse proxy Nextcloud 35](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/reverse_proxy_configuration.html)

## Verifikasi HTTPS dan trust

Gunakan root publik untuk pemeriksaan lokal tanpa perubahan trust store.

```bash
root_ca="$(mkcert -CAROOT)/rootCA.pem"
curl --noproxy '*' --cacert "$root_ca" --fail --silent --show-error https://localhost:8443/status.php
curl --noproxy '*' --silent --show-error --head http://localhost:8080/login
openssl s_client -connect 127.0.0.1:8443 -servername localhost -CAfile "$root_ca" -verify_hostname localhost -verify_return_error -tls1_2 -brief </dev/null
openssl s_client -connect 127.0.0.1:8443 -servername localhost -CAfile "$root_ca" -verify_hostname localhost -verify_return_error -tls1_3 -brief </dev/null
```

Uji juga penolakan TLS 1.0/1.1, Host yang tidak sah, dan forwarded header palsu. Cocokkan skema serta port pengalihan login dan CalDAV/CardDAV. Periksa header dari respons autentikasi, flag cookie, dan mixed content dari browser setelah trust disetujui. `curl --cacert` membuktikan validasi dengan root yang ditentukan dan belum membuktikan root dipasang pada trust store sistem. Ikuti [prosedur perangkat](LAN_ACCESS.md#trust-pada-perangkat-klien) untuk browser Windows maupun klien lain.

### Windows Certificate Store

File `secrets/tls/private-cloud-rootCA.cer` hanya berisi root CA publik dalam format DER. Setelah pemasangan trust disetujui, jalankan PowerShell pada akun Windows yang digunakan untuk membuka browser. Nilai SHA-256 di bawah cocok dengan fingerprint sertifikat CA dalam format DER. Jika hash berbeda, hentikan impor dan periksa sumber file.

```powershell
$root = '\\wsl.localhost\Ubuntu\home\office\private-cloud\secrets\tls\private-cloud-rootCA.cer'
$expected = '4E36916CB58CB950BC90FFC934DB9AC4065A55C122685BB5FC78A23ADDB0BE3F'
if ((Get-FileHash -LiteralPath $root -Algorithm SHA256).Hash -ne $expected) { throw 'Root CA fingerprint mismatch' }
Import-Certificate -FilePath $root -CertStoreLocation 'Cert:\CurrentUser\Root'
```

Setelah deployment aktif, buka `https://localhost:8443` di browser Windows dan periksa detail koneksi sebelum login. Lokasi `CurrentUser` membatasi trust pada pengguna Windows tersebut. [Import-Certificate](https://learn.microsoft.com/powershell/module/pki/import-certificate)

## Renewal, perubahan alamat, dan rollback

- Periksa tanggal akhir dan batas 30 hari melalui `scripts/check-cert.sh`. Untuk renewal, pakai CA yang sama dan alamat aktual. Gunakan `--replace` setelah persetujuan penggantian sertifikat. Jalankan `nginx -t` pada instance sementara sebelum recreation gateway yang disetujui. Bind mount file yang diganti secara atomik dapat tetap membaca inode lama sampai container dibuat ulang.
- Jika IP Windows berubah, tutup binding LAN lama terlebih dahulu. Regenerasi SAN, perbarui `PRIVATE_CLOUD_LAN_IP`, dan sesuaikan rule firewall proyek setelah disetujui. Luluskan kembali verifikasi localhost dan LAN.
- Jika HTTPS gagal, hentikan Nginx TLS, lalu jalankan Compose Task 04 dengan tiga file dasar `docker-compose.yml`, `compose/redis.yml`, dan `compose/nginx.yml`. Buat ulang `app`, `cron`, dan `nginx` dengan image lokal dan volume yang sama. Ini melepas fragment HTTPS, mengembalikan Host dan URL CLI sebelumnya, serta memulihkan `http://localhost:8080`. Nonaktifkan rule firewall milik Task 05 jika sempat dibuat. HSTS tidak dipasang pada rancangan awal. Bila HSTS atau redirect persisten pernah ditambahkan, bersihkan kebijakan situs dari browser uji sesuai kebijakan perangkat.
- Cabut root dari trust store hanya jika diperlukan dan pemakaian proyek lain sudah diperiksa. Untuk CA WSL yang pernah dipasang dengan `mkcert -install`, jalankan `mkcert -uninstall` dengan `CAROOT` yang sama setelah persetujuan. Pada perangkat klien, hapus root/profil berdasarkan fingerprint yang diverifikasi. Simpan atau buang CA private key sesuai kebijakan lokal setelah memastikan tidak dipakai proyek lain.
