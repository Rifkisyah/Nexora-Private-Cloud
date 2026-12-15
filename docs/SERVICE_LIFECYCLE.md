# Lifecycle layanan

Docker Desktop mulai saat login pengguna Windows sesuai pengaturan host. Kebijakan `unless-stopped` menjalankan kembali container yang memenuhi syarat ketika daemon siap. `bash scripts/start-cloud.sh` menyalakan container yang sudah ada memakai overlay berdasarkan mount Nginx aktual. Gunakan `docker compose ps --all` dengan overlay yang sama untuk memeriksa layanan.

Task kandidat Windows berjalan saat boot dan melakukan probe TLS localhost sambil menunggu Docker siap. Mutex dan `IgnoreNew` membatasi satu instance. Rollback task menghilangkan jalur LAN. Localhost tetap melalui Docker. `status` menampilkan interface, IPv4, profil, persetujuan aktif, status HTTPS dan URL. Log lokal berputar pada 1 MiB dengan tiga arsip. [Otomasi](NETWORK_AUTOMATION.md)
