import {execFileSync} from 'node:child_process';
execFileSync(process.execPath,['tests/database/customer-security.mjs'],{stdio:'inherit'});
