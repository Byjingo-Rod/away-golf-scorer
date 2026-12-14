import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const base=new URL('../database/baseline/2026-11-02/',import.meta.url);
const manifest=JSON.parse(fs.readFileSync(new URL('manifest.json',base),'utf8'));
for(const [name,digest] of Object.entries(manifest.files))assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(name,base))).digest('hex'),digest,name+' baseline changed');
import {execFileSync} from 'node:child_process';
execFileSync(process.execPath,['tests/database/baseline-replay.mjs'],{stdio:'inherit'});
