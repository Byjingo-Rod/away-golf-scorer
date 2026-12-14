"""Render the reviewed application schema snapshot; never contacts a database.

This is a current-state baseline, not fabricated historical migrations. Managed
Supabase Auth, extensions, secrets, job commands and customer data are excluded.
"""
import json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'database/baseline/2026-11-02'
data = json.loads((BASE / 'catalog.json').read_text())
q = lambda value: '"' + value.replace('"', '""') + '"'
table = lambda row: q(row['schema']) + '.' + q(row.get('table', row.get('name')))
header = '-- Generated from catalog.json by tools/render-database-baseline.py.\n'

def write(name, lines):
    (BASE / name).write_text(header + '\n'.join(lines) + '\n')

lines = ['CREATE SCHEMA IF NOT EXISTS ' + q(s['name']) + ';' for s in data['schemas']]
for row in data['tables']:
    fields = []
    for c in row['columns']:
        if c['generated']:
            raise RuntimeError('Handle identity/generated columns explicitly before exporting')
        fields.append(q(c['name']) + ' ' + c['type'] +
                      (' GENERATED ' + ('ALWAYS' if c['identity'] == 'a' else 'BY DEFAULT') + ' AS IDENTITY' if c['identity'] else '') +
                      (' DEFAULT ' + c['default'] if c['default'] else '') +
                      (' NOT NULL' if c['not_null'] else ''))
    lines.append('CREATE TABLE ' + table(row) + ' (\n  ' + ',\n  '.join(fields) + '\n);')
write('tables.sql', lines)
functions = {(f['schema'], f['name']): f for f in data['functions']}
ordered = [f for f in data['functions'] if 'LANGUAGE sql' not in f['definition']]
pending = [f for f in data['functions'] if 'LANGUAGE sql' in f['definition']]
while pending:
    ready = {(f['schema'], f['name']) for f in ordered}
    batch = [f for f in pending if all((a,b) not in functions or (a,b) in ready or (a,b)==(f['schema'],f['name']) for a,b in re.findall(r'([a-z_]+)\.([a-z_]+)\s*\(', f['definition'].split('AS ',1)[-1]))]
    if not batch:
        raise RuntimeError('Unresolved SQL function dependency cycle')
    ordered.extend(batch)
    pending = [f for f in pending if f not in batch]
write('functions.sql', [f['definition'] + ';' for f in ordered])
lines = []
# Referenced keys must exist before foreign keys; function-backed CHECKs follow functions.
for kind in ['p', 'u', 'c', 'f', 'x']:
    for c in data['constraints']:
        if c['type'] == kind:
            lines.append('ALTER TABLE ' + table(c) + ' ADD CONSTRAINT ' + q(c['name']) + ' ' + c['definition'] + ';')
for row in data['indexes']:
    lines.append(row['definition'] + ';')
for row in data['triggers']:
    lines.append(row['definition'] + ';')
    if row['enabled'] != 'O':
        raise RuntimeError('Nonstandard trigger state requires explicit handling')
write('relations.sql', lines)

def acl_entries(raw):
    if raw is None:
        return [('PUBLIC', 'X')]
    answer = []
    for item in raw.strip('{}').split(','):
        if not item:
            continue
        grantee, permissions = item.split('=', 1)
        answer.append((grantee or 'PUBLIC', permissions.split('/')[0]))
    return answer

audiences = {'PUBLIC', 'anon', 'authenticated', 'service_role'}
role = lambda name: 'PUBLIC' if name == 'PUBLIC' else q(name)
lines = []
for s in data['schemas']:
    lines.append('REVOKE ALL ON SCHEMA ' + q(s['name']) + ' FROM PUBLIC, anon, authenticated, service_role;')
    for name, flags in acl_entries(s['acl']):
        if name in audiences:
            privileges = [p for flag, p in [('U', 'USAGE'), ('C', 'CREATE')] if flag in flags]
            if privileges:
                lines.append('GRANT ' + ', '.join(privileges) + ' ON SCHEMA ' + q(s['name']) + ' TO ' + role(name) + ';')
for f in data['functions']:
    identity = q(f['schema']) + '.' + q(f['name']) + '(' + f['identity'] + ')'
    lines.append('REVOKE ALL ON FUNCTION ' + identity + ' FROM PUBLIC, anon, authenticated, service_role;')
    for name, flags in acl_entries(f['acl']):
        if name in audiences and 'X' in flags:
            lines.append('GRANT EXECUTE ON FUNCTION ' + identity + ' TO ' + role(name) + ';')
for row in data['tables']:
    lines.append('REVOKE ALL ON TABLE ' + table(row) + ' FROM PUBLIC, anon, authenticated, service_role;')
    if row['rls']:
        lines.append('ALTER TABLE ' + table(row) + ' ENABLE ROW LEVEL SECURITY;')
    if row['force_rls']:
        lines.append('ALTER TABLE ' + table(row) + ' FORCE ROW LEVEL SECURITY;')
for grant in data['table_grants']:
    lines.append('GRANT ' + grant['privilege_type'] + ' ON TABLE ' + q(grant['table_schema']) + '.' + q(grant['table_name']) + ' TO ' + role(grant['grantee']) + (' WITH GRANT OPTION' if grant['is_grantable'] == 'YES' else '') + ';')
for p in data['policies']:
    lines.append('CREATE POLICY ' + q(p['policyname']) + ' ON ' + q(p['schemaname']) + '.' + q(p['tablename']) +
                 ' AS ' + p['permissive'] + ' FOR ' + p['cmd'] + ' TO ' + ', '.join(role(r) for r in p['roles']) +
                 (' USING (' + p['qual'] + ')' if p['qual'] else '') +
                 (' WITH CHECK (' + p['with_check'] + ')' if p['with_check'] else '') + ';')
write('access.sql', lines)
print('Rendered application baseline:', len(data['tables']), 'tables,', len(data['functions']), 'functions')
