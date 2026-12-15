#!/usr/bin/env python3
"""Acceptance checks against an existing isolated Nexora C1 clone."""

import argparse
import hashlib
import ssl
import sys
import time
import webbrowser
from contextlib import ExitStack
from getpass import getpass
from io import BytesIO
from urllib.parse import quote, urlsplit
from uuid import uuid4
from zipfile import ZipFile

import httpx

API = "/nexora-cloud/api/v1"
MIB = 1024 * 1024
BLOCK = 256 * 1024
SHARES = "/ocs/v2.php/apps/files_sharing/api/v1/shares"


class CheckFailed(Exception):
    pass


def check(condition, label):
    if not condition:
        raise CheckFailed(label)


def expect(response, status, label):
    check(response.status_code in status, f"{label} · HTTP {response.status_code}")
    return response


def json_data(response, label):
    try:
        data = response.json()
    except ValueError:
        raise CheckFailed(f"{label} · respons JSON tidak valid") from None
    check(isinstance(data, dict), f"{label} · respons JSON tidak valid")
    return data


def ocs(client, method, route, **kwargs):
    response = expect(client.request(
        method, route, params={"format": "json"},
        headers={"OCS-APIRequest": "true", "Accept": "application/json"}, **kwargs,
    ), (200,), "OCS")
    envelope = json_data(response, "OCS").get("ocs", {})
    meta = envelope.get("meta", {})
    check(meta.get("status") == "ok" and str(meta.get("statuscode")) in ("100", "200"), "OCS · status operasi gagal")
    return envelope["data"]


def authorize(client, origin, label):
    response = expect(client.post(API + "/auth/login/start", headers={"Origin": origin}), (200,), "Mulai Login Flow")
    flow = json_data(response, "Login Flow")
    login_url = flow["login_url"]
    url = urlsplit(login_url)
    check(f"{url.scheme}://{url.netloc}" == origin and not url.query and not url.fragment
          and url.path.startswith(("/login/v2/flow/", "/index.php/login/v2/flow/")), "URL Login Flow di luar clone")
    headers = {"Origin": origin, "X-CSRF-Token": flow["csrf_token"]}
    interval = max(1, int(flow["poll_after"]))
    deadline = time.monotonic() + int(flow["expires_in"])
    print(f"Setujui Login Flow di browser menggunakan akun uji {label}.", flush=True)
    check(webbrowser.open(login_url, new=1), "Browser tidak dapat dibuka. Atur browser default pada host.")
    while time.monotonic() < deadline:
        result = client.post(API + "/auth/login/poll", headers=headers)
        if result.status_code == 429:
            time.sleep(interval)
            continue
        expect(result, (200,), "Polling Login Flow")
        payload = json_data(result, "Polling Login Flow")
        if payload["state"] == "authorized":
            account = payload["session"]
            return account, {"Origin": origin, "X-CSRF-Token": account["csrf_token"]}
        if payload["state"] != "pending":
            break
        time.sleep(interval)
    raise CheckFailed(f"Login Flow akun uji {label} tidak selesai")


def mutate(client, headers, action, path, status=(200,), **body):
    response = expect(client.post(API + "/files/" + action, headers=headers, json={"path": path, **body}), status, action)
    if response.status_code == 200:
        check(json_data(response, action).get("ok") is True, f"{action} · konfirmasi hilang")
    return response


def metadata(client, path):
    response = expect(client.get(API + "/files/metadata", params={"path": path}), (200,), "Metadata file")
    return json_data(response, "Metadata file")


def put(client, headers, path, body, size, status=(200,), **conditions):
    response = expect(client.put(
        API + "/uploads/file", params={"path": path}, content=body,
        headers={**headers, **conditions, "Content-Type": "application/octet-stream", "Content-Length": str(size)},
    ), status, "Upload")
    if response.status_code == 200:
        check(json_data(response, "Upload").get("ok") is True, "Upload · konfirmasi hilang")
    return response


def checksum(client, route, **kwargs):
    digest = hashlib.sha256()
    size = 0
    with client.stream("GET", route, **kwargs) as response:
        expect(response, (200,), "Baca kembali file")
        for block in response.iter_bytes(BLOCK):
            digest.update(block)
            size += len(block)
    return size, digest.hexdigest()


def large_content(size, digest):
    for offset in range(0, size, BLOCK):
        block = hashlib.shake_256(str(offset).encode()).digest(min(BLOCK, size - offset))
        digest.update(block)
        yield block


def scenario(alice, bob, dav, alice_headers, bob_headers, origin, account_a, account_b, args):
    root = "nexora-c1-test-" + uuid4().hex
    source = f"{root}/Sumber"
    dest = f"{root}/Tujuan"
    filename = "Riset é 雪.txt"
    original = f"{source}/{filename}"
    moved = f"{dest}/{filename}"
    payload = b"nexora-c1-transfer"
    replacement = b"nexora-c1-replace"
    home = "/remote.php/dav/files/" + quote(account_a["user"]["id"], safe="") + "/"
    created = False
    share_id = None
    try:
        root_listing = expect(alice.get(API + "/files", params={"path": ""}), (200,), "Daftar folder root")
        root_info = json_data(root_listing, "Daftar folder root")["folder"]
        check(root_info["is_folder"] and {"C", "K"}.issubset(root_info["permissions"] or ""),
              "Root akun tidak memberi izin unggah dan buat folder")
        mutate(alice, alice_headers, "mkdir", root)
        created = True
        mutate(alice, alice_headers, "mkdir", source)
        mutate(alice, alice_headers, "mkdir", dest)
        folder_listing = expect(alice.get(API + "/files", params={"path": root}), (200,), "Daftar subfolder")
        check({source, dest}.issubset(item["path"] for item in json_data(folder_listing, "Daftar subfolder")["files"]),
              "Subfolder yang dibuat belum tampil di daftar")
        mutate(alice, alice_headers, "mkdir", source, (412,))
        put(alice, alice_headers, f"{source}/Kosong.txt", b"", 0)
        put(alice, alice_headers, original, payload, len(payload))
        put(alice, alice_headers, original, replacement, len(replacement), (412,))
        check(checksum(dav, home + quote(original, safe="/")) == (len(payload), hashlib.sha256(payload).hexdigest()),
              "Nextcloud DAV independen belum melihat unggahan")
        version = metadata(alice, original)["etag"]
        check(isinstance(version, str) and version.startswith('"'), "ETag kuat tidak tersedia")
        put(alice, alice_headers, original, replacement, len(replacement), (412,), **{"If-Match": '"nexora-stale"'})
        put(alice, alice_headers, original, replacement, len(replacement), **{"If-Match": version})
        check(checksum(alice, API + "/files/download", params={"path": original}) ==
              (len(replacement), hashlib.sha256(replacement).hexdigest()), "Isi replace berbeda")
        partial = expect(alice.get(API + "/files/download", params={"path": original},
                                   headers={"Range": "bytes=0-3"}), (206,), "Download range")
        check(partial.content == replacement[:4], "Isi range berbeda")
        archive = expect(alice.get(API + "/files/download", params={"path": source}), (200,), "Unduh ZIP folder")
        with ZipFile(BytesIO(archive.content)) as zipped:
            item = next((name for name in zipped.namelist() if name.rsplit("/", 1)[-1] == filename), None)
            check(item is not None and zipped.read(item) == replacement, "Isi ZIP berbeda")
        print("PASS · Upload kosong dan Unicode, bentrok, ETag, WebDAV independen, range dan ZIP")

        conflict = mutate(alice, alice_headers, "transfer", original, (412,),
                          destination=f"{source}/Rename.txt", operation="move", source_etag='"nexora-stale"')
        check(json_data(conflict, "Versi sumber").get("error", {}).get("code") == "source_changed",
              "Gateway belum membedakan perubahan sumber")
        version = metadata(alice, original)["etag"]
        mutate(alice, alice_headers, "transfer", original,
               destination=f"{source}/Rename.txt", operation="move", source_etag=version)
        mutate(alice, alice_headers, "transfer", f"{source}/Rename.txt", destination=moved, operation="move")
        collision = mutate(alice, alice_headers, "transfer", f"{source}/Kosong.txt", (412,),
                           destination=moved, operation="copy")
        check(json_data(collision, "Bentrok tujuan").get("error", {}).get("code") == "destination_conflict",
              "Bentrok tujuan belum dikonfirmasi")
        check(checksum(alice, API + "/files/download", params={"path": moved}) ==
              (len(replacement), hashlib.sha256(replacement).hexdigest()), "Isi tujuan berubah setelah bentrok")
        mutate(alice, alice_headers, "transfer", moved, destination=f"{source}/Salinan.txt", operation="copy")
        mutate(alice, alice_headers, "transfer", source, destination=f"{root}/Salinan", operation="copy")
        mutate(alice, alice_headers, "transfer", f"{root}/Salinan", destination=f"{dest}/Folder", operation="move")
        mutate(alice, alice_headers, "transfer", dest, (400,), destination=f"{dest}/Anak", operation="move")
        mutate(alice, alice_headers, "favorite", moved, favorite=True)
        favorites = expect(alice.get(API + "/favorites"), (200,), "Daftar favorit").json()
        check(any(item.get("path") == moved for item in favorites), "File belum muncul dalam favorit")
        mutate(alice, alice_headers, "favorite", moved, favorite=False)
        check(metadata(alice, moved).get("favorite") is False, "Favorit belum terhapus")
        mutate(alice, alice_headers, "delete", f"{source}/Salinan.txt")
        mutate(alice, alice_headers, "delete", f"{dest}/Folder")
        direct_new = f"{root}/Dari WebDAV.txt"
        expect(dav.put(home + quote(direct_new, safe="/"), content=b"dav",
                       headers={"If-None-Match": "*"}), (201,), "PUT dari client WebDAV independen")
        check(metadata(alice, direct_new).get("size") == 3, "Nexora belum membaca perubahan WebDAV")
        print("PASS · Folder, rename, move, copy, delete, favorit dan pembacaan perubahan dua arah melalui WebDAV")

        expect(bob.get(API + "/files/metadata", params={"path": moved}), (403, 404), "Metadata privat dari akun B")
        expect(bob.get(API + "/files/download", params={"path": moved}), (403, 404), "Unduhan privat dari akun B")
        mutate(alice, {"Origin": origin}, "delete", moved, (403,))
        mutate(alice, {**alice_headers, "Origin": "https://invalid.example"}, "delete", moved, (403,))
        mutate(alice, alice_headers, "delete", f"{root}/../{root}/Tujuan/{filename}", (400,))
        mutate(alice, alice_headers, "transfer", moved, (400,), destination="https://invalid.example/item", operation="copy")

        if args.skip_read_only:
            print("NOT TESTED · Share read-only")
        else:
            share = ocs(dav, "POST", SHARES, data={
                "path": "/" + root, "shareType": "0", "shareWith": account_b["user"]["id"], "permissions": "1",
            })
            share_id = int(share["id"])
            incoming = "/".join(filter(None, (args.incoming_folder, moved)))
            shared = metadata(bob, incoming)
            replace_headers = {**bob_headers, "If-Match": shared["etag"]}
            put(bob, replace_headers, incoming, b"forbidden", 9, (403,))
            mutate(bob, bob_headers, "delete", incoming, (403,))
            mutate(bob, bob_headers, "transfer", incoming, (403,),
                   destination=incoming.replace(filename, "Terlarang.txt"), operation="move")
            print("PASS · Share read-only menolak replace, delete dan rename")
        print("PASS · Isolasi akun, CSRF, Origin, traversal dan larangan tujuan absolut")

        if args.large_mib == 0:
            print("NOT TESTED · Chunked Upload v2")
        else:
            limits = json_data(expect(alice.get(API + "/uploads/limits"), (200,), "Batas upload"), "Batas upload")
            size = limits["threshold_bytes"] if args.large_mib is None else args.large_mib * MIB
            check(limits["chunking"] and limits["threshold_bytes"] <= size <= limits["max_bytes"],
                  "Ukuran uji berada di luar rentang chunked clone")
            quota = json_data(expect(alice.get(API + "/storage/quota"), (200,), "Kuota"), "Kuota")
            check(quota["available"] is None or quota["available"] >= size,
                  "Kuota clone tidak cukup untuk transfer uji")
            digest = hashlib.sha256()
            large_path = f"{root}/large.bin"
            started = time.monotonic()
            put(alice, alice_headers, large_path, large_content(size, digest), size)
            elapsed = time.monotonic() - started
            check(checksum(dav, home + quote(large_path, safe="/")) == (size, digest.hexdigest()),
                  "Ukuran atau checksum file chunked berbeda")
            print(f"PASS · Chunked Upload v2 dan checksum WebDAV, {size / MIB:g} MiB dalam {elapsed:.1f} detik")
    finally:
        cleanup_failed = False
        if share_id is not None:
            try:
                ocs(dav, "DELETE", f"{SHARES}/{share_id}")
            except (CheckFailed, httpx.HTTPError, ValueError, KeyError):
                cleanup_failed = True
                print("FAIL · Pencabutan share uji gagal, periksa folder uji", file=sys.stderr)
        if created:
            try:
                mutate(alice, alice_headers, "delete", root)
            except (CheckFailed, httpx.HTTPError):
                cleanup_failed = True
                print(f"FAIL · Bersihkan folder uji {root} melalui Nexora", file=sys.stderr)
        if cleanup_failed and sys.exception() is None:
            raise CheckFailed("Pembersihan data uji tidak selesai")


def run(args):
    url = urlsplit(args.origin)
    check(url.scheme == "https" and url.hostname in ("localhost", "127.0.0.1", "::1")
          and url.username is None and url.path in ("", "/") and not url.query and not url.fragment
          and url.port is not None and url.port >= 1024 and url.port not in (8080, 8443),
          "Gunakan origin HTTPS loopback clone dengan port berbeda dari produksi")
    origin = f"https://{url.netloc}"
    tls = ssl.create_default_context(cafile=args.ca)
    options = {
        "base_url": origin, "verify": tls, "trust_env": False, "follow_redirects": False,
        "timeout": httpx.Timeout(310, connect=5),
    }
    logout_errors = []
    with ExitStack() as stack:
        alice = stack.enter_context(httpx.Client(**options))
        bob = stack.enter_context(httpx.Client(**options))
        status = json_data(expect(alice.get(API + "/server/status"), (200,), "Status Nexora"), "Status Nexora")
        check(status.get("available") is True, "Nextcloud clone tidak tersedia")
        expect(alice.get(API + "/files"), (401,), "Akses tanpa sesi")
        expect(alice.get(API + "/uploads/limits"), (401,), "Rute upload tanpa sesi")
        print("PASS · HTTPS tepercaya dan penolakan request tanpa sesi")
        check(sys.stdin.isatty(), "Gunakan terminal interaktif untuk kredensial akun uji")
        account_a_expected = input("ID Nextcloud akun uji A: ").strip()
        account_b_expected = input("ID Nextcloud akun uji B: ").strip()
        check(account_a_expected and account_b_expected and account_a_expected != account_b_expected,
              "Masukkan dua ID akun uji yang berbeda")
        account_a, alice_headers = authorize(alice, origin, "A")
        stack.callback(logout, alice, alice_headers, "A", logout_errors)
        check(account_a["user"]["id"] == account_a_expected, "Sesi Nexora tidak cocok dengan akun uji A")
        input("Keluar dari akun A di web Nextcloud clone, lalu tekan Enter untuk membuka Login Flow akun B. ")
        account_b, bob_headers = authorize(bob, origin, "B")
        stack.callback(logout, bob, bob_headers, "B", logout_errors)
        check(account_b["user"]["id"] == account_b_expected, "Sesi Nexora tidak cocok dengan akun uji B")

        login_name = input("Nama login Nextcloud akun uji A [ID sesi]: ").strip() or account_a["user"]["id"]
        password = getpass("App password WebDAV khusus akun uji A: ")
        check(bool(password), "App password WebDAV diperlukan")
        dav = stack.enter_context(httpx.Client(**options, auth=(login_name, password)))
        direct_account = ocs(dav, "GET", "/ocs/v2.php/cloud/user")
        check(direct_account.get("id") == account_a["user"]["id"], "Kredensial WebDAV tidak cocok dengan akun A")
        scenario(alice, bob, dav, alice_headers, bob_headers, origin, account_a, account_b, args)
    check(not logout_errors, "Pencabutan sesi uji tidak selesai")


def logout(client, headers, label, errors):
    try:
        response = expect(client.post(API + "/auth/logout", headers=headers), (200, 401), "Logout")
        if response.status_code == 200:
            check(json_data(response, "Logout").get("revoked") is True, "App password Nexora belum dicabut")
    except (CheckFailed, httpx.HTTPError):
        errors.append(label)
        print(f"FAIL · Logout akun uji {label}, cabut akses Nexora dari profil Nextcloud", file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default="https://localhost:18443")
    parser.add_argument("--ca", required=True, help="CA PEM publik clone")
    parser.add_argument("--large-mib", type=int, choices=range(1025), metavar="0..1024",
                        help="Ukuran transfer chunked. Default memakai threshold server. 0 melewati uji ini.")
    parser.add_argument("--incoming-folder", default="", help="Path relatif folder share masuk pada akun B")
    parser.add_argument("--skip-read-only", action="store_true", help="Lewati share read-only bila files_sharing tidak aktif.")
    try:
        run(parser.parse_args())
    except (CheckFailed, httpx.HTTPError, OSError, ValueError, KeyError, TypeError) as exc:
        detail = str(exc) if isinstance(exc, CheckFailed) else type(exc).__name__
        print(f"FAIL · {detail}", file=sys.stderr)
        raise SystemExit(1)
