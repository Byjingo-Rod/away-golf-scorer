"""Build both apps and run the maintained release checks. Fails on any current failure."""
import argparse, json, pathlib, subprocess, sys, time
root=pathlib.Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--report',type=pathlib.Path);args=parser.parse_args()
subprocess.run(['python3','tools/build-site.py'],cwd=root,check=True)
history=json.loads((root/'tests/historical-checks.json').read_text())
for name,item in history.items():
 if not (root/'tests'/name).is_file() or not (root/'tests'/item['replacement']).is_file():raise RuntimeError('Historical check classification is incomplete: '+name)
checks=[['python3','tests/build-protection.py']]
checks += [['node',str(p.relative_to(root))] for p in sorted((root/'tests').iterdir()) if p.suffix in ('.mjs','.cjs') and not p.name.startswith('.') and p.name not in history and p.name!='release-check.mjs']
generated=['archive-retirement-behaviour.mjs','signoff-behaviour.mjs','score-acceptance-behaviour.mjs','ambrose-acceptance-behaviour.mjs','code-audit-regression.mjs','nonblocking-next-hole.mjs','scratch-best-rounds.mjs','handicap-scratch-rules.cjs','trip-competition-formats.cjs','phone-failure-recovery.mjs','recovered-phone-transition.mjs','seven-day-model.cjs','finished-view-retention.mjs','retained-results-view.mjs','past-event-source-isolation.mjs']
checks += [['node','tests/'+name,'dist/golf-event-scorer/app.js'] for name in generated]
checks += [['node','tests/golf-event-course-layout.cjs','dist/golf-event-scorer/courses.mjs']]
# Syntax checks do not execute application code or contact the databases.
syntax=sorted(set((root/'products').rglob('*.js'))|set((root/'products').rglob('*.mjs'))|set(root.glob('*.js'))|set((root/'dist/golf-event-scorer').glob('*.js'))|set((root/'dist/golf-event-scorer').glob('*.mjs')))
checks += [['node','--check',str(p.relative_to(root))] for p in syntax]
failures=[];results=[]
for command in checks:
 started=time.monotonic()
 try:
  result=subprocess.run(command,cwd=root,capture_output=True,text=True,timeout=45)
  record={'command':command,'returncode':result.returncode,'seconds':round(time.monotonic()-started,3),'output':(result.stdout+result.stderr)[-2500:]}
 except subprocess.TimeoutExpired:
  record={'command':command,'returncode':124,'seconds':45,'output':'Check timed out after 45 seconds'}
 results.append(record)
 if record['returncode']:failures.append(record)
if args.report:
 args.report.parent.mkdir(parents=True,exist_ok=True)
 args.report.write_text(json.dumps({'checks':results,'historical':history,'passed':len(checks)-len(failures),'total':len(checks),'failures':len(failures)},indent=2)+'\n')
print(f'{len(checks)-len(failures)}/{len(checks)} current checks passed; {len(history)} explicitly historical checks retained.')
if failures:
 print(json.dumps(failures,indent=2));sys.exit(1)
