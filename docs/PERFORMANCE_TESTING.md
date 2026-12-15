# Pengujian performa penyimpanan

## Baseline audit C1

| Pengukuran 13 Desember 2026 | Status | Hasil |
| --- | --- | --- |
| RAM WSL saat audit | PASS | 6,6 GiB total, 5,2 GiB tersedia, swap 2,0 GiB. Ini satu sampel keadaan lingkungan kerja. |
| Ruang filesystem Windows dan WSL | PASS | Mount `C:` sekitar 95 GiB tersedia dari 476 GiB. Filesystem virtual WSL sekitar 949 GiB tersedia. Kapasitas efektif volume Nextcloud dan ruang untuk staging backup masih perlu diukur pada deployment. |
| Sampel idle dan beban per layanan, versi efektif PHP, kuota akun serta kapasitas volume Nextcloud | NOT TESTED | Docker API dan koneksi loopback tidak tersedia dari sesi audit ini. |
| Durasi transfer, kecepatan, progres dan puncak CPU/RAM | NOT TESTED | Tidak ada transfer ke Nextcloud selama audit C1 ini. |

## Matriks pengukuran clone

Mulai pada C2 setelah validasi C1. Gunakan file sintetis berukuran 0 B, 1 MiB, 10 MiB, 100 MiB dan 500 MiB secara bertahap. Periksa kuota akun uji, kapasitas SSD, ruang volume Nextcloud dan lokasi sementara sebelum menaikkan ukuran. Catat batas proxy, web SAPI PHP dan batas kuota efektif.

Untuk setiap ukuran, rekam durasi, throughput, hasil checksum SHA-256 sumber dan unduhan, puncak CPU dan RAM Nexora/Nextcloud/Nginx, serta pemakaian disk sebelum dan sesudah. Ulangi pada batas paralelisme kandidat. Ukur juga waktu hingga final assembly, pembatalan, retry, kuota habis, dan cleanup collection. Gunakan `docker stats` atau monitoring yang tersedia. [Prosedur uji clone](FRONTEND_TESTING.md#phase-c1)
