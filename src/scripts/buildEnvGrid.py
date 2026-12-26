# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["zarr>=3", "fsspec", "aiohttp", "numpy", "numcodecs"]
# ///
"""One-off: pack a few WorldTensor layers onto the game's 360x180 grid.

Source: WorldTensor (Rodriguez-Pardo & Tavoni 2026, Scientific Data 13:1598,
doi:10.1038/s41597-026-07913-w; data doi:10.5281/zenodo.19047618, CC BY 4.0),
read from the public GeoZarr copy. The "4x" pyramid level is a 1-degree mean of
the 0.25-degree grid, so its cells match the game's cells to within 1/8 degree.

Output: public/data/env-grid.bin (one uint8 plane per layer, row 0 = 90N,
column 0 = 180W, 0 = no data, 1..255 = linear between min and max) and
src/data/env-grid.json (units, scaling, years).

Run: uv run src/scripts/buildEnvGrid.py
"""
import json
from pathlib import Path

import numpy as np
import zarr

STORE = "https://data.source.coop/tge-labs/worldtensor/worldtensor.zarr"
ROOT = Path(__file__).resolve().parents[2]
YEARS = (2015, 2023)  # common to every time-varying layer


def load(path):
    # The store has no directory listing, so open the array node directly.
    arr = zarr.open_array(f"{STORE}/{path}/4x/{path.split('/')[-1]}", mode="r")[:].astype("float64")
    if arr.ndim == 3:
        first = {"climate": 1940, "human_systems": 2000, "vegetation": 2000, "ocean": 2010}[path.split("/")[0]]
        with np.errstate(invalid="ignore"):
            arr = np.nanmean(arr[YEARS[0] - first : YEARS[1] - first + 1], axis=0)
    assert arr.shape == (180, 360), (path, arr.shape)
    # Source is south-to-north, 0..360E; the game is north-to-south, -180..180.
    return np.roll(arr[::-1], 180, axis=1)


# ERA5 monthly means of total precipitation are metres per day; the annual
# "sum" adds twelve of them, so scale by the mean month length to get mm/year.
LAYERS = [
    ("temperature", "land", "climate/t2m_mean", "°C", lambda v: v - 273.15, -40, 35, False),
    ("precipitation", "land", "climate/tp_sum", "mm/yr", lambda v: v * 1000 * 365.25 / 12, 0, 5000, False),
    ("elevation", "land", "static/topography/elevation_mean", "m", lambda v: v, 0, 5400, False),
    ("vegetation", "land", "vegetation/ndvi_mean", "NDVI", lambda v: v, 0, 0.9, False),
    ("footprint", "land", "human_systems/human_footprint", "index", lambda v: v, 0, 45, False),
    ("seaTemperature", "sea", "climate/sst_mean", "°C", lambda v: v - 273.15, -2, 32, False),
    ("depth", "sea", "static/bathymetry/bathymetry_elevation", "m", lambda v: np.where(v < 0, -v, np.nan), 0, 7600, False),
    ("chlorophyll", "sea", "ocean/chl_mean", "mg/m³", lambda v: v, 0.01, 30, True),
]

planes, meta = [], []
for key, realm, path, units, convert, lo, hi, log in LAYERS:
    v = convert(load(path))
    if log:
        t = (np.log10(np.clip(v, lo, hi)) - np.log10(lo)) / (np.log10(hi) - np.log10(lo))
    else:
        t = (np.clip(v, lo, hi) - lo) / (hi - lo)
    plane = np.where(np.isfinite(v), 1 + np.round(np.nan_to_num(t) * 254), 0).astype("uint8")
    planes.append(plane)
    meta.append({"key": key, "realm": realm, "variable": path, "units": units, "min": lo, "max": hi, "log": log})
    print(key, "valid", int((plane > 0).sum()), "p5/50/95", np.nanpercentile(v, [5, 50, 95]).round(2),
          "Tibet", round(float(v[56, 268]), 2), "Amazon", round(float(v[93, 118]), 2), "N Pacific", round(float(v[60, 10]), 2))

(ROOT / "public/data").mkdir(parents=True, exist_ok=True)
(ROOT / "public/data/env-grid.bin").write_bytes(np.stack(planes).tobytes())
(ROOT / "src/data/env-grid.json").write_text(json.dumps({
    "source": "WorldTensor", "doi": "10.1038/s41597-026-07913-w", "dataDoi": "10.5281/zenodo.19047618",
    "license": "CC BY 4.0", "years": YEARS, "layers": meta}, indent=2, ensure_ascii=False) + "\n")
