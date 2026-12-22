"""Build a point-in-polygon public transport supply snapshot from local data.

Use Python 3.12 with Shapely 2.2.0. Place transport-sources.json alongside
this script. Run python rebuild-transport.py /path/to/feed-directory geo-full.json
in a scratch directory. Expected feed filenames and SHA-256 checksums are
in the manifest. Archive endpoints can advance. Do not reuse this date or
hashes for later editions. Obtain inputs under each provider's terms.
WA data is available free of charge from www.transperth.wa.gov.au.
SA data from Adelaide Metro – Department for Infrastructure and Transport, South Australia.

GTFS scheduled ordinary pickup records for one Tuesday in December 2026,
not live service, network completeness, an accessible trip or unique locations.
Includes only stop/platform IDs in the jurisdiction of the source publisher.
No missing area is assigned zero. See manifest for individual credits and scope.
"""
import argparse, csv, collections, json, io, hashlib
from zipfile import ZipFile
from pathlib import Path
import shapely as shp

DATE='20261222'
BOUNDARIES='2cb7927e180d0c7ad75c59648cc440b3e7399bafecff30f95ae2462dd91f12f2'


def check(path,expected):
    with path.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=expected:
            raise ValueError(f'Input snapshot differs: {path}')


def records(z,fn):
 return csv.DictReader(io.TextIOWrapper(z.open(fn+'.txt'),encoding='utf-8-sig'), skipinitialspace=True)
def process(z,tag):
    serv=set()
    if 'calendar.txt' in z.namelist():
        serv={r['service_id'] for r in records(z,'calendar') if r['start_date']<=DATE<=r['end_date'] and r['tuesday']=='1'}
    if 'calendar_dates.txt' in z.namelist():
        for r in records(z,'calendar_dates'):
            if r['date']==DATE:
                if r['exception_type']=='1':serv.add(r['service_id'])
                elif r['exception_type']=='2':serv.discard(r['service_id'])
    trips={r['trip_id'] for r in records(z,'trips') if r['service_id'] in serv}
    pickups=collections.Counter()
    if trips:
        with io.TextIOWrapper(z.open('stop_times.txt'),encoding='utf-8-sig') as f:
            rows=csv.reader(f,skipinitialspace=True)
            header=next(rows)
            trip=header.index('trip_id')
            stop=header.index('stop_id')
            p=header.index('pickup_type') if 'pickup_type' in header else None
            for r in rows:
                if r and r[trip] in trips and (p is None or r[p] in ('0','')):pickups[r[stop]]+=1
    stops=[]
    for r in records(z,'stops'):
        if r['stop_id'] not in pickups or r.get('location_type','') not in ('','0'):continue
        lon,lat=float(r['stop_lon']),float(r['stop_lat'])
        if not(95<lon<169 and -45<lat<-9): continue
        flag={'1':'yes','2':'no'}.get(r.get('wheelchair_boarding'),'unknown')
        stops.append([r['stop_id'],lon,lat,flag,pickups[r['stop_id']]])
    assert len(stops)==len(set(r[0] for r in stops))
    print(tag,len(trips),'trips', len(pickups),'pickup IDs',len(stops),'valid',flush=True)
    return stops

def build(directory):
    manifest=json.loads(Path(__file__).with_name('transport-sources.json').read_text())
    if set(manifest)!=set('12345678'):
        raise ValueError('Expected eight feed jurisdictions')
    rows=[]
    for state,source in manifest.items():
        for record in source['feeds']:
            feed=record['file']
            path=directory/feed
            check(path,record['sha256'])
            with ZipFile(path) as z:
                if feed=='vicgtfs.zip':
                    out=[]
                    for n in z.namelist():
                        with ZipFile(io.BytesIO(z.read(n))) as q:
                            out.extend(process(q,feed+n))
                else:
                    out=process(z,feed)
                rows.extend([[state,feed,*r] for r in out])
    return rows


def classify(rows,boundaries):
    # Count distinct (state, id, lat, lon) only. Merge identical records across network partitions.
    uniq={}
    dup=0
    conflicts=0
    for s,feed,stop,lon,lat,flag,visits in rows:
        k=(s,stop,lon,lat)
        if k in uniq:
            dup+=1
            if uniq[k]!=flag: conflicts+=1; flag='unknown'
        uniq[k]=flag
    print('duplicates',dup,conflicts,flush=True)
    points=shp.points([(k[2],k[3]) for k in uniq])
    tree=shp.STRtree(points)
    covers=collections.defaultdict(list)
    check(boundaries,BOUNDARIES)
    g=json.loads(boundaries.read_bytes())
    for f in g['features']:
        if not f['geometry']: continue
        code=f['properties']['LGA_CODE_2026']
        poly=shp.geometry.shape(f['geometry'])
        for ix in tree.query(poly,predicate='contains'):covers[ix].append(code)
    out={}
    dropped=collections.Counter()
    for i,((state,stop,lon,lat),flag) in enumerate(uniq.items()):
        if len(covers[i])!=1:dropped[state,'unassigned']+=1; continue
        code=covers[i][0]
        if code[0]!=state:dropped[state,'crossborder']+=1; continue
        item=out.setdefault(code,dict(stops=0,yes=0,no=0,unknown=0))
        item['stops']+=1
        item[flag]+=1
    print('excluded',dropped)
    print(len(out),'LGAs',collections.Counter(a[0] for a in out))
    for s in "12345678":print(s, {k:sum(r[k] for c,r in out.items() if c[0]==s) for k in ['stops','yes','no','unknown']})
    assert all(r['stops']==r['yes']+r['no']+r['unknown'] for r in out.values())
    if len(out)!=423 or sum(r['stops'] for r in out.values())!=109991:
        raise ValueError('Review changes to published coverage')
    Path('transport.json').write_text(json.dumps(out,sort_keys=True))


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument("directory",type=Path)
    parser.add_argument("boundaries",type=Path)
    args=parser.parse_args()
    classify(build(args.directory),args.boundaries)
