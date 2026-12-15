# Task 05C+ — Audit akses lokal

## Phase A · 15 Desember 2026

Audit ini memeriksa repositori, file TLS setempat, dan kemampuan sesi untuk menjangkau Windows serta Docker. Kondisi runtime terakhir yang tercatat pada 14 Desember adalah Nginx dan Nexora sehat setelah pemulihan loopback. Dari Windows, Nextcloud dan Nexora merespons pada `127.0.0.1:8443`, WebDAV meminta autentikasi, dan Login Flow v2 mencapai halaman login. URL CLI Nextcloud masih tercatat memakai konfigurasi LAN lama. [Pemulihan loopback](ROAMING_ACCESS.md#pemulihan-loopback-14-desember-2026) · [Migrasi prefix Nexora](FRONTEND_TESTING.md#migrasi-prefix-nexora-14-desember-2026)

| Pemeriksaan | Status | Bukti sesi ini |
| --- | --- | --- |
| Docker CLI dan Compose | PASS | CLI `29.10.1`, Compose `5.8.1`. `config --quiet` lulus untuk overlay frontend B dan C1, masing-masing dalam varian loopback dan LAN. |
| Engine, overlay aktif, container dan port proyek | PASS | Output operator menunjukkan Engine `29.10.1`, enam container aktif, dan hanya Nginx menerbitkan port host di `127.0.0.1:8080` dan `127.0.0.1:8443`. Label Nginx memuat `docker-compose.yml`, lalu overlay Redis, Nginx, HTTPS, frontend dan frontend C1. `compose/lan.yml` tidak dipakai. |
| Mount, jaringan, Nginx efektif dan nilai OCC efektif | BLOCKED | Sesi Codex tidak dapat membaca socket Docker. Inventaris operator sejauh ini mencakup status container, binding dan label overlay. |
| HTTPS localhost, Nextcloud dan status BFF dari Ubuntu WSL | PASS | Operator menguji `127.0.0.1:8443` dengan URL `localhost` dan CA publik mkcert. Nextcloud `35.0.4` terpasang, tanpa maintenance atau kebutuhan upgrade database. BFF melaporkan `available=true`. |
| HTTPS localhost di browser Windows | PASS | Operator melaporkan `/status.php` dan `/nexora-cloud/` berhasil dibuka. Status Nextcloud menampilkan `installed=true`. |
| HTTPS localhost dengan curl Schannel | FAIL | Probe Windows mencapai negosiasi TLS dan berhenti dengan `CRYPT_E_NO_REVOCATION_CHECK`, termasuk setelah opsi best-effort. Redirect HTTP belum diuji ulang. |
| Nginx dan Nexora pada source | PASS | Overlay HTTPS menerbitkan `127.0.0.1:8443`, Nginx dasar menerbitkan HTTP di `127.0.0.1:8080`. Overlay LAN lama menambahkan IP Windows tertentu. Nginx membatasi Host, meneruskan `/nexora-cloud/` ke BFF dan akar ke Nextcloud. API frontend mengikuti prefix Vite. Source yang diperiksa belum mempunyai manifest atau service worker PWA. |
| Nextcloud pada source | PASS | Fragment HTTPS menerima localhost, IP loopback dan nama Docker internal pada port `8443`, dengan LAN IP dan hostname opsional dari environment. Fragment gateway mempercayai satu alamat hasil resolusi alias Nginx dan membaca `X-Forwarded-For`; Nginx mengganti header itu dengan alamat peer yang dilihatnya. Login Flow v2, OCS dan rute WebDAV tersedia pada source. Nilai OCC efektif belum terverifikasi. |
| Sertifikat localhost dan upstream Docker di disk | PASS | Chain ke CA mkcert yang sudah ada, SAN `localhost`, `127.0.0.1` serta `nextcloud-gateway.private-cloud.invalid`, pasangan key, dan ambang expiry 30 hari lulus. Sertifikat kedaluwarsa 14 Maret 2029 UTC. Material penandatangan CA tersedia dan hanya dapat dibaca pemilik. Validasi TLS yang benar-benar disajikan Nginx masih terblokir. |
| SAN nama LAN | FAIL | Sertifikat saat ini belum mencakup `nexora.local` atau `nexora-cloud.local`. Ini belum memenuhi target migrasi hostname. |
| Windows, IP Helper, portproxy, adapter, mDNS dan firewall | BLOCKED | Pemanggilan PowerShell Windows dari sesi ini gagal pada komunikasi WSL. Rule LAN historis tercatat di Task 05B dan belum diperiksa ulang di ActiveStore. |
| Backup konfigurasi gateway | PASS | Checksum arsip `config-before.tar` pemulihan 14 Desember cocok. Uji pemulihan historis memakai clone loopback dengan backend tiruan. |
| Recovery point Restic dan restore data penuh | BLOCKED | Restic `0.18.1` tersedia. Listing dari terminal operator gagal karena password file default tidak ada. Direktori repository default dan file `config` juga tidak terlihat pada sesi audit. Repository di lokasi alternatif belum teridentifikasi. |
| Monitoring dan penjadwalan | BLOCKED | Source mempunyai healthcheck, log Docker dan template jadwal Restic. Stack Prometheus/Grafana tidak ditemukan dalam Compose proyek. Listener dan jadwal yang efektif di host belum dapat diperiksa. |
| Restart, perpindahan jaringan, perangkat fisik, autentikasi dan operasi file | NOT TESTED | Pemeriksaan ini memerlukan Windows, jaringan yang disetujui, perangkat klien, dan akun atau data uji. |

`.env` berizin `600` dan diabaikan Git. Pemeriksaan TLS tidak mencetak kunci. Audit tidak menjalankan deployment atau perubahan Windows.

## Pemeriksaan baca saja di laptop server

Untuk mengumpulkan ringkasan Docker, Restic dan Windows dengan satu perintah, jalankan berikut dari root proyek di Ubuntu WSL. Jalankan saat backup dan retensi tidak sedang berjalan. Skrip menampilkan status repository dan tanggal recovery point, tanpa membaca isi password file ke keluaran. Gunakan blok manual di bawah untuk memeriksa cakupan rule firewall dari aplikasi lain dan menguji HTTPS dari browser Windows.

```bash
bash scripts/audit-host.sh
```

Sesi Codex tidak dapat membuka Docker socket maupun kanal interop PowerShell. Pemeriksaan metadata baca saja di direktori operator dan lokasi Windows yang dapat dibaca tidak menemukan repository Restic lokal lain. Hasil tersebut tidak mencakup disk yang belum dipasang atau lokasi backup operator di luar direktori yang diperiksa.

### 1. PowerShell Windows

Jalankan bagian berikut dari PowerShell Windows. Uji localhost lebih dulu. `200` pada status Nextcloud, halaman Nexora, dan status BFF menjadi baseline transport. WebDAV tanpa autentikasi seharusnya memberi `401`. Status JSON Nextcloud harus memuat `installed=true`, `maintenance=false`, `needsDbUpgrade=false`, dan status BFF harus memuat `available=true`.

```powershell
$tls = @('--noproxy', '*', '--resolve', 'localhost:8443:127.0.0.1', '--max-time', '5', '-sS')
foreach ($path in '/status.php', '/nexora-cloud/', '/nexora-cloud/api/v1/server/status', '/remote.php/dav/') {
    $code = curl.exe @tls -o NUL -w '%{http_code}' "https://localhost:8443$path"
    [pscustomobject]@{ Path = $path; HTTP = $code; CurlExit = $LASTEXITCODE }
}
curl.exe @tls -f https://localhost:8443/status.php | ConvertFrom-Json |
    Select-Object installed,maintenance,needsDbUpgrade
curl.exe @tls -f https://localhost:8443/nexora-cloud/api/v1/server/status | ConvertFrom-Json |
    Select-Object available
Test-NetConnection 127.0.0.1 -Port 8443 -InformationLevel Quiet
```

Jika Schannel mengembalikan `CRYPT_E_NO_REVOCATION_CHECK`, tambahkan `--ssl-revoke-best-effort` ke opsi `$tls` dan ulangi probe di atas tanpa menginisialisasi ulang `$tls`. Opsi ini membolehkan probe berlanjut saat daftar pencabutan tidak tersedia. Validasi CA dan hostname tetap aktif. [Dokumentasi curl](https://curl.se/docs/manpage.html#--ssl-revoke-best-effort) · [Diagnosis HTTPS localhost](ROAMING_ACCESS.md#jika-localhost8443-tidak-bisa-dibuka)

```powershell
$tls += '--ssl-revoke-best-effort'
```

Pada uji Windows yang dilaporkan pengguna, Schannel tetap mengembalikan `CRYPT_E_NO_REVOCATION_CHECK` setelah percobaan ulang. Sertifikat server dan CA mkcert di disk tidak memiliki CRL Distribution Points atau Authority Information Access. Verifikasi keduanya di disk dengan OpenSSL lulus untuk `localhost`. Untuk menguji sertifikat yang benar-benar disajikan, gunakan curl Linux dari Ubuntu WSL di akun yang memakai CA proyek. `--cacert` memasok CA publik untuk koneksi tersebut dan curl tetap memeriksa hostname. [Verifikasi TLS curl](https://curl.se/docs/sslcerts.html#verification)

```bash
ca="$(mkcert -CAROOT)/rootCA.pem"
for endpoint in /status.php /nexora-cloud/api/v1/server/status; do
  curl --noproxy '*' --resolve localhost:8443:127.0.0.1 \
    --cacert "$ca" --max-time 5 -fsS -w '\n' "https://localhost:8443$endpoint"
done
```

Untuk memverifikasi jalur Windows secara langsung, buka `https://localhost:8443/status.php` dan `https://localhost:8443/nexora-cloud/` di Edge dengan validasi sertifikat normal. Catat respons atau kode kesalahan. Hasil curl WSL dan Edge menguji jalur klien yang berbeda.

Operator melaporkan kedua probe curl WSL berhasil. `/status.php` mengembalikan `installed=true`, `maintenance=false`, `needsDbUpgrade=false` dan `versionstring=35.0.4`. Endpoint status BFF mengembalikan `available=true` dan versi Nextcloud `35.0.4`. Operator juga mengonfirmasi kedua URL browser Windows berhasil dibuka dan `/status.php` menampilkan `installed=true`. Login dan operasi file belum diuji ulang.

Periksa adapter, alamat, gateway, profil, listener dan task. Lihat pengaturan **Start Docker Desktop when you sign in** langsung di Docker Desktop dan catat statusnya. `netsh wlan show interfaces` menampilkan identitas koneksi Wi-Fi aktif tanpa menampilkan password. Simpan SSID, BSSID dan alamat inventaris di laptop saat membagikan ringkasan hasil.

```powershell
Get-NetAdapter -Physical | Select-Object Name,InterfaceIndex,InterfaceGuid,Status
Get-NetIPConfiguration | Select-Object InterfaceAlias,InterfaceIndex,IPv4Address,IPv4DefaultGateway
Get-NetIPAddress -AddressFamily IPv4 | Select-Object InterfaceIndex,IPAddress,PrefixLength,PrefixOrigin,AddressState
Get-NetConnectionProfile | Select-Object Name,InterfaceIndex,NetworkCategory,IPv4Connectivity
netsh wlan show interfaces
Get-Service -Name iphlpsvc,Dnscache
netsh interface portproxy show all
Get-NetTCPConnection -State Listen | Where-Object LocalPort -In 80,443,8443,8080,2375,2376,3306,6379,3000,9090 |
    Select-Object LocalAddress,LocalPort,OwningProcess
Get-NetUDPEndpoint -LocalPort 5353 -ErrorAction SilentlyContinue |
    Select-Object LocalAddress,LocalPort,OwningProcess
Get-ScheduledTask -TaskName 'PrivateCloud-*','NexoraCloud-LocalDNS' -ErrorAction SilentlyContinue | Select-Object TaskName,State
```

Jika kebijakan Windows membatasi pembacaan firewall, jalankan blok berikut dari PowerShell Administrator. Periksa rule proyek dan rule inbound dari aplikasi lain yang mencakup port target, termasuk `Any` dan rentang port. Cocokkan address filter, interface dan program/service sebelum menyimpulkan cakupan akses.

```powershell
Get-NetFirewallProfile -PolicyStore ActiveStore |
    Select-Object Name,Enabled,DefaultInboundAction,AllowLocalFirewallRules
$ports = @(80,443,8443,8080,5353,2375,2376,3306,6379,3000,9090)
$filters = Get-NetFirewallPortFilter -PolicyStore ActiveStore | Where-Object {
    foreach ($entry in $_.LocalPort) {
        if ($entry -eq 'Any' -or ($entry -match '^\d+$' -and [int]$entry -in $ports)) { return $true }
        if ($entry -match '^(\d+)-(\d+)$') {
            $first = [int]$Matches[1]
            $last = [int]$Matches[2]
            if ($ports | Where-Object { $_ -ge $first -and $_ -le $last }) { return $true }
        }
    }
    return $false
}
$rules = $filters | Get-NetFirewallRule | Where-Object { $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' }
$rules | Select-Object Name,Profile,Action,PolicyStoreSourceType
foreach ($rule in $rules) {
    $rule.Name
    $rule | Get-NetFirewallPortFilter | Select-Object Protocol,LocalPort
    $rule | Get-NetFirewallAddressFilter | Select-Object LocalAddress,RemoteAddress
    $rule | Get-NetFirewallInterfaceFilter | Select-Object InterfaceAlias
    $rule | Get-NetFirewallApplicationFilter | Select-Object Program
    $rule | Get-NetFirewallServiceFilter | Select-Object Service
}
```

Listener UDP `5353` menunjukkan proses yang sudah memakai port. Pembuktian bahwa perangkat lain bisa meminta record A langsung perlu dilakukan dari klien LAN setelah responder kandidat tersedia. [RFC 6762](https://www.rfc-editor.org/rfc/rfc6762.html)

### 2. Ubuntu WSL yang terhubung ke Docker Desktop

Jalankan dari root proyek. Keluaran inspect di bawah terbatas pada metadata operasional. Periksa file pada label Nginx dan folder mount sebelum memilih overlay. `compose/lan.yml` pada label menunjukkan bahwa konfigurasi deployment terakhir masih menyertakan binding IP LAN statis. Bandingkan alamat pada binding dengan alamat adapter Windows yang aktif.

Pada audit ini, label dan published ports mengonfirmasi deployment loopback C1. Nginx, Nexora, Nextcloud, Redis dan MariaDB berstatus `healthy`. Cron berstatus `Up`. Port MariaDB, Redis, Nexora dan Nextcloud pada tabel Docker adalah port internal container tanpa published port host. Verifikasi listener Windows tetap diperlukan untuk menilai cakupan akses host secara keseluruhan.

```bash
docker version --format 'client={{.Client.Version}} server={{.Server.Version}}'
docker compose version --short
docker ps -a --filter label=com.docker.compose.project=private-cloud \
  --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
docker inspect --type container --format \
  '{{index .Config.Labels "com.docker.compose.project.config_files"}}' private-cloud-nginx-1
docker ps -aq --filter label=com.docker.compose.project=private-cloud | xargs -r docker inspect --type container --format \
  '{{.Name}} {{.Image}} {{.State.Status}} restart={{.HostConfig.RestartPolicy.Name}} {{range $port,$bind := .HostConfig.PortBindings}}{{$port}}={{$bind}} {{end}}{{range .Mounts}}{{.Type}} {{.Name}} {{.Source}} -> {{.Destination}} rw={{.RW}}; {{end}}{{range $net,$value := .NetworkSettings.Networks}}{{$net}} {{end}}'
docker ps -a --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
docker exec private-cloud-nginx-1 nginx -t
for setting in trusted_domains trusted_proxies overwrite.cli.url; do
  printf '%s\n' "$setting"
  docker exec -u www-data cloud-nextcloud php /var/www/html/occ config:system:get "$setting"
done
bash scripts/check-cert.sh --loopback-only
```

Periksa recovery point dari profil Restic yang digunakan operator. Contoh berikut memakai lokasi default jika variabel Restic belum disetel. Jalankan listing tanpa lock saat pekerjaan backup atau retensi sedang idle. Catat usia snapshot dari tag `recovery-point`. Pemeriksaan integritas dan restore terisolasi harus tercatat sebelum perubahan runtime. [Backup](BACKUP.md) · [Disaster recovery](DISASTER_RECOVERY.md)

```bash
restic version
restic --no-lock -r "${RESTIC_REPOSITORY:-$HOME/private-cloud-backup-repo}" \
  --password-file "${RESTIC_PASSWORD_FILE:-$HOME/.config/private-cloud-backup/restic-password}" \
  snapshots --host private-cloud --tag private-cloud,recovery-point
```

Jika backup pernah dijalankan dengan konfigurasi lain, periksa apakah repository aslinya berada pada disk atau lokasi lain yang sudah dipasang. Gunakan pasangan `RESTIC_REPOSITORY` dan `RESTIC_PASSWORD_FILE` asli. Jika tidak ada repository lama, siapkan inisialisasi di lokasi baru, backup pertama, `check` dan restore terisolasi. Jalankan backup produksi setelah persetujuan jendela pemeliharaan karena skrip menghentikan sementara Apache Nextcloud dan Cron untuk konsistensi data. Arsip rollback Nginx yang sudah diverifikasi hanya mencakup pemulihan konfigurasi gateway. [Backup dan recovery](BACKUP.md)

### 3. Jika localhost memang gagal

- Bila TCP berhasil dan validasi sertifikat gagal, verifikasi trust CA publik mkcert di Windows dan periksa sertifikat yang disajikan. Bila Nextcloud memberi `200` dan Nexora gagal, periksa container Nexora, origin dan konektivitas TLS ke upstream internal. Recreation Nginx hanya relevan bila bukti menunjuk ke konfigurasi listener atau gateway.
- Bila Nginx berhenti, restart loop atau memiliki binding yang sudah tidak cocok, periksa hasil `nginx -t`, port yang dimiliki Windows, dan diagnostik Nginx secara lokal. Cocokkan mount rute dan image. `bash scripts/restore-loopback.sh` hanya menampilkan dry-run dan membandingkan ID image rencana dengan container aktif. Skrip memerlukan container Nginx yang masih tercatat serta mount `frontend-tls.d` atau `frontend-c1-tls.d`.
- Sebelum pemulihan yang mengubah runtime, verifikasi recovery point Restic dan restore pada project terpisah, cadangkan Compose sumber, Nginx, pasangan TLS, `.env` dan konfigurasi firewall khusus proyek secara privat, lalu catat overlay serta image semula. Setelah persetujuan dan hanya bila dry-run menargetkan Nginx saja, `bash scripts/restore-loopback.sh --apply` menerapkan lingkup tersebut. Ulangi probe Windows. Jika hasil memburuk, pulihkan konfigurasi gateway dan pasangan TLS terakhir yang teruji, tinjau dry-run untuk Nginx, dan pertahankan volume data. [Pemulihan loopback dan arsip rollback](ROAMING_ACCESS.md#pemulihan-loopback-14-desember-2026)

## Rancangan untuk Phase B–F

Overlay `compose/local-dns.yml`, mode `--local-dns` pada skrip sertifikat, relay Windows, kebijakan persetujuan, responder mDNS dan installer task tersedia sebagai kandidat. Dependency dan task Windows belum terpasang. [Otomasi dan rollback](NETWORK_AUTOMATION.md) · [Bukti uji](TESTING.md#matriks-penerimaan-task-05c)

Hostname kanonis yang disetujui untuk rollout ini adalah `nexora.local`. SAN kandidat juga memuat `localhost`, `127.0.0.1` dan DNS internal Docker yang digunakan BFF. Jalur cadangan adalah `https://localhost:8443/nexora-cloud/`.

```mermaid
flowchart LR
    client[Klien pada LAN yang disetujui] -->|mDNS UDP 5353| responder[Responder IPv4 pada adapter Windows]
    client -->|HTTPS TCP 443| firewall[Windows Firewall adapter dan CIDR]
    firewall --> gateway[Relay TCP dengan bind IP Windows aktif]
    gateway -->|127.0.0.1:8443| nginx[Nginx TLS di Docker Desktop]
    local[Browser Windows lokal] -->|localhost:8443| nginx
    nginx -->|/| nextcloud[Nextcloud]
    nginx -->|/nexora-cloud/| nexora[Nexora]
    nexora -->|HTTPS via DNS Docker| nginx
```

| Pilihan gateway | Keamanan dan kompatibilitas | Resource dan pemeliharaan |
| --- | --- | --- |
| Proses relay TCP Windows dengan bind IPv4 spesifik | TLS lewat utuh. Listener dan sesi relay berakhir ketika proses berhenti. Bisa menolak peer di luar CIDR sebelum membuka koneksi upstream. Uji port `443`, perilaku `8443` cadangan, dan forwarding ke listener Docker Desktop. | Memerlukan proses Windows dengan batas koneksi dan timeout serta pengujian recovery. Ukur CPU/RAM saat idle dan transfer bersamaan. |
| `netsh interface portproxy v4tov4` dengan bind IPv4 spesifik | TLS lewat utuh. Uji IP Helper, konflik listener dan port fallback. Rule persisten perlu dikelola agar tidak ada listener lama saat manager berhenti atau profil berubah. Perubahan terbatas pada tuple milik proyek. | Fitur bawaan Windows dan minim komponen tambahan. Memerlukan administrasi dan pendataan rule milik proyek untuk rekonsiliasi serta rollback. |

Utamakan relay yang lifecycle-nya terpisah dari Docker. Relay TCP biasa membuat koneksi baru ke Nginx, sehingga alamat klien dapat teragregasi di log, rate limit dan proteksi brute-force Nextcloud. Terapkan pembatasan peer pada sisi relay dan ukur dampaknya di clone. Jangan menerima header forwarded kiriman klien. [Windows portproxy](https://learn.microsoft.com/windows-server/administration/windows-commands/netsh-interface) · [Nextcloud reverse proxy](https://docs.nextcloud.com/server/stable/admin_manual/configuration_server/reverse_proxy_configuration.html)

- **Phase B.** Pertahankan HTTP redirect Docker pada `127.0.0.1:8080` serta HTTPS pada `127.0.0.1:8443`. Uji relay Windows pada TCP `443` di IP adapter yang disetujui. Verifikasi tidak ada listener atau izin inbound TCP `80` milik proyek pada LAN, localhost tetap tersedia saat relay mati, dan akses dari interface lain ditolak.
- **Phase C.** Uji `DnsServiceRegister` native Windows dengan IPv4 serta index interface. Buktikan jawaban A untuk hostname secara langsung, probing konflik record A, perilaku ketika alamat berubah dan stale record setelah deregistrasi. Python zeroconf adalah kandidat bila API native tidak memenuhi uji tersebut. Uji juga konflik dua responder dengan nama host sama dan instance layanan berbeda. Saat konflik, hentikan publikasi nama dan pertahankan akses localhost. Perbarui SAN memakai CA yang sama, allowlist Host dan port Nginx, trusted domains, origin BFF serta URL CLI. Uji Login Flow resmi, OCS, WebDAV, redirect dan share URL pada port `443` atau fallback yang dipilih. [API Windows](https://learn.microsoft.com/en-us/windows/win32/api/windns/nf-windns-dnsserviceregister) · [python-zeroconf](https://python-zeroconf.readthedocs.io/en/stable/api.html) · [RFC 6762](https://www.rfc-editor.org/rfc/rfc6762.html)
- **Phase D.** Persetujuan per jaringan untuk LAN rumah, hotspot dan jaringan bersama. Kaitkan persetujuan dengan adapter fisik dan identitas jaringan yang tersedia, evaluasi profil, gateway dan CIDR aktual. SSID saja mudah ditiru. Default untuk jaringan baru, identitas ambigu, putus Wi-Fi dan profil Public adalah localhost-only. Opsi profil Public memerlukan persetujuan eksplisit untuk jaringan itu. Batasi rule ke interface, IP lokal, profil serta CIDR atau daftar peer yang disetujui. Hentikan iklan dan listener lama saat kebijakan berubah, rekonsiliasi rule, lalu verifikasi gateway sebelum mengumumkan nama. [Windows Firewall](https://learn.microsoft.com/windows/security/operating-system-security/network-security/windows-firewall/rules)
- **Phase E.** Rancang satu instance manager dengan polling terbatas dan log rotasi. Integrasikan startup Docker Desktop pada login dan kebijakan restart container yang sudah ada. Pisahkan hak pengelolaan Windows Firewall dari proses relay dan mDNS bila memungkinkan. Simpan skrip berhak tinggi di lokasi Windows yang hanya dapat diubah administrator dan catat cara menonaktifkan tugas, listener dan rule proyek. `scripts/start-cloud.sh` saat ini memakai `compose start --wait` untuk container yang sudah ada.
- **Phase F.** Uji restart, perubahan DHCP, putus/sambung Wi-Fi, perpindahan subnet, hotspot, jaringan belum disetujui dan LAN tanpa internet. Uji resolusi mDNS dan TLS dari Windows lain, browser Android dan client Nextcloud resmi, login, WebDAV, transfer dan berbagi dengan data uji. Verifikasi tidak ada port data atau monitoring yang terbuka ke LAN. Catat hasil aktual per perangkat. PWA diuji jika tersedia.

Klien baru perlu memasang CA publik mkcert sekali. Dukungan mDNS dan trust CA pengguna perlu diuji pada masing-masing browser serta aplikasi Android. Untuk diagnosis, `curl --resolve nexora.local:443:<IP-LAN-AKTUAL> https://nexora.local/status.php` setelah deployment mempertahankan validasi nama TLS dan melewati resolusi DNS. Periksa unggahan tertunda dan file offline sebelum mengganti akun Nextcloud Android lama. [Resolver Android](https://source.android.com/docs/core/ota/modular-system/dns-resolver) · [Trust CA Android](https://developer.android.com/privacy-and-security/security-config)
