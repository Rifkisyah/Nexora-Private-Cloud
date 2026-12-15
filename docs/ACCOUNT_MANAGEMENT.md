# Pendaftaran dan pengelolaan akun Nexora

Nexora menggunakan akun Nextcloud yang sama untuk browser, klien desktop, dan Android. Tombol **Daftar akun** pada layar masuk membuka formulir Registration Nextcloud di tab baru. Setelah menyelesaikan verifikasi email dan memperoleh persetujuan jika diminta, pengguna kembali ke Nexora dan memilih **Masuk dengan Nextcloud**. [Aplikasi Registration](https://apps.nextcloud.com/apps/registration)

## Mengaktifkan pendaftaran

1. Siapkan backup Nextcloud yang dapat dipulihkan dan coba alur ini di stack uji dengan proyek, volume, serta port tersendiri. [Panduan pemulihan](DISASTER_RECOVERY.md)
2. Di Nextcloud, konfigurasikan SMTP dan kirim email uji. Pasang aplikasi **Registration** dengan versi yang mendukung versi Nextcloud terpasang. Buka setelan Registration, pilih grup pengguna biasa jika diperlukan, dan aktifkan persetujuan admin jika pendaftaran perlu ditinjau. Gunakan daftar domain email yang diizinkan bila organisasi memiliki domain yang sesuai. [Rilis Registration](https://apps.nextcloud.com/apps/registration/releases)
3. Atur `NEXORA_REGISTRATION_ENABLED=true` di `.env`. Publikasikan versi Nexora yang memuat perubahan ini melalui overlay frontend yang digunakan. Validasi rencana Compose, pastikan target restart terbatas pada Nexora, dan dapatkan persetujuan untuk perubahan image serta pembuatan ulang container yang direncanakan. [Prosedur deployment](FRONTEND_TESTING.md#rollout-produksi-13-desember-2026)
4. Dari browser tanpa sesi, pilih **Daftar akun** dan ikuti verifikasi email. Dengan persetujuan manual, akun muncul sebagai **Nonaktif** setelah pendaftaran selesai. Admin membuka **Pengaturan → Kelola akun Nextcloud**, mencari akun, dan memilih **Aktifkan**. Uji login serta akses file dari akun tersebut.

Nilai `false` menyembunyikan tombol Nexora. Untuk menghentikan pendaftaran melalui URL Nextcloud juga, nonaktifkan aplikasi Registration di Nextcloud. Pertahankan data akun yang sudah dibuat saat melakukan rollback. Jika pembaruan Nexora perlu dibatalkan, pulihkan image Nexora sebelumnya dengan prosedur deployment yang sama.

## Panel akun

Anggota grup `admin` Nextcloud membuka **Pengaturan → Kelola akun Nextcloud**. Panel menyediakan pencarian akun, pembuatan akun, perubahan nama tampilan, email, kuota dan kata sandi pengguna, pengaturan keanggotaan grup, aktivasi, penonaktifan, serta penghapusan. Tambah atau lepas keanggotaan `admin` untuk mengubah peran. Penghapusan meminta ID akun sebagai konfirmasi dan mengikuti penghapusan data oleh Nextcloud. [Pengelolaan akun Nextcloud](https://docs.nextcloud.com/server/stable/admin_manual/configuration_user/user_configuration.html)

Gateway memeriksa grup admin dari Nextcloud pada setiap permintaan panel. Perubahan memerlukan sesi Nexora, Origin yang cocok, token CSRF, serta konfirmasi kata sandi admin melalui API Nextcloud. Kata sandi konfirmasi hanya digunakan selama permintaan. Kebijakan 2FA atau autentikasi server dapat menolak konfirmasi melalui API. Gunakan tombol **Buka panel Nextcloud** untuk menyelesaikan tindakan lewat sesi browser Nextcloud dalam kondisi itu. Panel Nexora melindungi admin dari penghapusan, penonaktifan, dan pencabutan peran sendiri. Pengaturan admin grup yang didelegasikan dan pembuatan grup baru tersedia di panel Nextcloud. [API pengguna](https://docs.nextcloud.com/server/stable/admin_manual/configuration_user/user_provisioning_api.html)

Sebelum rollout, periksa bahwa pengguna biasa tidak dapat membaca daftar akun atau mengirim perubahan, pencabutan peran admin segera menolak permintaan baru, dan penonaktifan mencegah login kembali. Uji perubahan kuota serta grup dari kedua antarmuka. Gunakan akun dan file uji untuk memeriksa penghapusan.

Validasi konfigurasi Compose, kompilasi sintaks Python, dan bundel frontend dengan esbuild lulus. Build Vite dan pengujian gateway memerlukan runtime Node.js Linux serta dependensi Python yang belum tersedia di sesi pengembangan ini. Pengujian terhadap Nextcloud aktif dan pengiriman email pendaftaran masih menunggu pengujian di stack terisolasi.
