import {execFileSync} from 'node:child_process';
execFileSync(process.execPath,['tests/database/score-acceptance.mjs'],{stdio:'inherit'});
