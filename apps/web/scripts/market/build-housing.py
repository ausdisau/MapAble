"""ABS Building Approvals, Australia, October 2026. LGA 2025 boundaries, July–October 2026.
Source: https://www.abs.gov.au/statistics/industry/building-and-construction/building-approvals-australia/oct-2026
© Commonwealth of Australia CC BY 4.0. Extraction and filtering of Table 1 total dwellings approved.
Run with python and openpyxl, providing 2026 ABS geographic register JSON to check identifiers.
"""
from pathlib import Path
from openpyxl import load_workbook
import json, re, subprocess, sys, hashlib

root = Path(sys.argv[1] if len(sys.argv)>1 else ".")
cache = root/'housing'
cache.mkdir(exist_ok=True)
url = 'https://www.abs.gov.au/statistics/industry/building-and-construction/building-approvals-australia/oct-2026'
areas = {r['attributes']['LGA_CODE_2026']:r['attributes']['LGA_NAME_2026']
         for r in json.loads((root/'geo.json').read_text())['features']}
areas = {k:v for k,v in areas.items() if re.fullmatch(r'[1-9][0-9]{4}',k) and k[-4:] not in ('9799','9499')}
assert len(areas)==548
results = {}
manifest = []
for state in range(1,9):
    serial = f'{4*state+1:03d}'
    download = f'{url}/87310do{serial}_202610.xlsx'
    path = cache/(serial+'.xlsx')
    if not path.exists():
        subprocess.run(['curl','-fsSL','--retry','2','--max-time','45','-o',str(path),download],check=True)
    book = load_workbook(path,read_only=True,data_only=True)
    rows = list(book['Table_1'].iter_rows(values_only=True,max_col=5))
    book.close()
    assert '2026-2027 FYTD' in rows[3][0] and 'October 2026' in rows[1][0]
    assert rows[4][4].strip()=='Total dwellings' and rows[5][4]=='no.'
    assert int(rows[6][0])==state
    subtotal = 0
    for raw,name,_,_,value in rows[7:]:
        code = str(raw)
        if not code.isdigit(): continue
        assert len(code)==5 and code[0]==str(state) and code not in results
        assert type(value)==int and value>=0
        subtotal += value
        if code.endswith(('9799','9499')):
            assert value==0
            continue
        assert code in areas
        assert name.strip()==areas[code] or (state==1 and name.strip() in (areas[code]+' Regional',areas[code]+' Shire')), (code,name,areas[code])
        results[code]=value
    assert subtotal==rows[6][4], (state,subtotal,rows[6][4])
    manifest.append(dict(url=download,state=state,subtotal=subtotal,sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
assert set(areas)-set(results)=={'99399'}
(root/'housing.json').write_text(json.dumps(results,sort_keys=True))
(root/'housing-manifest.json').write_text(json.dumps(manifest,indent=2))
print('Total areas, approvals, nil/rounded, Ryde:',len(results),sum(results.values()),list(results.values()).count(0),results['16700'])
