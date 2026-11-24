"""Download and unpack the project's data package (site_finder_data.zip) from Google Drive.

    python src/get_data.py                 # download into the project root and unzip there
    python src/get_data.py --root <folder> # download + unzip somewhere else (used for testing)
    python src/get_data.py --keep-zip      # keep the zip after unzipping

The zip restores data/processed, the data/interim and data/raw files the notebook reads, and models/final_nn.pt.
That is everything notebooks/site_finder.ipynb needs with RUN_PREP = False. For a full rebuild from the
official sources instead, run `python src/download.py` and set RUN_PREP = True.
Manual alternative: open DATA_LINK in a browser, download the zip, and unzip it in the project root.
"""
import argparse
import hashlib
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILE_ID = "1qSL5J6IQi7x9HsgXtmAp4QppN09Crzje"
DATA_LINK = f"https://drive.google.com/file/d/{FILE_ID}/view?usp=sharing"
ZIP_NAME = "site_finder_data.zip"
# Checksum of the zip uploaded for v1.1-backend (453,556,631 bytes)
SHA256 = "e73a3b4c87bbb52c8d784d32a0681e3907d5f582d43b398e8c131f3dcf0b5c67"
EXPECTED_SIZE = 453556631


def sha256(path, chunk=1 << 20):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(chunk), b""):
            h.update(block)
    return h.hexdigest()


def get_data(root=ROOT, keep_zip=False):
    import gdown                                  # pip install gdown (in requirements.txt)
    root = Path(root); root.mkdir(parents=True, exist_ok=True)
    zpath = root / ZIP_NAME
    if not zpath.exists():
        print(f"Downloading {ZIP_NAME} (~0.45 GB) from Google Drive ...")
        gdown.download(id=FILE_ID, output=str(zpath), quiet=False)
    if zpath.stat().st_size != EXPECTED_SIZE:
        raise ValueError(f"Size mismatch for {zpath}: {zpath.stat().st_size:,} bytes (expected {EXPECTED_SIZE:,}). "
                         "Delete the file and retry; if the Drive file was replaced, update SHA256 / EXPECTED_SIZE.")
    digest = sha256(zpath)
    if digest != SHA256:
        raise ValueError(f"Checksum mismatch for {zpath}: {digest} (expected {SHA256}). Delete the file and retry.")
    print(f"Checksum OK ({zpath.stat().st_size:,} bytes). Unzipping into {root} ...")
    with zipfile.ZipFile(zpath) as z:
        z.extractall(root)
        n = len(z.namelist())
    if not keep_zip:
        zpath.unlink()
    print(f"Done: {n} files restored under {root / 'data'} and {root / 'models'}.")
    return n


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--root", default=str(ROOT), help="folder to download and unzip into (default: project root)")
    ap.add_argument("--keep-zip", action="store_true", help="keep the zip after unzipping")
    a = ap.parse_args()
    get_data(a.root, a.keep_zip)
