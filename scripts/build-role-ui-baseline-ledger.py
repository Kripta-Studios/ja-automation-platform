"""Build the row-level follow-up ledger for the archived deployed-image census."""
from pathlib import Path
import collections
import csv
import gzip
import hashlib
import io
import json
import re
from urllib.parse import parse_qs, urlsplit

BASE = Path(__file__).resolve().parents[1] / 'docs/evidence/element-inventory-2026-12-06'
SOURCE = BASE / 'deployed/elements.csv.gz'
OUT = BASE / 'baseline-ledger'
AREAS = {
    '': 'home', 'accounting': 'money', 'approvals': 'approvals', 'audit': 'management',
    'billing': 'billing', 'clients': 'management', 'crew': 'worker', 'documents': 'reports',
    'expenses': 'expenses', 'finance': 'money', 'help': 'navigation', 'ledger': 'money',
    'manage': 'management', 'notifications': 'navigation', 'pay': 'worker',
    'planning': 'worker', 'profile': 'worker', 'projects': 'management', 'reports': 'reports',
    'supplier': 'suppliers', 'time': 'worker',
}


def area(row):
    selector = row['selector']
    if selector.startswith(('#portal-navigation', '#account-menu')):
        return 'navigation'
    route = urlsplit(row['route'])
    section = route.path.split('/')[1]
    tab = parse_qs(route.query).get('tab', [''])[0]
    if section == 'projects':
        if route.path.endswith('/calculation'):
            return 'money'
        if route.path.endswith('/closeout'):
            return 'reports'
        if tab in ('expenses', 'billing', 'invoices', 'hours', 'work'):
            return {'invoices': 'billing', 'hours': 'worker', 'work': 'worker'}.get(tab, tab)
    if section == 'approvals' and tab in ('expenses', 'time', 'reports'):
        return 'worker' if tab == 'time' else tab
    if route.path == '/manage/worker-pay':
        return 'money'
    return AREAS[section]


def classify(row):
    if row['kind'] == 'action':
        if row['clicked'] == 'True' and row['status'] == 'pass':
            return 'direct outcome recorded', 'Inspect observed for the exact interaction and outcome'
        if row['disabled'] == 'True':
            return 'disabled state observed', 'Check the eligibility rule and the corresponding enabled state'
        if row['reviewClass'] == 'Input field, no submission':
            return 'input untested', 'Enter a representative value and verify validation, resulting record or filter'
        if row['tag'] == 'a':
            return 'action unresolved', 'Activate this link and check destination, role and selected record or filter'
        if row['tag'] == 'summary':
            return 'action unresolved', 'Toggle and check the disclosure contents in both states'
        return 'action unresolved', 'Activate and check labelled effect, including persisted state when applicable'
    kind = row['kind']
    if kind in ('amount', 'duration', 'calculation explanation') or row['valueType'] in ('financial amount', 'duration'):
        return 'explanation unresolved', 'Open the relevant breakdown and reconcile units, period, and contributing records'
    if kind == 'status':
        return 'meaning unresolved', 'Confirm the status against its record and permitted transitions for this role'
    if kind in ('number or date', 'calendar term'):
        return 'meaning unresolved', 'Confirm identifier, count, date or schedule against its source and scope'
    return 'copy observed', 'Review label and association in context; assess whether an action is promised'


def write_table(name, rows):
    stream = io.StringIO(newline='')
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]), lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
    (OUT / name).write_bytes(gzip.compress(stream.getvalue().encode(), mtime=0))


def main():
    with gzip.open(SOURCE, 'rt', encoding='utf-8-sig', newline='') as source:
        rows = list(csv.DictReader(source))
    ids = {row['elementId'] for row in rows}
    if len(ids) != len(rows) or len(rows) != 32990:
        raise ValueError('Expected the archived 32,990 distinct baseline observations')
    groups = collections.defaultdict(list)
    by_selector = {(r['role'], r['route'], r['state'], r['selector']): r['elementId']
                   for r in rows if r['kind'] == 'action'}
    for row in rows:
        role, route, state = (row[k] for k in ('role', 'route', 'state'))
        evidence, check = classify(row)
        route_family = re.sub(r'^/(projects|clients|billing/invoices)/[^/?]+', r'/\1/:id', route)
        if row['selector'].startswith(('#portal-navigation', '#account-menu')):
            route_family = 'shared navigation'
        key = (route_family,) + tuple(row[k] for k in ('role', 'selector', 'kind', 'tag', 'inputType',
                                     'context', 'label', 'href', 'disabled', 'expanded'))
        groups[key].append(row['elementId'])
        row.update(area=area(row), disposition=evidence, requiredCheck=check,
                   sameControlFirst=groups[key][0],
                   enclosingActionId=by_selector.get((role, route, state, row['ownerControl']), ''))
        linked = [row['equivalentClickId']] + re.findall(r'\[([a-f0-9]{16})\]', row['nearbyControls'])
        row['linkedEvidenceIds'] = '|'.join(dict.fromkeys(i for i in linked if i in ids))
    counts = collections.Counter(r['disposition'] for r in rows)
    queue = [dict(elementId=r['elementId'], role=r['role'], area=r['area'], route=r['route'],
                  state=r['state'], label=r['label'], disposition=r['disposition'],
                  requiredCheck=r['requiredCheck'], sameControlFirst=r['sameControlFirst'])
             for r in rows if r['disposition'] != 'direct outcome recorded']
    OUT.mkdir(exist_ok=True)
    write_table('elements.csv.gz', rows)
    write_table('unresolved.csv.gz', queue)
    summary = dict(source='deployed/elements.csv.gz', inputSha256=hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
                   total=len(rows), unresolved=len(queue), disposition=dict(sorted(counts.items())),
                   repeatedObservations=sum(len(group)-1 for group in groups.values()),
                   areas={k: dict(sorted(collections.Counter(r['disposition'] for r in rows if r['area']==k).items()))
                          for k in sorted({r['area'] for r in rows})})
    (OUT / 'summary.json').write_text(json.dumps(summary, indent=2)+'\n', encoding='utf-8')
    print(json.dumps({k:v for k,v in summary.items() if k != 'areas'}, indent=2))


if __name__ == '__main__':
    main()
