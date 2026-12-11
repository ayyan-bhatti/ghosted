import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../server/analyze.js';
import { SIGNALS } from '../server/signals.js';
import { openStore, fingerprint, similarity } from '../server/store.js';
import { isPublic, extract, fetchPost } from '../server/fetch-post.js';
import { SAMPLES } from '../public/js/samples.js';

test('the three samples get the verdicts they deserve', () => {
  assert.equal(analyze(SAMPLES.scam).verdict, 'scam');
  assert.equal(analyze(SAMPLES.ghost).verdict, 'dead');
  assert.equal(analyze(SAMPLES.alive).verdict, 'alive');
});
test('a healthy advert triggers no scam findings', () => {
  assert.deepEqual(analyze(SAMPLES.alive).findings.filter((f) => f.kind === 'scam').map((f) => f.id), []);
});
test('every span quotes real text', () => {
  for (const s of Object.values(SAMPLES)) for (const f of analyze(s).findings) for (const x of f.spans) {
    assert.ok(x.start >= 0 && x.end <= s.length && x.end > x.start, f.id);
  }
});
test('good signs never excuse a scam', () => {
  assert.equal(analyze(`${SAMPLES.alive}\n${SAMPLES.scam}`).verdict, 'scam');
});
test('ordinary phrases are not accused', () => {
  const ids = (t) => analyze(t).findings.map((f) => f.id);
  assert.ok(!ids('You will write signal processing code and check your work.').includes('chat-app'));
  assert.ok(!ids('We check references and provide equipment.').includes('check-scam'));
  assert.ok(!ids('Join the WhatsApp team as an engineer.').includes('chat-app'));
  assert.ok(!ids('You will get exposure to senior leaders.').includes('free-work'));
  assert.ok(!ids('Earn $450 - $900 per day').includes('pay-named'));
  assert.ok(!ids('Email jobs@acme.com to apply.').includes('free-mail'));
  assert.ok(!ids('We run a background check after the offer.').includes('pay-to-work'));
});
test('pay ranges: wide ones are flagged, tight ones are not', () => {
  assert.ok(analyze('Pay: $60k - $180k a year').findings.some((f) => f.id === 'wide-pay'));
  assert.ok(!analyze('Pay: £58,000 - £68,000').findings.some((f) => f.id === 'wide-pay'));
  assert.ok(!analyze('Pay: $60-80k').findings.some((f) => f.id === 'wide-pay'));
});
test('junior title with senior demands', () => assert.ok(analyze('Entry-level analyst. 5+ years of experience required.').findings.some((f) => f.id === 'junior-senior')));
test('no rule hangs on hostile input', () => {
  const nasty = ['a'.repeat(20000), '$1'.repeat(8000), 'send '.repeat(4000), '! '.repeat(9000), '1,'.repeat(9000), 'apply '.repeat(3300)];
  for (const s of SIGNALS) for (const t of nasty) {
    const t0 = performance.now();
    [...t.matchAll(s.re)];
    assert.ok(performance.now() - t0 < 400, `${s.id} is slow`);
  }
});

test('reposts are recognised, strangers are not', () => {
  const db = openStore(':memory:'), t0 = Date.UTC(2026, 0, 1), day = 86400000;
  assert.equal(db.see(SAMPLES.ghost, t0), null);
  const again = db.see(SAMPLES.ghost.replace('Reposted 2 months ago', 'Posted 1 day ago'), t0 + 45 * day);
  assert.equal(again.days, 45);
  assert.equal(db.see(SAMPLES.alive, t0), null);
  assert.ok(analyze(SAMPLES.ghost, again).findings.some((f) => f.id === 'seen-before'));
  db.close();
});
test('fingerprints survive small edits', () => {
  assert.ok(similarity(fingerprint(SAMPLES.alive), fingerprint(SAMPLES.alive.replace('28 days off', '30 days off'))) > .7);
  assert.ok(similarity(fingerprint(SAMPLES.alive), fingerprint(SAMPLES.scam)) < .2);
});

test('private addresses are refused', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '172.20.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '2002:7f00:1::', '0.0.0.0']) assert.equal(isPublic(ip), false, ip);
  for (const ip of ['1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPublic(ip), true, ip);
});
test('unsafe links are refused before any connection', async () => {
  for (const u of ['http://example.com', 'https://127.0.0.1/', 'https://[::1]/', 'https://user:pw@example.com', 'https://example.com:8443/', 'file:///etc/passwd', 'https://2130706433/']) await assert.rejects(fetchPost(u), (e) => e.status === 400, u);
});
test('hostnames that resolve to this machine are refused', async () => { await assert.rejects(fetchPost('https://localhost/'), (e) => e.status === 422); });
test('reads JobPosting data and strips markup', () => {
  const html = '<script type="application/ld+json">{"@type":"JobPosting","title":"Cook","hiringOrganization":{"name":"Cafe"},"description":"<p>Make &amp; serve</p><script>x"}</script>';
  const t = extract(html.replace('<script>x', ''));
  assert.match(t, /Cook at Cafe/);
  assert.match(t, /Make & serve/);
});
