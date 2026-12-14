import {spawnSync} from 'node:child_process';
const result=spawnSync(process.execPath,['--input-type=module','-e',"import('./tests/database/annual-season.mjs').catch(e=>{console.error(e.message,e.where||'');process.exitCode=1})"],{encoding:'utf8'});
process.stdout.write(result.stdout);process.stderr.write(result.stderr);if(result.status!==0)process.exit(result.status||1);
