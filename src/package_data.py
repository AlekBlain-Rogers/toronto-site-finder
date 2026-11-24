"""Build the zip file shared as the project's "data link" (Google Drive).

    python src/package_data.py            -> site_finder_data.zip in the project root (about 1 GB before zip)

It contains exactly what notebooks/site_finder.ipynb needs with RUN_PREP = False and RUN_TRAINING = False:
processed feature / score files, the matched application points, the trained model, and the raw files that the
notebook still reads directly (coordinate check, permits, pipeline, address points, 2021 profiles).
Unzip it in the project root; it restores the data/ and models/ folders. With RUN_PREP = True, run
`python src/download.py` instead to fetch every raw dataset from its official source.
"""
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = [
    *sorted((ROOT / "data" / "processed").glob("*")),
    ROOT / "data" / "interim" / "ozsa_points_matched.parquet",
    ROOT / "data" / "interim" / "stations.csv",
    ROOT / "models" / "final_nn.pt",
    *[ROOT / "data" / "raw" / f for f in [
        "Development Applications (1).csv", "Development Pipeline.csv", "neighbourhoods_158.geojson",
        "address_points.csv", "building_permits_active.csv", "building_permits_cleared_2000_2016.csv",
        "building_permits_cleared_2017_plus.csv", "neighbourhood-profiles-2021-158-model.xlsx"]],
    *sorted((ROOT / "data" / "raw" / "Heritage Register Data").glob("*")),
]


def build(out=ROOT / "site_finder_data.zip"):
    missing = [f for f in FILES if not f.exists()]
    if missing:
        raise FileNotFoundError(missing)
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for f in FILES:
            z.write(f, f.relative_to(ROOT).as_posix())
    raw = sum(f.stat().st_size for f in FILES) / 1e9
    print(f"{out.name}: {len(FILES)} files, {raw:.2f} GB uncompressed -> {out.stat().st_size / 1e9:.2f} GB zipped")
    return out


if __name__ == "__main__":
    build()
