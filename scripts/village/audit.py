"""S0 of docs/plans/settlement-fill.md: for every place point, how its footprint group compares with its OSM residential
area. Offline: it changes nothing in the app. Land use and roads come from the same pinned Overture release as the
footprints (base theme land_use, transportation theme segment), so no new source or credit is needed.

python -I scripts/village/audit.py fetch <source.json> <dir>        land_use.parquet and roads.parquet of the box
python -I scripts/village/audit.py run <source.json> <buildings.parquet> <bounds.json> <dir> <out.md> [<out.csv>]

`buildings.parquet` is what fetch.py writes. The groups are rebuilt here exactly as groups.py builds them (same raster,
same seeds) and judged as rule.ts judges them, and the kept counts are checked against source.json's `expected`."""
import collections
import csv
import json
import math
import sys

import numpy as np
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq
import shapely
from scipy import ndimage
from scipy.spatial import cKDTree

# groups.py's constants, and rule.ts's
CELL, SEED_M, SEEDS, WIDEST_M, KY = 20, 250, 5, 2150, 111320
RULE_EXTENT_M, RULE_HOUSES, RULE_OSM = 2000, 10, .5
OSM = 'OpenStreetMap'
# this audit's own
TYPICAL = (6, 8)              # houses per ha in a built-up Israeli village or community
HALF = TYPICAL[0] / 2         # S2's gate: below half the typical density
NEAR_POLYGON_M = 250          # a point outside every residential polygon takes the nearest within this
STREET_NEAR_M = 50            # a street sample this far from every footprint is an empty street
BIG_M2 = 400                  # a footprint this large is a coop, barn or greenhouse more often than a house
FARM_USE = {'agriculture', 'horticulture'}
KINDS = ['city', 'town', 'village', 'hamlet']
CAVEATS = '''## Caveats

- A residential polygon is what an OSM mapper drew: often the planned or fenced boundary, not built ground. A low \
density is therefore an upper bound on missing houses, never a count of them. Moshavim (farmyards), kibbutzim (barns, \
gardens) and young communities (planned plots) all fall below 6–8/ha with complete data.
- 634 points (mostly hamlets, farms and Bedouin or West Bank places) have no residential polygon within 250 m and \
cannot be judged; they are drawn from their group or from WorldCover as before.
- "Unlinked" counts footprints whose middle is inside the polygon. A group may also reach outside its polygon (its \
footprints there are in **group** but not in **linked**), and one polygon can hold several place points.
- Street length is OSM `highway=residential` as Overture carries it (road class `residential`); `living_street`, \
`service` and unclassified streets are not counted. Many Bedouin and West Bank villages have none mapped, so S2's \
street gate gives them nothing.
- "Empty street" is measured against the footprints of this release: it cannot tell an unbuilt plot from a house \
that is not mapped. Only imagery or a newer release can.

'''
# The one place the plan names; its numbers come from the run, its reading from them and from the CBS figures quoted
# (Wikipedia's infobox, read 2 Dec 2026: 443 at the end of 2021, 469 in 2022, 536 in 2023, 675 in 2024). Not an app input.
SHLOMIT = '''**Reading.** Shlomit's missing houses are **not unlinked footprints**: the pinned release holds {in_polygon} \
footprints inside its {ha:g} ha polygon and {group_in_polygon} of them are already in its group; only {unlinked} are \
not, so S1 would take it from {group} to {merged} footprints and its extent from {extent_m} m to {merged_extent_m} m, \
short of the plan's 0.8 km. The rest of the polygon is **mostly not houses yet**, by three signs in the same data:

- about {farm_ha:g} ha of its west is mapped in OSM as `landuse=farmland` overlapping the residential polygon, so the \
polygon is drawn to the planned boundary rather than round built ground ({built_ha:.0f} ha remain);
- {empty_street_m} m of its {street_m} m of `highway=residential` ({empty_share:.0%}) runs more than 50 m from any \
footprint, in the north and north-east: a newly laid-out neighbourhood, built but unmapped, or not yet built (the \
data cannot tell which; imagery would);
- the population fits the footprints: the CBS counted 443 residents at the end of 2021 and 675 in 2024 (Wikipedia). At \
4–5 people a household that is 135–170 homes, against {group} footprints. The plan's 350–500 (6–8/ha over the whole \
polygon) overstates the place by about three times; the approved plans for 500 and then 1000 more families explain the \
size of the polygon.

So: **both, but mostly neither** — a few houses of the newest streets are probably unmapped, and most of the polygon is \
planned but unbuilt. Shlomit draws only about 20 houses chiefly because of how its {extent_m} m extent and the land band \
are drawn (`room.ts`, `count.ts`), not because footprints are missing. S1 adds {unlinked}; S2 at half the typical \
density along its empty streets would add houses that are probably not there. Shlomit is the plan's example of an \
unbuilt planned neighbourhood that should get none, or very few.'''


def fetch(source, out):
    with open(source, encoding='utf8') as file:
        pin = json.load(file)
    w, s, e, n = pin['box']
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
    root = f'overturemaps-us-west-2/release/{pin["release"]}'
    at = lambda name: pc.field('bbox', name)
    inside = (at('xmin') < e) & (at('xmax') > w) & (at('ymin') < n) & (at('ymax') > s)
    land = ds.dataset(f'{root}/theme=base/type=land_use', filesystem=s3, format='parquet')
    table = land.to_table(columns=['id', 'geometry', 'bbox', 'subtype', 'class', 'names', 'source_tags', 'sources'], filter=inside)
    pq.write_table(table, f'{out}/land_use.parquet', compression='zstd')
    print(f'land_use: {table.num_rows} in the box, {pc.sum(pc.equal(table["class"], "residential")).as_py()} of class residential')
    roads = ds.dataset(f'{root}/theme=transportation/type=segment', filesystem=s3, format='parquet')
    table = roads.to_table(columns=['id', 'geometry', 'bbox', 'class'], filter=inside & (pc.field('subtype') == 'road'))
    pq.write_table(table, f'{out}/roads.parquet', compression='zstd')
    print(f'roads: {table.num_rows} segments, {pc.sum(pc.equal(table["class"], "residential")).as_py()} of class residential')


def tag(tags, key):
    return dict(tags or []).get(key)


def run(source, parquet, bounds, data, out_md, out_csv=None):
    with open(source, encoding='utf8') as file:
        pin = json.load(file)
    W, S, E, N = pin['box']
    KX = KY * math.cos(math.radians((S + N) / 2))

    # ---- footprints and groups, as groups.py makes them
    table = pq.read_table(parquet)
    first = pc.list_element(table['sources'], 0)
    dataset = np.array(pc.struct_field(first, 'dataset').to_pylist(), object)
    geom = shapely.from_wkb(table['geometry'].to_numpy())
    rect = np.stack([pc.struct_field(table['bbox'], f).to_numpy() for f in ('xmin', 'ymin', 'xmax', 'ymax')], 1).astype(float)
    lat_mid = (rect[:, 1] + rect[:, 3]) / 2
    area = shapely.area(geom) * KY * KY * np.cos(np.radians(lat_mid))
    keep = area >= pin['minAreaM2']
    rect, area, dataset = rect[keep], area[keep], dataset[keep]
    del geom, table
    xy = (rect - [W, S, W, S]) * [KX, KY, KX, KY]
    cells = np.floor(xy / CELL).astype(int)
    rows, cols = int((N - S) * KY / CELL) + 2, int((E - W) * KX / CELL) + 2
    cells = np.clip(cells, 0, [cols - 1, rows - 1, cols - 1, rows - 1])
    raster = np.zeros((rows, cols), bool)
    for x0, y0, x1, y1 in np.unique(cells, axis=0):
        raster[y0:y1 + 1, x0:x1 + 1] = True
    label, count = ndimage.label(ndimage.binary_dilation(raster, np.ones((3, 3), bool)), np.ones((3, 3), int))
    del raster
    mid = (xy[:, :2] + xy[:, 2:]) / 2
    at = np.clip(np.floor(mid / CELL).astype(int), 0, [cols - 1, rows - 1])
    own = label[at[:, 1], at[:, 0]]
    del label
    order = np.argsort(own, kind='stable')
    start = np.searchsorted(own[order], np.arange(count + 2))
    tree = cKDTree(mid)
    lat = (rect[:, 1] + rect[:, 3]) / 2
    lon = (rect[:, 0] + rect[:, 2]) / 2
    is_osm = dataset == OSM

    def members(seeds):
        return np.sort(np.concatenate([order[start[g]:start[g + 1]] for g in seeds]))

    def extent(index):
        """rule.ts: the larger side of the box of the rounded middles, in metres from the south-west corner."""
        a, o = np.round(lat[index], 6), np.round(lon[index], 6)
        c = math.floor(a.min() * 1e5) / 1e5
        kx = KY * math.cos(math.radians(c))
        return max(np.ptp(o) * kx, np.ptp(a) * KY)

    def verdict(index):
        if np.ptp(mid[index], axis=0).max() > WIDEST_M or extent(index) > RULE_EXTENT_M:
            return 'wide'
        if len(index) < RULE_HOUSES:
            return 'few'
        return 'machine' if is_osm[index].mean() < RULE_OSM else 'kept'

    with open(bounds, encoding='utf8') as file:
        bfile = json.load(file)
    points = bfile['points']
    admin_name = {b['at']: b.get('name') for b in bfile['bounds']}
    place_seeds = []
    for p_lat, p_lon, *_ in points:
        far, near = tree.query([(p_lon - W) * KX, (p_lat - S) * KY], SEEDS)
        place_seeds.append(frozenset(int(own[i]) for d, i in zip(far, near) if d < SEED_M))
    groups = {}
    for seeds in set(place_seeds):
        if seeds:
            index = members(seeds)
            groups[seeds] = dict(index=index, verdict=verdict(index), places=0)
    for seeds in place_seeds:
        if seeds:
            groups[seeds]['places'] += 1
    kept = [g for g in groups.values() if g['verdict'] == 'kept']
    check = dict(groups=len(kept), places=sum(g['places'] for g in kept), houses=sum(len(g['index']) for g in kept))
    for key, value in check.items():
        if value != pin['expected'][key]:
            print(f'WARNING: {key} {value}, source.json expects {pin["expected"][key]}')
    print('kept as built:', check)

    # ---- residential polygons and roads from the same release
    land = pq.read_table(f'{data}/land_use.parquet')
    use_class = np.array(land['class'].to_pylist(), object)
    use_sub = np.array(land['subtype'].to_pylist(), object)
    use_geom = shapely.from_wkb(land['geometry'].to_numpy())
    use_tags = land['source_tags'].to_pylist()
    use_name = pc.struct_field(land['names'], 'primary').to_pylist()
    use_id = [s[0]['record_id'] if s else '' for s in land['sources'].to_pylist()]
    polygonal = np.isin(shapely.get_type_id(use_geom), [3, 6])
    res = np.flatnonzero((use_class == 'residential') & polygonal)
    farm = np.flatnonzero(np.isin(use_sub, list(FARM_USE)) & polygonal)
    building = np.flatnonzero(use_class == 'construction') if (use_class == 'construction').any() else np.array([], int)
    res_tree, farm_tree = shapely.STRtree(use_geom[res]), shapely.STRtree(use_geom[farm])
    build_tree = shapely.STRtree(use_geom[building])
    roads = pq.read_table(f'{data}/roads.parquet')
    road_class = np.array(roads['class'].to_pylist(), object)
    street_geom = shapely.from_wkb(roads['geometry'].to_numpy()[road_class == 'residential'])
    street_tree = shapely.STRtree(street_geom)
    mids = shapely.points(np.stack([lon, lat], 1))
    mid_tree = shapely.STRtree(mids)
    print(f'{len(res)} residential polygons, {len(street_geom)} residential street segments')

    def metric(g, c_lat):
        k = np.array([KY * math.cos(math.radians(c_lat)), KY])
        return shapely.transform(g, lambda c: c * k)

    def ha(g):
        c = shapely.centroid(g)
        return shapely.area(g) * KY * KY * math.cos(math.radians(shapely.get_y(c))) / 1e4

    polygon_of = []
    for p_lat, p_lon, *_ in points:
        p = shapely.Point(p_lon, p_lat)
        found = res_tree.query(p, predicate='within')
        if len(found):
            polygon_of.append(int(res[min(found, key=lambda i: shapely.area(use_geom[res[i]]))]))
            continue
        i, d = res_tree.query_nearest(p, max_distance=NEAR_POLYGON_M / KY * 1.3, return_distance=True)
        if len(i):
            g = use_geom[res[i[0]]]
            near = shapely.shortest_line(p, g)
            if shapely.length(metric(near, p_lat)) <= NEAR_POLYGON_M:
                polygon_of.append(int(res[i[0]]))
                continue
        polygon_of.append(None)

    polygon_facts = {}
    for u in set(x for x in polygon_of if x is not None):
        g = use_geom[u]
        c_lat = shapely.get_y(shapely.centroid(g))
        inside = mid_tree.query(g, predicate='contains')
        pieces = shapely.intersection(street_geom[street_tree.query(g)], g)
        street_m = float(shapely.length(metric(pieces, c_lat)).sum())
        empty_m = 0.
        if street_m > 0:
            dense = shapely.segmentize(pieces, 10 / KY)
            coords = shapely.get_coordinates(dense)
            if len(coords):
                d, _ = tree.query((coords - [W, S]) * [KX, KY])
                empty_m = street_m * float((d > STREET_NEAR_M).mean())
        farm_ha = 0.
        near_farm = farm_tree.query(g, predicate='intersects')
        if len(near_farm):
            farm_ha = ha(shapely.intersection(shapely.union_all(use_geom[farm[near_farm]]), g)) if len(near_farm) else 0
        building_ha = 0.
        near_b = build_tree.query(g, predicate='intersects')
        if len(near_b):
            building_ha = ha(shapely.intersection(shapely.union_all(use_geom[building[near_b]]), g))
        polygon_facts[u] = dict(inside=np.sort(inside), ha=ha(g), street_m=street_m, empty_m=empty_m, farm_ha=farm_ha,
                                construction_ha=building_ha, name=use_name[u] or tag(use_tags[u], 'name'),
                                wiki=tag(use_tags[u], 'wikipedia') or '', osm=use_id[u])

    # ---- one row per place point
    out = []
    for n, ((p_lat, p_lon, kind, _), seeds, u) in enumerate(zip(points, place_seeds, polygon_of)):
        g = groups.get(seeds)
        index = g['index'] if g else np.array([], int)
        pf = polygon_facts.get(u)
        row = dict(n=n, lat=p_lat, lon=p_lon, kind=KINDS[kind], name=(pf and pf['name']) or admin_name.get(n) or '',
                   group=len(index), osm_share=round(float(is_osm[index].mean()), 2) if len(index) else None,
                   extent_m=round(extent(index)) if len(index) else None, places_in_group=g['places'] if g else 0)
        if g:
            row['verdict'] = g['verdict']
        else:
            row['verdict'] = 'no group' if pf is not None and len(pf['inside']) else 'bare'
        if pf is not None:
            linked = np.isin(pf['inside'], index)
            loose = pf['inside'][~linked]
            merged = np.union1d(index, loose)
            row.update(polygon=pf['osm'], ha=round(pf['ha'], 1), in_polygon=len(pf['inside']), group_in_polygon=int(linked.sum()),
                       unlinked=len(loose), unlinked_osm=int(is_osm[loose].sum()),
                       street_m=round(pf['street_m']), empty_street_m=round(pf['empty_m']),
                       farm_ha=round(pf['farm_ha'], 1), construction_ha=round(pf['construction_ha'], 1),
                       big_share=round(float((area[pf['inside']] >= BIG_M2).mean()), 2) if len(pf['inside']) else None,
                       density=round(len(pf['inside']) / pf['ha'], 2) if pf['ha'] else None,
                       group_density=round(int(linked.sum()) / pf['ha'], 2) if pf['ha'] else None,
                       merged=len(merged), merged_extent_m=round(extent(merged)) if len(merged) else None,
                       merged_verdict=verdict(merged) if len(merged) else None, wiki=pf['wiki'])
        out.append(row)

    for row in out:
        row['case'] = case_of(row)
        row['flags'] = ', '.join(flags_of(row))
    if out_csv:
        keys = list(dict.fromkeys(k for row in out for k in row))
        with open(out_csv, 'w', encoding='utf8', newline='') as file:
            writer = csv.DictWriter(file, keys)
            writer.writeheader()
            writer.writerows(out)
    write_md(out, out_md, pin, check, len(res), len(street_geom))


def case_of(r):
    """What would mend the place. A kept group: `ok` (its own footprints reach half the typical density in its polygon),
    `S1` (the polygon's footprints do, unlinked), `S2` (they do not). No kept group: `S1 keeps` (joining the polygon's
    footprints would make a kept group), else `not kept` (drawn from WorldCover cells, S1 and S2 do not reach it).
    `no polygon` / `tiny polygon` cannot be judged against a residential area."""
    if r.get('ha') is None:
        return 'no polygon'
    if r['ha'] < 2:
        return 'tiny polygon'
    if r['verdict'] != 'kept':
        return 'S1 keeps' if r['merged_verdict'] == 'kept' else 'not kept'
    if r['group_density'] >= HALF:
        return 'ok'
    return 'S1' if r['density'] >= HALF else 'S2'


def flags_of(r):
    if r.get('ha') is None:
        return []
    out = []
    if 'מושב' in r['wiki']:
        out.append('moshav (farmyards in the polygon)')
    if r['farm_ha'] >= .2 * r['ha']:
        out.append(f'farmland mapped inside ({r["farm_ha"]:.0f} ha)')
    if r['big_share'] is not None and r['big_share'] >= .25 and r['in_polygon'] >= 10:
        out.append(f'{r["big_share"]:.0%} footprints ≥{BIG_M2} m²')
    if r['construction_ha'] >= 1:
        out.append(f'construction mapped ({r["construction_ha"]:.0f} ha)')
    if r['street_m'] >= 300 and r['empty_street_m'] >= .5 * r['street_m']:
        out.append('streets without houses (unbuilt or unmapped)')
    if r['ha'] >= 20 and r['street_m'] < 10 * r['ha'] and r['density'] < HALF:
        out.append('under 10 m of street per ha')
    if r['merged_verdict'] == 'wide' and r['verdict'] != 'wide':
        out.append('S1 would make it wide')
    return out


def fmt(v):
    if v is None:
        return ''
    if isinstance(v, float):
        return f'{v:g}'
    return str(v).replace('|', '/')


def table(rows, cols):
    head = '| ' + ' | '.join(c for c, _ in cols) + ' |\n|' + '---|' * len(cols) + '\n'
    return head + ''.join('| ' + ' | '.join(fmt(r.get(k)) for _, k in cols) + ' |\n' for r in rows)


def write_md(rows, path, pin, check, n_res, n_streets):
    places = len(rows)
    by_verdict = collections.Counter(r['verdict'] for r in rows)
    with_polygon = [r for r in rows if r.get('ha') is not None]
    small = [r for r in rows if r['kind'] in ('village', 'hamlet')]
    case = collections.Counter(r['case'] for r in rows)
    case_small = collections.Counter(r['case'] for r in small)

    def worst_of(pool):
        seen, out = set(), []
        for r in sorted(pool, key=lambda r: (r['density'], -r['ha'])):
            if r['polygon'] not in seen:
                seen.add(r['polygon'])
                out.append(r)
        return out[:30]

    for r in rows:
        r['short'] = round(TYPICAL[0] * r['ha'] - r['in_polygon']) if r.get('ha') else None
        r['at'] = f'{r["lat"]:.4f}, {r["lon"]:.4f}'
    villages = [r for r in with_polygon if r['ha'] >= 5 and r['kind'] in ('village', 'hamlet')]
    worst = worst_of(villages)
    worst_kept = worst_of([r for r in villages if r['verdict'] == 'kept'])
    shlomit = min(rows, key=lambda r: (r['lat'] - 31.1685) ** 2 + (r['lon'] - 34.3036) ** 2)
    kept = [r for r in small if r['verdict'] == 'kept' and r.get('ha') is not None and r['ha'] >= 2]
    grows = [r for r in kept if r['merged_extent_m'] >= 1.2 * r['extent_m'] + 1 and r['merged'] >= r['group'] + 10]
    to_wide = [r for r in kept if r['merged_verdict'] == 'wide']
    s2 = [r for r in small if r['case'] == 'S2']
    s2_flagged = [r for r in s2 if r['flags']]
    with open(path, 'w', encoding='utf8') as file:
        w = file.write
        w('# Settlement audit (S0 of docs/plans/settlement-fill.md)\n\n')
        w(f'Generated by `scripts/village/audit.py` from Overture release {pin["release"]} (buildings, base/land_use, '
          'transportation/segment) and `public/data/city/bounds.json`. Coverage: the whole box of `source.json` '
          f'{pin["box"]}, every place point. {n_res} `landuse=residential` polygons (Overture land_use class '
          f'`residential`, all from OSM) and {n_streets} `highway=residential` segments (Overture road class `residential`).\n\n')
        w(f'Groups rebuilt as `groups.py` builds them and judged as `rule.ts` does; kept: {check} '
          f'(source.json expects {pin["expected"]["groups"]} / {pin["expected"]["places"]} / {pin["expected"]["houses"]}).\n\n')
        w('## Columns\n\n'
          '- **group**: footprints in the place\'s group (whatever its verdict). **verdict**: `kept` (drawn), `wide` (> 2 km), '
          '`few` (< 10), `machine` (< 50 % OSM); `no group`: no footprint within 250 m of the point but footprints in its '
          'residential polygon; `bare`: neither. In the tiles every place without a kept group is listed as `bare` and '
          'drawn from WorldCover cells.\n'
          '- **polygon**: the smallest OSM residential polygon holding the point, else the nearest within 250 m. **ha**: its area.\n'
          '- **in poly**: kept footprints (≥ 30 m²) whose middle is inside it; **linked**: of them, in the group; '
          '**unlinked**: not in the group (of them OSM-drawn); **dens.**: in poly per ha; **grp dens.**: linked per ha.\n'
          f'- **street m**: `highway=residential` length inside; **empty m**: of it, more than {STREET_NEAR_M} m from any footprint '
          '(where S2 could fill: unbuilt plots or unmapped houses).\n'
          '- **merged**: group plus unlinked footprints (what S1 would make), its extent and verdict.\n'
          f'- **case**: for a kept group, `ok` its own footprints reach {HALF:g}/ha (half the typical {TYPICAL[0]}–{TYPICAL[1]}/ha) '
          'in its polygon, `S1` all the polygon\'s footprints reach it but the group alone does not, `S2` even all fall short. '
          'Without a kept group: `S1 keeps` joining the polygon\'s footprints would make a kept group, else `not kept`. '
          '`no polygon` / `tiny polygon` (< 2 ha) cannot be judged.\n'
          f'- **short**: houses missing to {TYPICAL[0]}/ha (an upper bound: see the flags and Shlomit).\n'
          f'- **flags** (likely false positives of a low density): moshav by its wikipedia tag (farmyards inside by design); '
          f'farmland/orchard/greenhouse land use mapped inside (≥ 20 % of the polygon); ≥ 25 % footprints of ≥ {BIG_M2} m² '
          '(coops, barns); construction land use inside; half the street length without houses; under 10 m of street per ha; '
          'S1 would push the group over 2 km.\n\n')
        w(CAVEATS)
        w('## How many places\n\n')
        w(f'{places} place points; {len(with_polygon)} have a residential polygon. Verdicts: '
          + ', '.join(f'{k} {v}' for k, v in by_verdict.most_common()) + '.\n\n')
        w('| case | all points | villages and hamlets |\n|---|---|---|\n')
        for k in ['ok', 'S1', 'S2', 'S1 keeps', 'not kept', 'tiny polygon', 'no polygon']:
            w(f'| {k} | {case[k]} | {case_small[k]} |\n')
        w(f'\nOf the {len(kept)} kept village and hamlet points with a polygon of 2 ha or more: {case_small["ok"]} are `ok`, '
          f'{case_small["S1"]} would be mended by S1 alone, {len(s2)} are `S2`, and {len(s2_flagged)} of those carry a '
          f'false-positive flag. S1 would widen {len(grows)} kept groups by 20 % or more (with 10 houses or more), and push '
          f'{len(to_wide)} over 2 km. Without a kept group, S1 would newly keep {case_small["S1 keeps"]} village and hamlet points.\n\n')
        cols = [('place', 'name'), ('kind', 'kind'), ('at', 'at'), ('verdict', 'verdict'), ('group', 'group'),
                ('ha', 'ha'), ('in poly', 'in_polygon'), ('linked', 'group_in_polygon'), ('unlinked', 'unlinked'),
                ('dens.', 'density'), ('street m', 'street_m'), ('empty m', 'empty_street_m'), ('short', 'short'),
                ('case', 'case'), ('flags', 'flags')]
        w('## The 30 worst kept groups (villages and hamlets drawn from footprints)\n\n'
          'Polygons of at least 5 ha, lowest footprints per ha first, one row per polygon.\n\n')
        w(table(worst_kept, cols))
        w('\n## The 30 worst villages and hamlets of any verdict\n\n'
          'The same, whatever the verdict. Groups that are not kept are drawn from WorldCover cells, which S1 and S2 do '
          'not change unless S1 makes them kept.\n\n')
        w(table(worst, cols))
        w('\n## Kept groups S1 would push over 2 km\n\n'
          'Joining every footprint of the polygon would make these `wide` and drop them from the tiles: S1 must cap the '
          'merge, or leave them as they are.\n\n')
        w(table(sorted(to_wide, key=lambda r: r['merged_extent_m']), cols[:9] + [('extent', 'extent_m'),
              ('merged', 'merged'), ('merged ext.', 'merged_extent_m')]))
        w('\n## Shlomit\n\n')
        w(table([shlomit], cols + [('merged', 'merged'), ('merged ext.', 'merged_extent_m'), ('merged verdict', 'merged_verdict'),
                                   ('extent', 'extent_m'), ('OSM share', 'osm_share')]))
        w('\n' + SHLOMIT.format(**shlomit, built_ha=shlomit['ha'] - shlomit['farm_ha'],
                                empty_share=shlomit['empty_street_m'] / shlomit['street_m']) + '\n')
        w('\n## Every place point\n\n')
        full = [('#', 'n'), ('place', 'name'), ('kind', 'kind'), ('at', 'at'), ('verdict', 'verdict'), ('group', 'group'),
                ('ha', 'ha'), ('in poly', 'in_polygon'), ('linked', 'group_in_polygon'), ('unlinked', 'unlinked'),
                ('unl. OSM', 'unlinked_osm'), ('dens.', 'density'), ('grp dens.', 'group_density'), ('street m', 'street_m'),
                ('empty m', 'empty_street_m'), ('merged', 'merged'), ('merged ext.', 'merged_extent_m'),
                ('merged verdict', 'merged_verdict'), ('case', 'case'), ('flags', 'flags')]
        w(table(rows, full))
    print(f'wrote {path}: {places} points')


if __name__ == '__main__':
    if sys.argv[1:2] == ['fetch']:
        fetch(*sys.argv[2:])
    elif sys.argv[1:2] == ['run']:
        run(*sys.argv[2:])
    else:
        sys.exit(__doc__)
