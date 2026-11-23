"""Build data/interim/stations.csv: rapid transit and GO Train stations with opening years.

Sources (all in data/raw):
  - ttc_gtfs/            current TTC GTFS: Line 1, 2, 4 (subway) and Line 5, 6 (LRT) stops
  - go_train_stations/   Ontario GO Train stations (2014 file)
  - ttc_gtfs bus stops at the former Line 3 Scarborough RT stations (closed 2023, so absent
    from the current rail routes); Ellesmere has no stop and is entered by hand.

Columns: name, mode, line, lat, lon, opening_year, closing_year
  opening_year is filled ONLY for stations opened after 2015 (blank = open before 2016).
  closing_year is filled only for the Scarborough RT (closed July 2023).

Run from the project root:  python src/stations.py
"""
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "interim" / "stations.csv"

# --- Opening years for stations opened after 2015 (source: public TTC / Metrolinx announcements)
LINE1_EXTENSION_2017 = {  # Toronto-York Spadina Subway Extension, opened 17 Dec 2017
    "Downsview Park", "Finch West", "York University", "Pioneer Village",
    "Highway 407", "Vaughan Metropolitan Centre"}
LINE6_OPENING_YEAR = 2025   # Line 6 Finch West opened December 2025
LINE5_OPENING_YEAR = 2026   # Line 5 Eglinton - TO CONFIRM with the student
SRT_CLOSING_YEAR = 2023     # Line 3 Scarborough RT closed July 2023

# Ellesmere SRT station: no GTFS stop survives, so approximate coordinates are entered by hand
# and validated against the Line 3 track geometry in build().
ELLESMERE = {"name": "Ellesmere", "lat": 43.7669, "lon": -79.2764}


def _clean(name):
    """'Kennedy Station - Subway Platform' / 'Kennedy Station LRT Platform' -> 'Kennedy'."""
    name = name.split(" - ")[0]                      # drop platform suffixes like ' - Northbound Platform'
    for token in [" Eastbound Platform", " Westbound Platform", " LRT Platform", " Station"]:
        name = name.replace(token, "")
    return name.strip()


def ttc_rapid_transit():
    """One row per (station, line) for TTC Lines 1, 2, 4, 5, 6 from the GTFS feed."""
    g = RAW / "ttc_gtfs"
    stops = pd.read_csv(g / "stops.txt")
    trips = pd.read_csv(g / "trips.txt", usecols=["route_id", "trip_id"])
    trips = trips[trips["route_id"].isin([1, 2, 4, 5, 6])]
    st = pd.read_csv(g / "stop_times.txt", usecols=["trip_id", "stop_id"])
    used = (st[st["trip_id"].isin(trips["trip_id"])].merge(trips, on="trip_id")
              .drop_duplicates(["route_id", "stop_id"]).merge(stops, on="stop_id"))
    used["name"] = used["stop_name"].map(_clean)
    # Several platforms per station -> average their coordinates
    df = (used.groupby(["route_id", "name"], as_index=False)
              .agg(lat=("stop_lat", "mean"), lon=("stop_lon", "mean")))
    df["line"] = "Line " + df["route_id"].astype(str)
    df["mode"] = df["route_id"].map({1: "subway", 2: "subway", 4: "subway", 5: "lrt", 6: "lrt"})
    df["opening_year"] = pd.NA
    df.loc[(df["route_id"] == 1) & df["name"].isin(LINE1_EXTENSION_2017), "opening_year"] = 2017
    df.loc[df["route_id"] == 5, "opening_year"] = LINE5_OPENING_YEAR
    df.loc[df["route_id"] == 6, "opening_year"] = LINE6_OPENING_YEAR
    df["closing_year"] = pd.NA
    return df.drop(columns="route_id")


def scarborough_rt():
    """Former Line 3 stations (Kennedy is already a Line 2 station and is kept there)."""
    stops = pd.read_csv(RAW / "ttc_gtfs" / "stops.txt")
    patterns = {"Lawrence East": "^Lawrence East Station$",
                "Midland": "Midland Station",
                "Scarborough Centre": "^Scarborough Centre Station$",
                "McCowan": "McCowan Rt Station"}
    rows = []
    for name, pat in patterns.items():
        m = stops[stops["stop_name"].str.contains(pat, regex=True)]
        rows.append({"name": name, "lat": m["stop_lat"].mean(), "lon": m["stop_lon"].mean()})
    rows.append(ELLESMERE)
    df = pd.DataFrame(rows)
    df["line"], df["mode"] = "Line 3", "srt"
    df["opening_year"], df["closing_year"] = pd.NA, SRT_CLOSING_YEAR
    return df


def go_train():
    """GO Train stations (2014 file) plus Downsview Park GO (opened Dec 2017 with the subway)."""
    go = gpd.read_file(RAW / "go_train_stations" / "GO_Train_Stations.shp").to_crs(4326)
    df = pd.DataFrame({"name": go["STA_NAM"].str.strip(), "line": go["CORRIDOR"],
                       "lat": go.geometry.y, "lon": go.geometry.x})
    df["mode"], df["opening_year"], df["closing_year"] = "go", pd.NA, pd.NA
    return df


def planned_stations(existing):
    """Ontario Line and Scarborough Subway Extension (Line 2 east) stations - under construction by 2025.

    Used ONLY as 'under construction' for the 2025 forecast (student decision 2026-11-22).
    No official machine-readable file of planned station points was found (searched Toronto and
    Ontario open data and Metrolinx open data), so each station is placed from the best available
    source, recorded in the `source` column (accuracy ~100-200 m):
      - City of Toronto MTSA layer (station point of each protected MTSA), for the 8 new Ontario Line
        stations that have one; names updated to Metrolinx's current names
      - interchanges with existing stations: the existing station's coordinates
      - East Harbour: Wikipedia, "East Harbour Transit Hub" (article coordinates)
      - Gerrard (Gerrard St E & Carlaw Ave), Lawrence & McCowan, Sheppard & McCowan: the TTC GTFS
        stops at the intersection that Metrolinx uses as the station name
      - Scarborough Centre: the GTFS stops at the existing Scarborough Centre bus terminal
    Station list: Metrolinx, "Ontario Line - What we're building" and
    "Scarborough Subway Extension - What we're building" (accessed 2026-11-22).
    """
    mtsa = gpd.read_file(RAW / "mtsa_2025.geojson")
    stops = pd.read_csv(RAW / "ttc_gtfs" / "stops.txt")
    rows = []
    ol_mtsa = {"King West": "King-Bathurst", "Chinatown": "Queen-Spadina", "Moss Park": "Moss Park",
               "Distillery District": "Corktown", "Leslieville": "Leslieville", "Cosburn": "Cosburn",
               "Thorncliffe Park": "Thorncliffe Park", "Flemingdon Park": "Flemingdon Park"}
    for name, mname in ol_mtsa.items():
        r = mtsa[mtsa["STATION_NAME"] == mname].iloc[0]
        rows.append(("Ontario Line", name, r["LATITUDE"], r["LONGITUDE"], f"City of Toronto MTSA layer ({mname})"))
    for name, (line, ex) in {"Exhibition": ("Lakeshore GO Train", "Exibition"), "Osgoode": ("Line 1", "Osgoode"),
                             "Queen": ("Line 1", "Queen"), "Pape": ("Line 2", "Pape"),
                             "Don Valley": ("Line 5", "Don Valley")}.items():
        r = existing[(existing["line"] == line) & (existing["name"] == ex)].iloc[0]
        rows.append(("Ontario Line", name, r["lat"], r["lon"], f"interchange: existing {line} {ex} station"))
    rows.append(("Ontario Line", "East Harbour", 43.6551, -79.3476,
                 "Wikipedia 'East Harbour Transit Hub' article coordinates"))

    def stop(pattern):
        m = stops[stops["stop_name"].str.contains(pattern, regex=True)]
        return m["stop_lat"].mean(), m["stop_lon"].mean()
    for line, name, pat, src in [
            ("Ontario Line", "Gerrard", r"^Gerrard St East at Carlaw Ave$", "TTC GTFS stop Gerrard St E at Carlaw Ave"),
            ("Scarborough Subway Extension", "Lawrence & McCowan", r"^McCowan Rd at Lawrence Ave East",
             "TTC GTFS stop McCowan Rd at Lawrence Ave E"),
            ("Scarborough Subway Extension", "Scarborough Centre", r"^Scarborough Centre Station$",
             "TTC GTFS stops at Scarborough Centre bus terminal"),
            ("Scarborough Subway Extension", "Sheppard & McCowan", r"^Sheppard Ave East at McCowan Rd$",
             "TTC GTFS stop Sheppard Ave E at McCowan Rd")]:
        lat, lon = stop(pat)
        rows.append((line, name, lat, lon, src))
    df = pd.DataFrame(rows, columns=["line", "name", "lat", "lon", "source"])
    df["mode"], df["status"] = "subway", "planned"
    df["opening_year"], df["closing_year"] = pd.NA, pd.NA
    return df


def build():
    ttc = ttc_rapid_transit()
    srt = scarborough_rt()
    go = go_train()
    # Downsview Park GO shares its site with the Line 1 station of the same name
    dp = ttc[(ttc["line"] == "Line 1") & (ttc["name"] == "Downsview Park")].iloc[0]
    go = pd.concat([go, pd.DataFrame([{"name": "Downsview Park", "line": "Barrie GO Train",
                                       "lat": dp["lat"], "lon": dp["lon"], "mode": "go",
                                       "opening_year": 2017, "closing_year": pd.NA}])])
    built = pd.concat([ttc, srt, go], ignore_index=True)
    built["status"] = "built"
    built["source"] = np.where(built["mode"] == "go", "Ontario GO Train stations (2014)",
                               np.where(built["name"].eq("Ellesmere") & built["mode"].eq("srt"),
                                        "entered by hand, checked against Line 3 track",
                                        "TTC GTFS (stops)"))
    built.loc[built["name"].eq("Downsview Park") & built["mode"].eq("go"), "source"] = \
        "TTC GTFS Downsview Park station (GO station opened 2017)"
    stations = pd.concat([built, planned_stations(built)], ignore_index=True)[
        ["name", "mode", "line", "lat", "lon", "opening_year", "closing_year", "status", "source"]]

    # Sanity check: every SRT station should sit on the Line 3 track (within ~100 m)
    lines = gpd.read_file(RAW / "ttc_subway_shapefile" / "TTC_SUBWAY_LINES_WGS84.shp").to_crs(32617)
    line3 = lines.loc[lines["RID"] == 3, "geometry"].union_all()
    s = stations[stations["mode"] == "srt"]
    d = gpd.GeoSeries(gpd.points_from_xy(s["lon"], s["lat"]), crs=4326).to_crs(32617).distance(line3)
    print("Distance of SRT stations to the Line 3 track (m):",
          dict(zip(s["name"], d.round(0).astype(int))))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    stations.to_csv(OUT, index=False)
    print(f"Wrote {OUT} with {len(stations)} rows:", stations["mode"].value_counts().to_dict())
    return stations


if __name__ == "__main__":
    build()
