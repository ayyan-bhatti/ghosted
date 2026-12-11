# Ghosted

**Is that job post even alive?** Paste an advert and see the signs that it's a scam, a ghost job, or the real thing, with the exact words highlighted.

## Run it

```
npm start        # http://localhost:4102
npm test
```

Needs Node 22.13 or newer. No dependencies, no API keys. On Windows you can double-click `start.bat`.

## How it works

- **Explainable rules, no AI.** `server/signals.js` holds every rule with a weight and a plain reason. `server/analyze.js` combines them so many weak clues add up without passing 100. Proof of a real job (named pay, a deadline, an interview plan) lowers the ghost score but never excuses a scam.
- **Repost detection.** `server/store.js` keeps a MinHash fingerprint of each advert in SQLite, with locality-sensitive bands for fast lookup. It can spot the same advert months later. The text itself is never stored.
- **Safe link reading.** `server/fetch-post.js` blocks private addresses inside the socket's own DNS lookup, so a hostname can't change its answer after being checked (DNS rebinding). Redirects, size and time are capped.

## Limits

The scores count warning signs. They aren't probabilities and can't prove intent. Many job sites block link reading, so pasting the text is more reliable. The rules are written for English.

## Design

60% pine, 30% ectoplasm, 10% coral. The typeface, Redaction, comes in stages of decay. The deader the job, the worse the letters.
