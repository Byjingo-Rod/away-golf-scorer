import ast, importlib.util, json, pathlib, re, tempfile
root=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('products_build',root/'tools/build-products.py');mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
for text,expected in [('absent',1),('target target',1)]:
 try:mod.checked_replace(text,'target','replacement',expected=expected)
 except ValueError:pass
 else:raise AssertionError('missing/duplicate transformation must fail')
assert mod.checked_replace('target','target','replacement',expected=1)=='replacement'
try:mod.checked_sub('absent','new','source')
except ValueError:pass
else:raise AssertionError('missing regex transformation must fail')
# Exercise the complete builder with a renamed critical shared function.
original=mod.checked_replace
with tempfile.TemporaryDirectory() as tmp:
 mod.DIST=pathlib.Path(tmp)
 def renamed(source,old,new,*args,**kwargs):
  if old=='  function renderCoursesAdmin() {':source=source.replace(old,'  function renamedCoursesAdmin() {')
  return original(source,old,new,*args,**kwargs)
 mod.checked_replace=renamed
 try:mod.build()
 except ValueError as error:assert 'found 0' in str(error)
 else:raise AssertionError('full build silently missed critical adapter')
info=json.loads((root/'build/build-info.json').read_text())
assert info['sharedSourceVersion'] in (root/'index.html').read_text()
assert info['productVersion']==json.loads((root/'products/golf-event-scorer.json').read_text())['version']
assert info['importedBase']==json.loads((root/'products/shared-source.json').read_text())
overrides=json.loads((root/'products/shared-overrides.json').read_text())['files'] if (root/'products/shared-overrides.json').exists() else {}
for name,digest in info['importedBase']['sourceHashes'].items():
 if name in overrides:
  assert overrides[name]['baseHash']==digest
  digest=overrides[name]['sha256']
 import hashlib
 assert hashlib.sha256((root/name).read_bytes()).hexdigest()==digest, name+' differs from pinned shared import'
script_sources = re.compile(r'<script\b[^>]*?\bsrc="((?:\./)?[\w./-]+\.(?:js|mjs)(?:\?v=[\w.-]+)?)"')
for page in (root/'build').rglob('*.html'):
 for src in script_sources.findall(page.read_text()):
  assert src.endswith('?v='+info['productVersion']), f'{page.name}: {src} is not tagged with the Scorer release'
assert len(info['sourceTreeHash'])==64
assert 'safe-cloud.js' in info['inputHashes'] and 'products/golf-event-scorer-assets/live-cloud.js' in info['inputHashes']
print('Build checks passed: missing/duplicate replacements fail, complete build fails on renamed adapter and release provenance tracks current inputs')
