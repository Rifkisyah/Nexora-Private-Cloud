# Backup terenkripsi dengan Restic

## Arsitektur

Restic berjalan pada host Ubuntu WSL. Skrip host memakai Docker CLI dengan akses yang sudah tersedia. Container pembaca menggunakan image Nextcloud yang aktif, tanpa jaringan atau Docker socket, dan memasang volume aplikasi secara read-only. MariaDB tetap berjalan dan membuat logical dump. Nginx, Redis, jaringan, dan overlay produksi dipertahankan selama backup.

```mermaid
flowchart LR
    db[MariaDB] -->|Logical dump| stage[Staging privat]
    vol[Volume Nextcloud] -->|Tar read-only| stage
    cfg[Compose, konfigurasi, dan kredensial] --> stage
    stage --> restic[Restic pada Ubuntu WSL]
    restic --> repo[(Repository terenkripsi)]
    repo --> restore[Restore staging]
    restore --> clone[Compose recovery terisolasi]
```

`mariadb-dump` memakai akun administratif yang tersedia di environment container. Skrip memeriksa bahwa tabel Nextcloud transaksional dan menyertakan schema, data, trigger, routine, dan event. Tidak ada salinan volume database mentah. Arsip tar aplikasi mempertahankan UID, GID, mode, symlink, ACL, dan extended attributes. Arsip mencakup `data`, `config`, `custom_apps`, `themes`, dan isi volume lainnya yang diperlukan untuk recovery. Aplikasi `files_external` tidak aktif saat audit. Jika diaktifkan, masukkan data eksternal dalam rencana backup terpisah dan sinkronkan recovery point-nya. [Backup Nextcloud 35](https://docs.nextcloud.com/server/stable/admin_manual/maintenance/backup.html)

Arsip infrastruktur mencakup file Compose, overlay, konfigurasi gateway dan cache, dokumentasi, skrip serta `.env`, secret Redis, dan pasangan sertifikat server. Root CA private key, password Restic, repository Restic, backup lama di `backups/`, dan staging tidak termasuk. Manifest menyimpan image ID, digest, project, jaringan, mount, checksum dan durasi jeda tanpa nilai kredensial. Untuk mempertahankan CA setelah kerusakan host, simpan CA private key secara terpisah pada media terenkripsi dengan akses terbatas. Root CA publik dan CA private key memiliki kebijakan distribusi yang berbeda.

## Instalasi dan inisialisasi

Gunakan `restic` dari repository resmi Ubuntu setelah instalasinya disetujui. Kandidat paket saat audit adalah `0.18.1-3ubuntu1`. Periksa versi aktual dengan `restic version` setelah pemasangan. Skrip tidak memasang paket atau menarik image. Default repository adalah `$HOME/private-cloud-backup-repo`. Default password file adalah `$HOME/.config/private-cloud-backup/restic-password` dengan izin `600` dan password yang dihasilkan secara acak. Salin password sebagai recovery secret ke pengelola password atau media terenkripsi yang disimpan terpisah dari repository. [Restic](https://restic.readthedocs.io/)

```bash
scripts/backup/restic.sh init
scripts/backup/restic.sh backup
scripts/backup/restic.sh list
scripts/backup/restic.sh status
```

`init` membuka repository yang sudah ada dengan password lama. Inisialisasi baru hanya berjalan pada direktori kosong. `RESTIC_REPOSITORY`, `RESTIC_PASSWORD_FILE`, `BACKUP_STATE_DIR`, dan `BACKUP_CA_FILE` dapat disetel pada environment shell. Lokasi state default adalah `~/.local/state/private-cloud-backup`. Gunakan lokasi state yang sama untuk operasi rutin dan scheduler. File `.env` Compose tetap dibaca Docker Compose melalui mekanisme normal. Skrip backup tidak menjalankannya sebagai skrip shell.

Repository dapat disimpan pada filesystem WSL, drive Windows terpisah, atau SSD/HDD eksternal yang terpasang dan dapat ditulis WSL. Skrip memerlukan ownership user dan mode `700` untuk direktori repository/state serta `600` untuk file password. Untuk drive Windows, verifikasi kemampuan metadata izin WSL dan ACL pada sisi Windows. Simpan state staging di filesystem Linux agar permission diverifikasi. Direktori WSL dan drive Windows yang berada pada SSD fisik yang sama berbagi risiko kerusakan perangkat. Salinan terpisah memerlukan media fisik lain.

## Konsistensi, waktu henti, dan incremental backup

1. Skrip memeriksa metadata service aktif, volume, kesehatan, port, status Nextcloud, filesystem, dan kapasitas disk Windows. Overlay HTTPS dan LAN dipilih berdasarkan binding yang aktif. Tidak ada command `up` untuk produksi pada skrip backup. Status HTTPS diperiksa dengan root CA publik dan validasi sertifikat aktif.
2. `flock` mengunci operasi. Jika Cron aktif, skrip menghentikannya secara graceful, kemudian menghentikan Apache. Skrip tidak mengubah flag maintenance mode pengguna. Saat kedua proses berhenti, skrip mengambil logical dump dan arsip volume dalam jendela yang sama. Status pengguna dan waktu henti nyata dicatat.
3. Skrip menyalakan kembali Apache dan memeriksa status, termasuk mode maintenance sebelumnya, lalu menyalakan kembali Cron jika sebelumnya berjalan. Restic menulis repository setelah jendela jeda selesai. Jika backup gagal, trap berusaha memulihkan layanan, membersihkan file staging yang dibuat untuk run itu, dan mencatat status gagal. `SIGKILL`, mati listrik, atau kegagalan Docker dapat mencegah trap. Dalam kondisi itu periksa status kontainer dan jurnal sebelum menghapus staging privat.
4. Restic memakai staging dengan nama dan path tetap agar pengelompokan konsisten. Tar tidak dikompresi di sumber sehingga perubahan dapat dideduplikasi oleh Restic. Snapshot memakai tag `pending` selama proses backup, kemudian diubah ke `recovery-point` setelah proses sukses dan manifest yang dibaca dari repository cocok. Kegagalan membaca sebagian sumber tidak menghasilkan recovery point yang dipublikasikan. Backup berulang dapat menghemat ruang melalui deduplication, tetapi besar arsip, byte yang ditambahkan, dan durasi harus diukur. [Perilaku backup Restic](https://restic.readthedocs.io/en/stable/040_backup.html)

## Integritas, restore, dan retensi

```bash
scripts/backup/restic.sh check
scripts/backup/restic.sh check --read-data
scripts/backup/restic.sh retention
scripts/backup/restic.sh restore "$snapshot_id" "$HOME/private-cloud-restore-test"
scripts/backup/restic.sh restore-test "$snapshot_id"
```

`check` memverifikasi struktur repository. `check --read-data` membaca seluruh pack dan memerlukan tambahan waktu, I/O, dan CPU. `restore` menerima snapshot dari daftar recovery point dan hanya menulis ke direktori baru. `restore-test` menyimpan hasil di state privat dan menjalankan clone internal tanpa port host atau cron. Clone memulihkan logical dump dan volume aplikasi, memeriksa checksum serta metadata file sampel, menjalankan OCC, dan berhenti setelah pengujian. Arsip hasil restore dan volume clone dipertahankan untuk inspeksi. [Prosedur disaster recovery](DISASTER_RECOVERY.md)

`retention` hanya menampilkan `--dry-run` untuk `7 daily`, `4 weekly`, `3 monthly`. Filter tag `private-cloud,recovery-point`, group `host,paths`, dan tag `keep` membatasi kebijakan. Snapshot pending dan recovery point proyek lain berada di luar filter. Untuk menghapus snapshot, tinjau dry-run, pastikan snapshot penting memiliki tag `keep`, dan dapatkan persetujuan. Pisahkan operasi `prune` dari backup rutin dan jalankan `check` sesudah penghapusan yang disetujui. [Retensi Restic](https://restic.readthedocs.io/en/stable/060_forget.html)

## Jadwal dan troubleshooting

Targetnya adalah backup harian pukul 02.00 dan pemeriksaan struktur setiap Minggu pukul 04.00 WIB. Penjadwal Windows dipilih untuk memulai command di WSL, dengan asumsi pengguna Windows login dan Docker Desktop siap. Pemeriksaan observasi menemukan proses systemd di lingkungan WSL, tetapi shell audit bukan PID 1 systemd. Mengaktifkan timer systemd atau Linux Cron tidak menjamin backup saat distro atau host tidak berjalan. Task Scheduler memakai `StartWhenAvailable` dan `IgnoreNew`, serta lock skrip untuk run paralel. Pemeriksaan full data dan restore bulanan dijadwalkan terpisah setelah waktu disetujui. [Systemd di WSL](https://learn.microsoft.com/windows/wsl/wsl-config)

Gunakan [template PowerShell](../scripts/backup/register-windows-tasks.ps1) terlebih dahulu tanpa `-Enable`. Isi `-Distribution Ubuntu -LinuxUser office -ProjectDirectory /home/office/private-cloud`. Pastikan zona Windows `SE Asia Standard Time`. Berikan `-Enable` hanya setelah persetujuan untuk mendaftarkan dua task dengan nama unik, dan pastikan tidak ada cron atau timer lain yang menjalankan skrip yang sama. Scheduled task mewarisi default path repository, password, dan state. Gunakan wrapper lokal yang berizin terbatas bila perlu mengatur path lain. Task tidak dapat berjalan ketika Windows mati. Jika run terlewat atau Docker belum siap saat host hidup, periksa `status` dan jalankan ulang backup saat layanan tersedia.

Jika `Repository access validation failed`, periksa mount media, ownership dan password asli tanpa mencetak secret. Jika state menyisakan arsip setelah proses mati paksa, verifikasi terlebih dahulu bahwa tidak ada run aktif dan aplikasi serta Cron pulih, lalu bersihkan hanya arsip sementara yang diketahui. Jangan memasukkan direktori restore atau backup lama ke sumber backup. Jika snapshot baru tertahan sebagai `pending`, telaah kegagalan dan ambil ulang backup. Setiap log operasi dicatat maksimal sekitar 1 MiB sebelum rotasi satu generasi.
