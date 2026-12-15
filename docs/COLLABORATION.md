# Kolaborasi Nexora

Dari menu **Kolaborasi**, buka **Tim**, **Pesan dan kontak**, atau **Notifikasi**. Nexora memakai akun dan izin Nextcloud yang sama di setiap tampilan.

## Tim dan pembagian kerja

Pilih **Buat tim**, lalu jenis **Bisnis**, **Proyek**, **Tugas kelompok**, atau **Komunitas**. Tab **Anggota** menampilkan peran Nextcloud Teams. Pemilik atau admin dapat mengelola peran sesuai izin server. Moderator dapat menambahkan anggota sesuai kebijakan tim. Anggota dapat ikut bekerja pada sumber daya yang dibagikan kepada tim.

- **Percakapan** memakai ruang privat Nextcloud Talk yang ditujukan untuk tim. Admin atau pemilik menyiapkan ruang pertama kali. Tombol **Buka rapat di Talk** membuka ruang tersebut untuk panggilan video atau audio dengan kontrol bawaan Talk.
- **Tugas** memakai papan Deck bersama. Papan awal memuat kolom yang disesuaikan dengan jenis tim, kolom pengerjaan, dan kolom selesai. Tugas dapat diberi penanggung jawab, tenggat, serta dipindahkan antarstatus.
- **Jadwal** memakai kolom Agenda pada papan bersama. Untuk undangan kalender, acara berulang, atau pengaturan kalender pribadi, buka **Calendar** dari tab Jadwal.
- Untuk membagikan file atau folder ke tim, buka panel **Berbagi** di File Saya dan pilih **Tim**. Nextcloud menerapkan izin baca atau edit dan akses sesuai keanggotaan.

## Kontak, pesan, dan pemberitahuan

**Cari kontak** mencari akun Nextcloud yang tersedia sesuai kebijakan pencarian pengguna. Pilih **Mulai pesan** untuk membuat atau membuka percakapan pribadi, termasuk dengan orang di luar tim. Percakapan yang dibuat tersimpan di Talk. Tautan **Buka buku alamat** mengarah ke Contacts. Dari percakapan, **Bagikan berkas** membuka pemilih file atau folder yang sudah ada di akun.

**Kotak masuk** menampilkan pemberitahuan dari Nextcloud. **Aktivitas** menampilkan perubahan file, termasuk edit dan hapus yang dicatat berdasarkan izin dan pengaturan aktivitas akun. Gunakan **Pengaturan pemberitahuan** untuk memilih jenis peristiwa yang ingin diterima. Lencana di header mencakup kotak masuk dan aktivitas baru sejak terakhir dibuka di browser tersebut.

## Profil

Di **Pengaturan → Profil Nextcloud**, **Ubah foto profil** dan **Ubah email** membuka pengaturan pribadi Nextcloud. **Ubah kata sandi** membuka pengaturan keamanan. Perubahan dan konfirmasi ulang dilakukan pada halaman Nextcloud.

Jika kebijakan server menyediakan folder khusus tim, tombol **Folder tim** membuka lokasi tersebut dari halaman tim.

## Operasi

Instalasi yang diperiksa mengaktifkan Teams, Talk, Deck, Calendar, Contacts, Activity dan Notifications. Nexora menggunakan kredensial aplikasi per sesi untuk API kolaborasi. Data tetap di Nextcloud dan mengikuti kebijakan backup, retensi, dan izin aplikasi yang bersangkutan. Gateway tidak menambah volume atau database khusus kolaborasi. Saat rollback image Nexora, data tim dan percakapan tetap dapat diakses melalui aplikasi Nextcloud yang mengelolanya.

Jenis tim dan referensi ruang Talk tersimpan pada baris pertama deskripsi tim di Nextcloud. Pertahankan baris tersebut jika deskripsi diedit dari aplikasi bawaan. Agenda Nexora adalah kolom khusus di papan Deck. Acara Calendar dengan undangan tetap dibuat dari Calendar. [Nextcloud Teams](https://docs.nextcloud.com/server/stable/user_manual/en/groupware/contacts.html) · [API Talk](https://nextcloud-talk.readthedocs.io/en/stable/conversation/) · [API Deck](https://github.com/nextcloud/deck/blob/main/docs/API.md) · [API Activity](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/activity-api.html)

## Hasil pengujian kandidat

Clone Nextcloud menggunakan dua akun sintetis dengan versi aplikasi Talk dan Deck yang sama seperti instalasi aktif. Daftar pengguna, pesan langsung, pembuatan tim privat, penolakan akses nonanggota, pengelolaan anggota dan peran, ruang Talk tim, akses papan dari akun anggota, penugasan, perpindahan kartu, agenda, berbagi file ke tim dan obrolan, serta umpan pemberitahuan lulus. Skenario berbagi terpisah memverifikasi bahwa perubahan dan penghapusan berkas uji muncul di Aktivitas akun penerima.

Edge menampilkan ruang tim, anggota, pesan, tugas, jadwal, pemberitahuan, dan akses profil pada lebar 320, 390 dan 1440 piksel. Pemeriksaan Talk mencakup pengiriman pesan dan URL ruang rapat. Panggilan dengan kamera dan mikrofon belum diuji.

Build TypeScript dan Vite lulus. Suite gateway lulus 24 pengujian dan regresi browser File Saya lulus 16 pengujian. Dry-run Compose hanya menargetkan pembuatan ulang Nexora.


## Rollout produksi

Setelah persetujuan, image kandidat dengan ID `sha256:7d6d535e471147d0bcb47cab5117f0cc75d884afde6bb7553571fd966d1ff4e7` dipasang sebagai `private-cloud-nexora:phase-c1`. Nexora berstatus healthy. Pemeriksaan HTTPS lulus di `https://localhost:8443` dan `https://192.168.0.160:8443`, mencakup bundle Kolaborasi, rute tim, pesan dan notifikasi, penolakan API tanpa sesi, inisiasi dan pembatalan Login Flow, serta status Nextcloud, WebDAV dan OCS. Operasi terautentikasi diverifikasi dengan dua akun sintetis di clone.

ID serta jaringan container Nginx, Nextcloud, MariaDB, Redis, dan Cron cocok dengan pemeriksaan sebelum rollout. Mount volume Nextcloud dan MariaDB juga cocok. Untuk rollback frontend, image sebelumnya tersedia sebagai `private-cloud-nexora:phase-c1-before-collaboration` dengan ID `sha256:acfcf1397d401fe297d936507566c07b984a8eba6c4735bfc76926990ac36450`. Gunakan tag tersebut untuk memulihkan referensi `phase-c1`, periksa dry-run Compose, lalu buat ulang Nexora saja.
