import path from 'node:path';
import { createServer, listen, HttpError } from './http.js';
import { analyze } from './analyze.js';
import { openStore } from './store.js';
import { fetchPost } from './fetch-post.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const store = openStore(process.env.DB || path.join(ROOT, 'data/ghosted.db'));

const routes = {
  'GET /api/tally': () => store.tally(),
  'POST /api/check': async ({ body }) => {
    let text = typeof body.text === 'string' ? body.text.trim() : '';
    const sample = body.sample === true; // our own examples shouldn't count
    if (/^https?:\/\/\S+$/.test(text)) text = await fetchPost(text);
    text = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
    if (text.length < 80) throw new HttpError(400, "That's too short to read. Paste the whole advert, or a link to it.");
    if (text.length > 20000) throw new HttpError(413, "That's longer than any job advert should be. Paste just the advert.");
    const result = analyze(text, sample ? null : store.see(text));
    if (!sample) store.record(result.verdict);
    return { text, ...result };
  },
};

listen(createServer({ routes, mounts: { '/': path.join(ROOT, 'public') }, perMinute: 90 }), 'Ghosted', 4102);
