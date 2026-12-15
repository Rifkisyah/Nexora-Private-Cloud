# Responder mDNS Windows

Kandidat menjalankan `python-zeroconf` pada Windows dengan `IPVersion.V4Only` dan satu alamat lokal adapter fisik terpilih. UDP 5353 dibatasi ke interface tersebut oleh rule proyek. Record A memakai `nexora.local` sebagai nama server DNS-SD. `Nexora Cloud._https._tcp.local.` mengiklankan port gateway yang sedang dipakai. Query A langsung merupakan kriteria rollout. Avahi di WSL NAT berada di sisi jaringan yang berbeda. [python-zeroconf](https://python-zeroconf.readthedocs.io/en/stable/api.html) · [WSL networking](https://learn.microsoft.com/windows/wsl/networking)

Library multicast dapat membuka socket penerima UDP pada wildcard untuk menerima tujuan multicast. Join dan pengiriman dibatasi ke adapter yang dipilih, dengan rule UDP untuk executable, interface, profil dan subnet proyek. Tinjau socket aktual dan rule inbound lain sebelum mengaktifkannya. Installer meminta persetujuan eksplisit untuk socket multicast tersebut. Relay HTTPS tetap bind ke satu IPv4. [Otomasi dan persetujuan](NETWORK_AUTOMATION.md#windows-dan-penggunaan-sehari-hari)

API native Windows `DnsServiceRegister` menerima nama host, IPv4 dan index interface dalam registrasi DNS-SD. Audit host belum dapat membuktikan perilaku record A langsung dan deteksi konflik dengan API native tersebut. Kandidat memakai zeroconf karena pemilihan interface dan listener record dapat diperiksa dari aplikasi. Tiga query A dan AAAA mendeteksi nama yang sudah dipakai sebelum registrasi. Listener memantau record yang bertentangan setelah registrasi. Konflik menghentikan relay serta pengumuman, dan memerlukan penyelesaian konflik sebelum mengaktifkan kembali manager pada jaringan yang sama. Probe awal kandidat belum membuktikan penyelesaian konflik serentak sesuai RFC pada dua mesin yang mulai bersamaan. Uji ini wajib sebelum rollout. [API Windows](https://learn.microsoft.com/windows/win32/api/windns/nf-windns-dnsserviceregister) · [RFC 6762](https://www.rfc-editor.org/rfc/rfc6762.html)

Saat pindah alamat, manager menutup sesi relay dan menarik registrasi lama sebelum membuka listener baru. Deregistrasi berusaha mengirim goodbye. Jika adapter sudah putus atau task dihentikan paksa, cache klien mengikuti TTL kandidat 30 detik, dengan perilaku cache yang diperiksa pada perangkat nyata.

Sesudah startup kandidat di jaringan uji, gunakan klien lain pada link yang sama dengan CA publik dan dependensi yang disetujui. Perintah ini meminta record A secara langsung dan menguji HTTPS dengan SNI serta hostname yang benar.

```bash
python scripts/network/network-manager.py test --interface-ip CLIENT_IPV4 \
  --expected-ip SERVER_IPV4 --ca /path/to/rootCA.pem
```

Ulangi setelah DHCP, putus/sambung Wi-Fi dan saat ada responder dengan record berbeda pada hostname yang sama. Catat jawaban A, alamat lama setelah TTL dan hasil HTTPS dari Windows serta Android. [Matriks penerimaan](TESTING.md#matriks-penerimaan-task-05c)
