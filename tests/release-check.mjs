import fs from 'node:fs';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const version=html.match(/Version ([0-9.]+)/)?.[1];assert(version,'version banner');
export function assertCurrentRelease(kind,source){
 if(kind==='html')assert(source.includes('Version '+version));
 else if(kind==='worker')assert(source.includes('away-golf-v'+version.replaceAll('.','-')));
 else if(kind==='backup')assert(source.includes('appVersion: document.querySelector(\'meta[name="app-version"]\')?.content'));
 else throw Error('Unknown release check');
}
