"""Assemble the folder that GitHub Pages publishes: the built web app (dist/, from `npm run build`) plus the data.

Usage:
  npm ci && npm run build
  python -P pipeline/assemble.py _site --data data              # app + freshly built data
  python -P pipeline/assemble.py _site --data-from-live URL     # app + the data currently online
"""
import argparse
import shutil
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
DATA_FILES = ["meta.json", "stations.json", "graph.json", "graph.bin.gz", "cells.json.gz", "bairros.json.gz",
              "rail.json.gz", "distritos.json.gz", "greens.json.gz", "bigroads.json.gz", "pois.json.gz"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--data")
    src.add_argument("--data-from-live")
    a = ap.parse_args()
    out = Path(a.out)
    if not (DIST / "index.html").exists():
        raise SystemExit("dist/index.html not found: run `npm ci && npm run build` first")
    shutil.copytree(DIST, out, dirs_exist_ok=True)
    (out / ".nojekyll").write_text("")
    (out / "data").mkdir(parents=True, exist_ok=True)
    for name in DATA_FILES:
        if a.data:
            shutil.copy2(Path(a.data) / name, out / "data" / name)
        else:
            r = requests.get(f"{a.data_from_live.rstrip('/')}/data/{name}", timeout=120)
            r.raise_for_status()
            (out / "data" / name).write_bytes(r.content)
    copy_streets(a, out / "data" / "streets")
    print("assembled", out, sorted(p.name for p in (out / "data").iterdir()))


def copy_streets(a, dest: Path):
    """Street tiles for the region tool (data/streets/index.json lists them). Optional: the site works without."""
    dest.mkdir(parents=True, exist_ok=True)
    if a.data:
        src = Path(a.data) / "streets"
        if src.exists():
            shutil.copytree(src, dest, dirs_exist_ok=True)
        return
    base = f"{a.data_from_live.rstrip('/')}/data/streets"
    r = requests.get(f"{base}/index.json", timeout=120)
    if r.status_code == 404:
        print("no street tiles online yet (the next data update builds them)")
        return
    r.raise_for_status()
    (dest / "index.json").write_bytes(r.content)
    for t in r.json()["tiles"]:
        rt = requests.get(f"{base}/{t}.json.gz", timeout=120)
        rt.raise_for_status()
        (dest / f"{t}.json.gz").write_bytes(rt.content)


if __name__ == "__main__":
    main()
