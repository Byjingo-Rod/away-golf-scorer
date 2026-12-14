import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const origin = 'https://app.golfeventscorer.com';
const worker = fs.readFileSync(process.argv[2] || 'dist/golf-event-scorer/sw.js', 'utf8');
const handlers = {};
const entries = new Map();
const key = request => new URL(request.url || request, origin).href;
let offline = false;
const cache = {
  async put(request, response) { entries.set(key(request), response); },
  async match(request) { return entries.get(key(request))?.clone(); },
  async addAll(files) {
    for (const file of files) await this.put(file, await download(file));
  },
};
async function download(request) {
  assert(!offline, 'Installed launch must work from the release cache');
  const response = new Response(key(request));
  if (key(request).endsWith('/groups.html')) {
    Object.defineProperty(response, 'redirected', {value: true});
    Object.defineProperty(response, 'clone', {value: () => response});
  }
  return response;
}
vm.runInNewContext(worker, {
  URL, Response, fetch: download, importScripts() {},
  caches: {open: async () => cache},
  self: {location: {origin}, addEventListener: (name, handler) => handlers[name] = handler},
});
let installation;
handlers.install({waitUntil: promise => installation = promise});
await installation;
offline = true;
for (const route of ['/groups.html', '/groups']) {
  let navigation;
  handlers.fetch({
    request: {url: origin + route, method: 'GET', mode: 'navigate', redirect: 'manual'},
    respondWith: promise => navigation = promise,
  });
  const response = await navigation;
  assert.equal(response.status, 200, route);
  assert.equal(response.redirected, false, 'Chrome manual navigation requires a non-redirected cached response');
  assert.equal(await response.text(), origin + '/groups.html');
}
console.log('Installed Scorer opens both launch addresses offline after a hosting redirect.');
