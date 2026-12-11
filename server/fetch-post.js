// Reads a job advert from a link. Fetching URLs that strangers type is risky, so this only ever talks to public addresses.
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { HttpError } from './http.js';

const MAX = 2 * 1024 * 1024;
const blocked = new net.BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(ip, bits, 'ipv4');

export function isPublic(ip) {
  if (net.isIPv4(ip)) return !blocked.check(ip, 'ipv4');
  // IPv6: only ordinary global addresses (2000::/3), minus 6to4, Teredo and documentation ranges that can wrap private ones.
  if (!net.isIPv6(ip)) return false;
  const x = ip.toLowerCase();
  return /^[23]/.test(x) && x.split(':')[0].length === 4 && !/^(2002:|2001:0*:|2001:db8:)/.test(x);
}

// The check runs inside the socket's own DNS lookup, so a name can't pass inspection and then change its answer.
function safeLookup(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    const ok = list.filter((a) => isPublic(a.address));
    if (!ok.length) return cb(Object.assign(new Error('private address'), { code: 'EPRIVATE' }));
    return opts.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
  });
}

function get(url, hops = 0) {
  if (hops > 4) throw new HttpError(422, 'That link redirects too many times. Paste the text instead.');
  let u;
  try { u = new URL(url); } catch { throw new HttpError(400, "That doesn't look like a link."); }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (u.protocol !== 'https:' || u.port || u.username || u.password) throw new HttpError(400, 'Use a normal https:// link.');
  if (net.isIP(host) && !isPublic(host)) throw new HttpError(400, "That address isn't on the public internet.");
  return new Promise((resolve, reject) => {
    const cannot = () => reject(new HttpError(422, "We couldn't open that page. Copy the advert's text and paste it here instead."));
    const req = https.get(u, { lookup: safeLookup, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Ghosted job checker)', Accept: 'text/html', 'Accept-Encoding': 'identity' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, u).href; } catch { return cannot(); }
        return Promise.resolve().then(() => get(next, hops + 1)).then(resolve, reject);
      }
      if (res.statusCode !== 200 || !/html/.test(res.headers['content-type'] || '')) { res.resume(); return cannot(); }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => { size += c.length; if (size > MAX) { req.destroy(); cannot(); } else chunks.push(c); });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', cannot);
    });
    const timer = setTimeout(() => { req.destroy(); cannot(); }, 10000);
    req.on('close', () => clearTimeout(timer));
    req.on('error', cannot);
  });
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', pound: '£', euro: '€', hellip: '…' };
const decode = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (m, h, d, n) => {
  if (n) return ENT[n.toLowerCase()] ?? m;
  const c = h ? parseInt(h, 16) : Number(d);
  return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : '';
});
export function toText(html) {
  return decode(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|nav|header|footer|form)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<li\b[^>]*>/gi, '\n• ').replace(/<(?:br|\/?p|\/?div|\/?h[1-6]|\/?ul|\/?ol|\/?section|\/tr)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Prefer the structured JobPosting data most job sites embed; otherwise read the page. */
export function extract(html) {
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1]); } catch { continue; }
    const job = [data, data?.['@graph']].flat(3).find((x) => [x?.['@type']].flat().includes('JobPosting'));
    if (!job?.description) continue;
    const head = [job.title, job.hiringOrganization?.name].filter((x) => typeof x === 'string').join(' at ');
    const days = job.datePosted ? Math.floor((Date.now() - Date.parse(job.datePosted)) / 86400000) : NaN;
    const pay = job.baseSalary?.value;
    const salary = pay?.minValue && pay?.maxValue ? `Pay: ${job.baseSalary.currency || 'USD'} ${pay.minValue} - ${pay.maxValue}` : '';
    const close = /^\d{4}-\d{2}-\d{2}/.exec(job.validThrough || '');
    return [decode(head), days >= 0 ? `Posted ${days} days ago` : '', salary, close ? `Applications close ${close[0]}` : '', toText(decode(String(job.description)))].filter(Boolean).join('\n');
  }
  const main = /<(main|article)\b[\s\S]*?<\/\1>/i.exec(html);
  return toText(main && main[0].length > 1500 ? main[0] : html);
}

export async function fetchPost(url) {
  const text = extract(await get(url)).slice(0, 20000);
  if (text.length < 200) throw new HttpError(422, "That page didn't show us an advert. Copy the text and paste it here instead.");
  return text;
}
