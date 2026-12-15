# Pedoman pengembangan Private Cloud Storage

## Lingkup

- Gunakan Nextcloud untuk penyimpanan dan berbagi file. Fokus pengembangan pada infrastruktur dan operasinya.
- Pertahankan kompatibilitas dengan Windows 11, Ubuntu di WSL 2, Docker Desktop, dan Docker Compose. Pilih komponen open-source yang dapat berjalan lokal tanpa hosting, API berbayar, atau langganan tambahan.
- Tulis penjelasan dan dokumentasi dalam bahasa Indonesia. Gunakan bahasa Inggris untuk nama file, variabel, dan konfigurasi teknis.

## Perlindungan data dan akses

- Jangan menghapus container, database, atau volume yang sudah ada tanpa persetujuan. Jangan jalankan `docker compose down -v`.
- Minta persetujuan sebelum mengganti versi image, meng-upgrade Nextcloud, atau membuka layanan ke internet. Periksa apakah rencana Compose akan membuat ulang container yang ada sebelum menjalankannya.
- Simpan kredensial lokal di `.env` dengan izin `600` selama konfigurasi saat ini masih digunakan. Jangan tampilkan nilainya dalam keluaran perintah, log, tangkapan layar, atau Git. Gunakan `.env.example` untuk placeholder.
- Gunakan `docker compose config --quiet` untuk validasi dan format keluaran yang memilih field aman untuk `docker inspect`. Keluaran lengkap kedua perintah dapat memuat kredensial.
- Pertahankan publikasi aplikasi di loopback dan akses database melalui jaringan Compose. Sebelum mengubah definisi jaringan atau volume, cocokkan nama proyek dan mount aktual dengan deployment.

## Cara kerja

1. Baca [arsitektur](docs/ARCHITECTURE.md), [panduan setup](docs/SETUP.md), dan [roadmap](docs/TASKS.md). Tetapkan perubahan, alasan teknis, cara uji, serta langkah pemulihan sebelum menyentuh runtime.
2. Pisahkan konfigurasi berdasarkan komponen saat komponennya diperkenalkan. Pertahankan `docker-compose.yml` sebagai titik masuk stack dasar. Ukur CPU dan RAM pada beban representatif sebelum menentukan batas resource untuk WSL 2.
3. Untuk perubahan yang memengaruhi data atau ketersediaan layanan, siapkan backup yang dapat dipulihkan dan uji restore di proyek terpisah dengan volume serta port berbeda.
4. Setelah tiap tahap, validasi Compose, periksa status layanan, jaringan dan mount yang terdampak, lalu uji fungsi Nextcloud yang relevan. Catat hasil, keterbatasan pemeriksaan, dan alasan perubahan pada dokumentasi.

Tahap audit awal terbatas pada pemeriksaan baca saja dan dokumentasi. Langkah yang mengubah runtime dicatat sebagai pekerjaan tahap berikutnya.
