# Autentikasi Nexora Cloud

Nexora Cloud memakai Nextcloud Login Flow v2. Pengguna masuk dan memberi akses di halaman Nextcloud dengan akun masing-masing. FastAPI mengambil app password khusus client, memverifikasi profil pengguna, lalu membuat sesi aplikasi.

```mermaid
sequenceDiagram
    actor U as Pengguna
    participant B as Browser
    participant N as Nginx HTTPS
    participant G as FastAPI
    participant C as Nextcloud
    U->>B: Pilih Masuk dengan Nextcloud
    B->>N: POST login/start
    N->>G: Origin dan Host yang disetujui
    G->>C: POST /index.php/login/v2
    C-->>G: URL login, endpoint dan token poll
    G-->>B: Cookie transaksi, URL grant, dan CSRF
    U->>C: Buka URL, masuk, lalu berikan akses
    loop Satu polling aktif per transaksi
        B->>G: POST login/poll dengan cookie serta CSRF
        G->>C: POST poll dengan token server-side
        C-->>G: 404 pending atau kredensial client sekali pakai
    end
    G->>C: GET OCS current user untuk ID kanonis
    G-->>B: Cookie sesi baru, profil, dan CSRF sesi
    B->>G: GET files dengan cookie sesi
    G->>C: PROPFIND dengan app password akun
    U->>B: Keluar
    B->>G: POST logout dengan CSRF
    G->>G: Cabut sesi lokal
    G->>C: DELETE app password client
    G-->>B: Hapus cookie dan laporkan status pencabutan
```

1. Gateway menerima POST jika `Origin` sama dengan origin yang disetujui dan cocok dengan Host yang dilayani. Cookie transaksi mengikat polling ke browser yang memulai login. Polling dan pembatalan juga memerlukan token CSRF transaksi.
2. BFF meminta login ke origin Nextcloud yang dikonfigurasi. BFF memvalidasi origin, bentuk URL, path grant dan satu dari dua path polling Nextcloud yang dikenal. Browser menerima URL grant pada origin Nexora yang sedang dipakai, sehingga HTTPS LAN memakai alamat yang dapat dijangkau perangkat itu. Koneksi BFF selalu memakai origin upstream tetap dengan TLS tervalidasi. Nextcloud web account dan BFF session memiliki cookie masing-masing.
3. Respons Nextcloud 404 selama polling berarti **pending** dalam jendela 10 menit. UI meminta polling setiap tiga detik. Aplikasi menandai transaksi kedaluwarsa ketika TTL habis dan mendukung pembatalan lokal. Nextcloud tidak mengirim status pembatalan khusus dalam flow ini. Bila tab grant ditutup, gunakan Batalkan atau tunggu expiry.
4. Nextcloud mengembalikan kredensial sekali. Gateway memverifikasi origin yang dikembalikan serta mengambil ID kanonis dari OCS current user. Login name dipakai untuk Basic auth upstream dan ID kanonis untuk path DAV.
5. Jika login sukses, cookie transaksi dihapus dan ID sesi baru diterbitkan. Saat keluar, sesi lokal dihapus sebelum usaha revoke app password. Jika pencabutan upstream gagal, buka Nextcloud **Pengaturan pribadi → Keamanan → Perangkat & sesi**, lalu cabut akses client Nexora. Gunakan cara yang sama jika grant selesai setelah pembatalan atau sesi hilang karena gateway restart.

Login Flow mempertahankan autentikasi dan kebijakan akun Nextcloud, termasuk langkah tambahan yang dikonfigurasi pada server. Verifikasi manual diperlukan jika deployment menggunakan 2FA, SSO, atau allowlist User-Agent. [Login Flow v2 dan pencabutan app password](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/LoginFlow/index.html)
