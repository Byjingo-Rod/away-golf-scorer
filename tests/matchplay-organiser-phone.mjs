import assert from 'node:assert/strict';
import {formatOrganiserPhone} from '../matchplay/championship-setup.mjs';

assert.equal(formatOrganiserPhone('0412345678'),'0412 345 678');
assert.equal(formatOrganiserPhone('0412 345 678'),'0412 345 678');
assert.equal(formatOrganiserPhone('(02) 5550-0123'),'02 5550 0123');
assert.equal(formatOrganiserPhone('+61412345678'),'+61 412 345 678');
assert.equal(formatOrganiserPhone('+61255500123'),'+61 2 5550 0123');
assert.equal(formatOrganiserPhone('1300123456'),'1300 123 456');
assert.equal(formatOrganiserPhone('+64 9 555 0123'),'+64 9 555 0123');
assert.equal(formatOrganiserPhone('04123'),'04123');
console.log('Organiser phone entry formats Australian numbers and preserves other formats.');
