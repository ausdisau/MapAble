"""Rebuild census.json from the ABS 2021 Census General Community Profile (LGA 2021).
Run with python3 build-census.py. Only Python's standard library and curl are needed.

Based on Australian Bureau of Statistics data.
ABS data used with permission from the Australian Bureau of Statistics.
https://www.abs.gov.au/census/find-census-data/datapacks
2021 Census General Community Profile, 2021 Local Government Areas, all Australia,
2021 Census first and second releases (2022), DataPack revision March 2023.
Accessed 22 December 2026. CC BY 4.0 https://creativecommons.org/licenses/by/4.0/
Selected and renamed fields. G62 adds mutually exclusive travel categories.
"""
from pathlib import Path
import csv, hashlib, io, json, re, subprocess, zipfile

FILE = "2021_GCP_LGA_for_AUS_short-header.zip"
URL = "https://www.abs.gov.au/census/find-census-data/datapacks/download/" + FILE
DIGEST = "7d7f0132c73c42b23ebb28df85424f6483a5062f44f0233d2b60a499fbe71dd2"
MAP = {
    # Australian dollars per week. A zero median is not evidence of a free tenancy.
    "G02": {"rent":"Median_rent_weekly"},
    # All persons, core activity assistance. This is not a count of NDIS participants.
    "G18": {"need":"P_Tot_Need_for_assistance", "population":"P_Tot_Tot"},
    # Persons 15+ providing unpaid assistance due to disability, health or age.
    "G25": {"unpaid":"P_Tot_prvided_unpaid_assist", "adults":"P_Tot_Tot"},
    # Occupied private dwellings. No motor vehicle does not measure transit accessibility.
    "G34": {"noCar":"Num_MVs_per_dweling_0_MVs", "dwellings":"Total_dwelings"},
    "G37": {"rented":"R_Tot_Total", "tenureTotal":"Total_Total"},
    # Residents aged 15+. Part-time workers are a subset of employed persons.
    "G46B": {"employed":"P_Tot_Emp_Tot", "partTime":"P_Emp_PartT_Tot",
             "unemployed":"P_Tot_Unemp_Tot", "labourForce":"P_Tot_LF_Tot",
             "workingAgeTotal":"P_Tot_Tot"},
    # Employed residents aged 15+ by industry. This is not a local jobs or shift count.
    "G54C": {"healthSocial":"P_HlthCare_SocAs_Tot"},
    "G54D": {"industryTotal":"P_Tot_Tot"},
    # On Census day, residents 15+ in employment, affected by COVID restrictions.
    # Travel total includes worked at home, did not travel and method not stated.
    # Only identifiable public transport categories. Other multimodal journeys
    # (e.g. tram and car) cannot reliably be classified in this table.
    "G62": {"travelTotal":"Tot_P","workHome":"Worked_home_P",
            "commuters":("One_method_Train_P","One_method_Bus_P","One_method_Ferry_P",
                         "One_met_Tram_or_lt_rail_P","Two_methods_Train_Tot_P",
                         "Two_methods_Bus_Tot_P","Three_meth_Tr_2_oth_meth_P",
                         "Three_met_Bs_2_ot_met_ex_tr_P")}
}


def extract(data):
    if hashlib.sha256(data).hexdigest() != DIGEST:
        raise ValueError("ABS archive changed. Review fields, licence and methodology before use.")
    out = {}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for table, fields in MAP.items():
            name = f"2021 Census GCP Local Government Areas for AUS/2021Census_{table}_AUST_LGA.csv"
            seen = set()
            with archive.open(name) as stream:
                for row in csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig")):
                    code = row["LGA_CODE_2021"].removeprefix("LGA")
                    if code.endswith(("9499", "9799")) or code == "ZZZZZ":
                        continue
                    if not re.fullmatch("[1-9][0-9]{4}", code) or code in seen:
                        raise ValueError((table, code))
                    seen.add(code)
                    target = out.setdefault(code, {})
                    for key, raw in fields.items():
                        columns = (raw,) if isinstance(raw, str) else raw
                        vals = [row[c] for c in columns]
                        target[key] = None if "" in vals else sum(int(v) for v in vals)
            if len(seen) != 547 or seen != out.keys():
                raise ValueError(f"Inconsistent 2021 area coverage in {table}")
    return out


if __name__ == "__main__":
    archive = Path(FILE)
    data = archive.read_bytes() if archive.is_file() else subprocess.check_output(
        ["curl","--max-time","120","--fail","--silent","--show-error","--location",URL])
    payload = extract(data)
    Path("census.json").write_text(json.dumps(payload, sort_keys=True, separators=(",", ":"))+"\n")
