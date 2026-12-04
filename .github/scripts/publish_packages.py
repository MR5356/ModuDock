"""Publish one update manifest after verifying the six tagged desktop bundles."""

import base64
import hashlib
import json
import os
import struct
import subprocess
import sys
import tarfile
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import quote

TARGETS = {
    "darwin-aarch64": ("macOS_arm64.app.tar.gz", "app"),
    "darwin-x86_64": ("macOS_x64.app.tar.gz", "app"),
    "windows-aarch64": ("Windows_arm64-setup.exe", "nsis"),
    "windows-x86_64": ("Windows_x64-setup.exe", "nsis"),
    "linux-aarch64": ("Linux_arm64.AppImage", "appimage"),
    "linux-x86_64": ("Linux_amd64.AppImage", "appimage"),
}


def gh(*args):
    return subprocess.check_output(["gh", *args], text=True)


def fingerprint(path):
    with path.open("rb") as stream:
        return "sha256:" + hashlib.file_digest(stream, "sha256").hexdigest()


def verify_payload(platform, payload, public_key, scratch, version):
    signature = Path(str(payload) + ".sig").read_text().strip()
    decoded = base64.b64decode(signature, validate=True)
    sigfile = scratch / "update.minisig"
    sigfile.write_bytes(decoded)
    subprocess.run(["minisign", "-Vm", payload, "-x", sigfile, "-p", public_key], check=True)
    comment = next(line for line in decoded.decode().splitlines() if line.startswith("trusted comment:"))
    if f"version:{version}" not in comment.split("\t"):
        raise ValueError(f"Signature has the wrong version for {payload.name}")

    arm = platform.endswith("-aarch64")
    if platform.startswith("windows-"):
        # NSIS uses an x86 launcher. Check the program it actually installs.
        executable = subprocess.check_output(["7z", "e", "-so", str(payload), "-ir!modudock.exe"])
        if executable[:2] != b"MZ":
            raise ValueError(f"Missing application executable in {payload.name}")
        pe = struct.unpack_from("<I", executable, 0x3C)[0]
        valid = (executable[pe:pe + 4] == b"PE\0\0"
                 and struct.unpack_from("<H", executable, pe + 4)[0] == (0xaa64 if arm else 0x8664))
    elif platform.startswith("darwin-"):
        with tarfile.open(payload, "r:gz") as archive:
            header = archive.extractfile("ModuDock.app/Contents/MacOS/modudock").read(8)
        valid = struct.unpack("<II", header) == (0xfeedfacf, 0x0100000c if arm else 0x01000007)
    else:
        with payload.open("rb") as stream:
            header = stream.read(20)
        valid = (header[:6] == b"\x7fELF\x02\x01"
                 and struct.unpack_from("<H", header, 18)[0] == (183 if arm else 62))
    if not valid:
        raise ValueError(f"Incorrect executable architecture for {platform}: {payload.name}")
    print(f"Verified {platform}: {payload.name}", flush=True)
    return signature


def publish(config, scratch):
    repo, tag, version = (os.environ[k] for k in ("GH_REPO", "RELEASE_TAG", "RELEASE_VERSION"))
    key = scratch / "updater.pub"
    key.write_bytes(base64.b64decode(config["plugins"]["updater"]["pubkey"]))
    release = subprocess.run(
        ["gh", "release", "view", tag, "--json", "databaseId,body,isDraft"],
        text=True, capture_output=True,
    )
    if release.returncode and "release not found" not in release.stderr.lower():
        raise RuntimeError(release.stderr)
    previous = json.loads(release.stdout) if release.returncode == 0 else {}
    notes = os.environ.get("OVERRIDE_NOTES") or previous.get("body") or os.environ["RELEASE_NOTES"]
    notes_file = scratch / "release-notes.md"
    notes_file.write_text(notes)
    if not previous:
        flags = ["--prerelease"] if os.environ["PRERELEASE"] == "true" else []
        gh("release", "create", tag, "--verify-tag", "--draft", "--title", f"ModuDock v{version}",
           "--notes-file", notes_file, *flags)
    release_id = previous.get("databaseId") or json.loads(gh("release", "view", tag, "--json", "databaseId"))["databaseId"]
    endpoint = f"repos/{repo}/releases/{release_id}"

    def release_assets():
        return {asset["name"]: asset for asset in json.loads(gh("api", endpoint))["assets"]}

    assets = release_assets()
    manifest = {"version": version, "pub_date": datetime.now(timezone.utc).isoformat(), "platforms": {}}
    latest = scratch / "latest.json"
    if "latest.json" in assets:
        gh("release", "download", tag, "-p", latest.name, "-D", scratch)
        manifest = json.loads(latest.read_text())
        if manifest["version"] != version:
            raise ValueError("Published manifest version differs from release tag")
    manifest["notes"] = notes
    offers, files = {}, {}
    for platform, (suffix, bundle_type) in TARGETS.items():
        directory = Path("packages") / f"packages-{platform}"
        name = f"ModuDock_{version}_{suffix}"
        names = [name, name + ".sig"]
        if bundle_type == "app":
            names.append(name.removesuffix(".app.tar.gz") + ".dmg")
        if {p.name for p in directory.iterdir()} != set(names):
            raise ValueError(f"Unexpected or missing build output for {platform}")
        # Reuse previously distributed binaries together with their original signatures.
        if name in assets and name + ".sig" in assets:
            for existing in names[:2]:
                gh("release", "download", tag, "-p", existing, "-D", directory, "--clobber")
        signature = verify_payload(platform, directory / name, key, scratch, version)
        offers[platform] = (name, bundle_type, signature)
        for filename in names:
            path = directory / filename
            if filename in assets and filename.endswith(".dmg"):
                continue
            files[filename] = (path, fingerprint(path))

    for name, (path, digest) in files.items():
        if name in assets:
            if assets[name]["digest"] != digest:
                raise ValueError(f"Existing release asset differs: {name}")
        else:
            gh("release", "upload", tag, path)
    assets = release_assets()
    for name, (_, digest) in files.items():
        if assets[name]["digest"] != digest:
            raise ValueError(f"Uploaded digest differs for {name}")
    # GitHub assigns temporary download URLs to assets while the release is a draft.
    server = os.environ.get("GITHUB_SERVER_URL", "https://github.com").rstrip("/")
    download_base = f"{server}/{repo}/releases/download/{quote(tag, safe='')}"
    for platform, (name, bundle_type, signature) in offers.items():
        entry = {"signature": signature, "url": f"{download_base}/{quote(name, safe='')}"}
        manifest["platforms"][platform] = entry
        manifest["platforms"][f"{platform}-{bundle_type}"] = entry

    latest.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    # Keep the previous manifest available for rollback until the new one is in place.
    if "latest.json" not in assets:
        gh("release", "upload", tag, latest)
    elif assets["latest.json"]["digest"] != fingerprint(latest):
        unique = os.environ["GITHUB_RUN_ID"] + "-" + os.environ["GITHUB_RUN_ATTEMPT"]
        staged = scratch / f"staged-{unique}.json"
        staged.write_bytes(latest.read_bytes())
        gh("release", "upload", tag, staged)
        pending = release_assets()[staged.name]
        api = f"repos/{repo}/releases/assets"
        old_asset = f"{api}/{assets['latest.json']['id']}"
        gh("api", "-X", "PATCH", old_asset, "-f", f"name=previous-{unique}.json")
        try:
            gh("api", "-X", "PATCH", f"{api}/{pending['id']}", "-f", "name=latest.json")
        except subprocess.CalledProcessError:
            gh("api", "-X", "PATCH", old_asset, "-f", "name=latest.json")
            raise
        gh("api", "-X", "DELETE", old_asset)
    if release_assets()["latest.json"]["digest"] != fingerprint(latest):
        raise ValueError("Published manifest digest differs")
    flags = ["--draft=false"] if previous.get("isDraft", True) else []
    gh("release", "edit", tag, "--notes-file", notes_file, *flags)


if __name__ == "__main__":
    with TemporaryDirectory() as temporary:
        publish(json.loads(Path(sys.argv[1]).read_text()), Path(temporary))
