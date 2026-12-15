# Pengelolaan file Nexora

Kandidat Phase C1 menyediakan tombol tiga titik di daftar dan grid, klik kanan, serta dialog dengan kontrol keyboard. Pada layar sentuh, dialog mengikuti tata letak lembar aksi dari bawah. Form tujuan menggunakan breadcrumb, daftar folder, filter nama lokal dan pembuatan folder. File dapat dibuka untuk melihat pratinjau, detail, riwayat versi, atau panel berbagi. [Sistem desain](DESIGN_SYSTEM.md)

Kotak centang di **File Saya** memilih hingga 50 item per folder pada tampilan daftar maupun grid. Pilihan tetap tersedia saat filter nama atau tampilan diganti. Bar tindakan menawarkan pindah, salin, dan hapus. Hapus memerlukan konfirmasi. Setiap item diproses berurutan dan dialog menampilkan hasil masing-masing, termasuk item yang dilewati atau belum dijalankan. Operasi yang sudah berhasil tetap tersimpan jika item lain gagal. Pilihan yang gagal dapat dicoba lagi setelah izin atau lokasi diperiksa.

Untuk memilih tujuan dengan menelusuri folder, gunakan **Salin untuk ditempel** atau **Potong** dari menu item atau pilihan banyak item. Buka folder tujuan, pilih **Tempel di sini**, lalu konfirmasi. File yang dipotong keluar dari clipboard Nexora setelah berhasil dipindahkan. Clipboard tersedia selama sesi Nexora aktif.

Pencarian nama, filter jenis atau favorit, dan urutan nama, waktu perubahan, atau ukuran tersedia langsung di **File Saya**. Nama berangka memakai urutan natural, misalnya Foto 2 sebelum Foto 10. Opsi **Folder dulu** dapat dimatikan. Hasil hanya berasal dari metadata anak langsung folder aktif dan perubahan kontrol tidak mengirim permintaan baru. **Pilih hasil** menambahkan item yang terlihat sampai batas 50. Unduhan file yang diizinkan juga dapat dimulai dari dialog detail. Buka **Pohon folder** di sidebar untuk melihat susunan folder. Panah di setiap baris membuka atau menutup subfolder. Nama folder membuka isi lokasi tersebut. Di layar kecil, pohon folder tersedia melalui tombol di header. Gunakan ikon pencarian pada header untuk mencari nama di seluruh folder akun, atau halaman **Terbaru** untuk melihat file terakhir diubah. **Tempat sampah** dapat dibuka dari sidebar atau toolbar **File Saya** untuk memulihkan file dan folder.

| Aksi | Perilaku kandidat |
| --- | --- |
| Folder baru | `MKCOL` pada tujuan dan izin `K` pada induk. |
| Rename, move, copy | `MOVE` atau `COPY` dengan `Overwrite: F` dan tujuan relatif dalam akun yang sama. Folder tidak dapat dipindahkan atau disalin ke bawah dirinya sendiri. |
| Download file | `GET` WebDAV dengan streaming, sebagai lampiran. Gateway meneruskan satu byte range bila diminta. |
| Download folder | `GET` dengan `Accept: application/zip`. Server menangani ZIP dan gateway memeriksa MIME respons. |
| Hapus | Konfirmasi UI dan `DELETE` WebDAV biasa. Nextcloud menentukan apakah item masuk Trash Bin berdasarkan aplikasi serta kebijakan yang aktif. |
| Favorit | `PROPPATCH` mengubah `oc:favorite`. Gateway memeriksa status properti pada respons 207. Daftar tetap menggunakan WebDAV REPORT Phase B. |
| Refresh | Tombol di folder, invalidasi cache setelah mutasi, serta revalidasi saat jendela kembali aktif atau koneksi kembali. |

Jika upstream menjawab 412 dan gateway dapat melihat bahwa tujuan sudah ada, pengguna dapat melewati item, mengisi nama lain, atau mencoba nama bersufiks lewat **Simpan keduanya**. Setiap percobaan tetap memakai `Overwrite: F`. Dukungan Replace untuk MOVE/COPY masih memerlukan verifikasi bahwa Nextcloud menegakkan kondisi versi pada tujuan sebelum penggantian. C1 menyediakan pilihan nama alternatif selama verifikasi itu tertunda. Untuk ETag sumber kuat, gateway membandingkan metadata terbaru dan meneruskan `If-Match`. Cakupan perlindungan pada saat eksekusi bergantung pada upstream. [Operasi WebDAV Nextcloud](https://docs.nextcloud.com/server/stable/developer_manual/client_apis/WebDAV/basic.html) · [Keamanan operasi file](FILE_SECURITY.md)

Nextcloud menyimpan setiap perubahan. Daftar dan metadata memakai cache memori React Query berdasarkan cakupan sesi, dengan refetch saat fokus, reconnect dan pembaruan manual. Tidak ada polling listing atau sinkronisasi filesystem pada C1. Verifikasi lewat web Nextcloud, klien Android dan desktop tercantum di [pengujian frontend](FRONTEND_TESTING.md).

```mermaid
flowchart LR
    browser[React dan TanStack Query] -->|HTTPS dengan cookie sesi| proxy[Nginx]
    proxy -->|API Nexora| gateway[FastAPI]
    gateway -->|WebDAV dengan app password akun| nc[Nextcloud]
    official[Aplikasi resmi Nextcloud] -->|HTTPS| proxy
    proxy -->|Rute Nextcloud| nc
```

```mermaid
sequenceDiagram
    actor U as Pengguna
    participant R as Nexora
    participant G as Gateway
    participant N as Nextcloud
    U->>R: Pilih item dan tindakan
    loop Satu permintaan per item
        R->>G: POST dengan sesi, CSRF, path dan ETag jika tersedia
        G->>N: PROPFIND sumber dan induk tujuan sesuai aksi
        G->>N: MOVE, COPY atau DELETE
        N-->>G: Status DAV
        G-->>R: Hasil atau kode error
        opt Tujuan sudah ada
            R-->>U: Lewati, ganti nama, atau simpan keduanya
            U->>R: Pilih resolusi
        end
    end
    R->>G: Muat ulang metadata
    R-->>U: Hasil per item
```
