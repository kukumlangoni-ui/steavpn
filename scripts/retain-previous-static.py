"""Retain only validated prior-release Next static assets for a rolling deploy.

Input is a private build folder containing public /_next/static assets downloaded
from the previous verified production release. Never include HTML, API responses,
database exports or secrets. This script adds only files not already present,
and refuses to replace a conflicting immutable file.
"""
import hashlib
import pathlib
import re
import shutil
import sys

if len(sys.argv) != 3:
    raise SystemExit("usage: retain-previous-static.py OLD_RELEASE_DIR NEW_OUT_DIR")
source = pathlib.Path(sys.argv[1]).resolve() / "_next/static"
target = pathlib.Path(sys.argv[2]).resolve() / "_next/static"
assert source.is_dir() and target.is_dir()
count = 0
for file in sorted(source.rglob("*")):
    if not file.is_file():
        continue
    relative = file.relative_to(source)
    if not re.fullmatch(r"[A-Za-z0-9_./\[\]-]+\.(js|css|woff2|woff|ttf)", str(relative)) or file.is_symlink():
        raise SystemExit(f"Unexpected public static path: {relative}")
    data = file.read_bytes()
    assert data and not data.lstrip().lower().startswith((b"<!doctype html", b"<html")), relative
    dest = target / relative
    if dest.exists():
        assert hashlib.sha256(dest.read_bytes()).digest() == hashlib.sha256(data).digest(), relative
        continue
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(file, dest)
    count += 1
print(f"Retained {count} previous immutable public assets; no existing assets replaced.")
