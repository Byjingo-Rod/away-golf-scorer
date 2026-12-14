"""Refresh Golf Event Scorer's core from the canonical Away Golf checkout."""
import argparse,hashlib,json,shutil,subprocess,re
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
FILES=['index.html','app.js','cloud.js','safe-cloud.js','shared-positions.js', 'player-substitution.js', 'organiser-guide.js','organiser-guide.html','supabase.js','data.js','styles.css','sw.js','manifest.webmanifest','course-library.js','course-categories.js','course-locations.js','catalogue-review.js']
p=argparse.ArgumentParser();p.add_argument('--checkout',type=Path,required=True);args=p.parse_args();source=args.checkout.resolve()
if (ROOT/'products/shared-overrides.json').exists():raise SystemExit('Review and reconcile the selected shared overrides before replacing the shared engine; see products/shared-overrides.json.')
if source==ROOT:raise SystemExit('Use the separate canonical Away Golf checkout.')
revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=source,text=True).strip()
if subprocess.check_output(['git','status','--porcelain'],cwd=source,text=True).strip():raise SystemExit('Commit the canonical source before importing it.')
for name in FILES:
 if not (source/name).is_file():raise SystemExit('Missing shared source: '+name)
for name in FILES:shutil.copy2(source/name,ROOT/name)
for directory in ['tests','docs','database']:
 for item in (source/directory).glob('*'):
  if item.is_file():shutil.copy2(item,ROOT/directory/item.name)
metadata={'sourceVersion':re.search(r'Version ([0-9.]+)',(source/'index.html').read_text()).group(1),'sourceRepository':'Byjingo-Rod/away-golf-scorer','sourceCommit':revision,'sourceHashes':{n:hashlib.sha256((source/n).read_bytes()).hexdigest() for n in FILES}}
(ROOT/'products/shared-source.json').write_text(json.dumps(metadata,indent=2)+'\n')
print('Imported shared source',revision,'; product-specific accounts and adapters preserved.')
