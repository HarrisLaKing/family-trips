import test from 'node:test'; import assert from 'node:assert/strict'; import * as C from '../core.js'; import * as F from '../finder.js';
const route = [[40, -100, 0], [40, -99, 53], [40, -98, 106]];
const stop = (id, mile, x = {}) => ({ id, kind: 'stop', name: id + ' 12 Elm St', town: 'Town ' + id, lat: 40.12345, lon: -99.12345, mile, ...x });
test('breaks every 4 hours, none in the last hour', () => { assert.deepEqual(C.breaks(1000, 10, 4), [400, 800]); assert.deepEqual(C.breaks(300, 4.9, 4), []); assert.deepEqual(C.breaks(100, 2, 4), []); });
test('distance off the route and mile along it', () => { const a = C.along(route, 40.1, -99); assert.ok(Math.abs(a.off - 6.9) < .1); assert.ok(Math.abs(a.mile - 53) < .5); });
test('plan counts one hour a stop, ten overnight', () => { const s = [stop('s', 0, { start: true }), stop('a', 60), stop('b', 120, { night: true }), stop('e', 180, { end: true })], p = C.plan(s, '2030-01-01T00:00:00Z', 60); assert.deepEqual([p.s, p.a, p.b, p.e].map(x => x.slice(8, 16)), ['01T00:00', '01T01:00', '01T03:00', '01T14:00']); });
test('a stop can set its own hours, and 0 means driving through', () => { const s = [stop('s', 0, { start: true }), stop('a', 60, { hours: 0 }), stop('b', 120, { night: true, nightHours: 14 }), stop('e', 180, { end: true })], p = C.plan(s, '2030-01-01T00:00:00Z', 60); assert.deepEqual([p.b, p.e].map(x => x.slice(8, 16)), ['01T02:00', '01T17:00']); });
test('likely times start from the last real stop and leave out skipped ones', () => { const s = [stop('s', 0, { start: true, arrived: '2030-01-01T02:00:00Z' }), stop('a', 60, { skipped: true }), stop('e', 120, { end: true })], p = C.likely(s, 60); assert.deepEqual(Object.keys(p), ['e']); assert.equal(p.e, '2030-01-01T04:00:00.000Z'); });
test('album links: https only', () => { assert.equal(C.albumLink(''), ''); assert.ok(C.albumLink('https://photos.app.goo.gl/abc')); for (const x of ['http://a.com', 'javascript:alert(1)', 'data:text/html,x', 'https://me:pw@a.com', 'nonsense', 'https://localhost']) assert.equal(C.albumLink(x), null, x); });
test('view-only sees a whitelist and nothing else', () => {
  const items = Object.fromEntries([stop('s', 0, { start: true, planned: 'PLAN', arrived: '2030-01-01T00:00:00Z' }), stop('a', 10, { planned: 'PLAN', night: true }), stop('sk', 20, { skipped: true, planned: 'PLAN' }), stop('rm', 25, { removed: true }), stop('own', 30, { added: true }), stop('here', 40, { added: true, arrived: '2030-01-01T05:00:00Z' }), stop('e', 99, { end: true }),
    { id: 'n1', kind: 'note', stop: 'own', text: 'secret motel', at: 'x' }, { id: 'n2', kind: 'note', text: 'hello', at: 'x' }, { id: 'p1', kind: 'photo', stop: 'here', at: 'x' }, { id: 'settings', kind: 'settings', title: 'T', album: 'https://a.b/c' }].map(i => [i.id, i]));
  const rec = { trip: { title: 'T', depart: 'DEPART', route, routePublic: [[40, -100]], mph: 60 }, items }, v = C.forView(rec), s = JSON.stringify(v);
  assert.deepEqual(Object.keys(v.items).sort(), ['a', 'e', 'n2', 's']); assert.doesNotMatch(s, /PLAN|DEPART|night|Elm|12345|secret|a\.b|added|mile|mph/);
  items.e.arrived = '2030-01-02T00:00:00Z'; assert.ok(C.forView(rec).items.here); assert.ok(C.forView(rec).items.p1); assert.ok(!C.forView(rec).items.own);
  items.settings.albumShared = true; assert.equal(C.forView(rec).trip.album, 'https://a.b/c');
});
test('restrooms count only when the map says so', () => { assert.ok(F.restrooms('Restrooms')); assert.ok(F.restrooms('Restrooms. Open 24 hours')); for (const x of ['Restrooms not confirmed', 'No restrooms', '']) assert.ok(!F.restrooms(x), x); });
test('finder: which side, how far, and which squares', () => {
  assert.equal(F.side(route, 50, 90), 1); assert.equal(F.side(route, 50, 270), -1); assert.equal(F.side(route, 50, 0), 0); assert.equal(F.side(route, 50, -1), 0);
  const rows = [['r', 'Ours', 40.002, -99.3, 'Restrooms', 90], ['r', 'Too far for a rest stop', 40.05, -99.3, '', 90], ['g', 'Gas', 40.1, -99.3, ''], ['g', 'Too far', 40.2, -99.3, '']], m = F.match(route, '80_-199', rows);
  assert.deepEqual(m.map(p => p.name), ['Ours', 'Gas']); assert.equal(m[0].side, 1); assert.ok(Math.abs(m[0].mile - 37) < .5); assert.ok(Math.abs(m[1].off - 6.9) < .1);
  const s = F.squares(route).map(x => x.key); for (const k of ['79_-200', '80_-200', '79_-199', '80_-196']) assert.ok(s.includes(k), k); assert.ok(!s.includes('81_-199'));
});
