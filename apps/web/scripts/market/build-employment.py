"""Reproduce employment.json with Python 3, curl and openpyxl.

Based on Australian Bureau of Statistics data, © Commonwealth of Australia.
ABS data used with permission from the Australian Bureau of Statistics.
CC BY 4.0 https://creativecommons.org/licenses/by/4.0/
Counts of Australian Businesses, including Entries and Exits, July 2022 – June 2026.
Data cube 10, Table 1, released 18 December 2026. Retrieved 22 December 2026.
Changes include excluding non-geographic codes, selecting the all-industry and
ANZSIC Q rows and adding the four published positive employment-size bands.
Market-sector counts only. Multi-location businesses are assigned once, and
profiled units in No Usual Address are omitted. Values may be perturbed.
Blank cells remain unknown. Counts cannot verify vacancies or available shifts.
"""
from pathlib import Path
import hashlib
import json
import subprocess
from openpyxl import load_workbook

URL = ("https://www.abs.gov.au/statistics/economy/business-indicators/"
       "counts-australian-businesses-including-entries-and-exits/jul2022-jun2026/8165DC10.xlsx")
DIGEST = "64bbadcdc14c5d06296fb0fd658eb06b64285114ebfbb4422f56e489fc09be74"


def build(path):
    if not path.exists():
        subprocess.run(["curl", "-fsSL", URL, "-o", str(path)], check=True)
    if hashlib.sha256(path.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("ABS workbook changed. Review source before updating.")
    workbook = load_workbook(path, read_only=True, data_only=True)
    rows = workbook["Table 1"].iter_rows(values_only=True, min_row=4)
    if tuple(next(rows)[6:11]) != ("1-4 Employees", "5-19 Employees", "20-199 Employees", "200+ Employees", "Total"):
        raise ValueError("Unexpected ABS employment bands")
    result = {}
    for row in rows:
        code = row[1]
        if not code or len(code) != 5 or not code.isdigit() or code.endswith(("9499", "9799")):
            continue
        if row[3] == "Q" and row[4] == "Health Care and Social Assistance":
            employers, total = "healthEmployers", "healthBusinesses"
        elif row[3] is None and row[4] == "Total":
            employers, total = "employers", "businesses"
        else:
            continue
        area = result.setdefault(code, {})
        if employers in area or any(v is not None and (type(v) != int or v < 0) for v in row[6:11]):
            raise ValueError("Invalid or duplicate ABS observation in " + code)
        bands = row[6:10]
        area[employers] = None if None in bands else sum(bands)
        area[total] = row[10]
    workbook.close()
    if len(result) != 548 or any(len(a) != 4 for a in result.values()):
        raise ValueError("Unexpected LGA matrix")
    if sum(a["employers"] is not None for a in result.values()) != 541:
        raise ValueError("Unexpected non-missing employer count")
    return result


if __name__ == "__main__":
    snapshot = build(Path("emp-businesses.xlsx"))
    Path("employment.json").write_text(json.dumps(snapshot, sort_keys=True, separators=(",", ":")) + "\n")
