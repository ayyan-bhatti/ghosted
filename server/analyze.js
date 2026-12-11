import { SIGNALS } from './signals.js';

const CURRENCY = '(?:[$£€₹]|(?:USD|GBP|EUR|PKR|Rs\\.?|AED|MYR|RM)\\s?)';
const RANGE = new RegExp(`${CURRENCY}\\s?(\\d[\\d,]*(?:\\.\\d+)?)\\s?(k)?\\s?(?:-|–|—|to)\\s?${CURRENCY}?\\s?(\\d[\\d,]*(?:\\.\\d+)?)\\s?(k)?`, 'i');
const amount = (n, k) => Number(n.replace(/,/g, '')) * (k ? 1000 : 1);

/** Checks that need more than one phrase to spot. */
function compound(text) {
  const out = [];
  const entry = /\b(?:entry[- ]level|junior|graduate|intern(?:ship)?)\b/i.exec(text);
  const years = /\b([3-9]|1\d)\+?\s*(?:-\s*\d+\s*)?(?:years?|yrs?)\b[^.\n]{0,30}\bexperience\b/i.exec(text);
  if (entry && years) out.push({ id: 'junior-senior', kind: 'ghost', weight: .45, title: 'Junior job, senior demands', why: `It says "${entry[0].toLowerCase()}" but wants ${years[1]}+ years. No one fits, so no one gets hired.`, spans: [span(entry), span(years)] });
  const pay = RANGE.exec(text);
  if (pay) {
    const lo = amount(pay[1], pay[2] || (pay[4] && Number(pay[1]) < 1000)), hi = amount(pay[3], pay[4]);
    if (lo > 0 && hi / lo >= 2) out.push({ id: 'wide-pay', kind: 'vague', weight: .4, title: 'Pay range is enormous', why: `The top is ${(hi / lo).toFixed(1)} times the bottom. Expect the bottom.`, spans: [span(pay)] });
  }
  const bullets = text.match(/^[ \t]*(?:[-*•·▪◦–]|\d+[.)])\s+\S/gm)?.length || 0;
  if (bullets >= 22) out.push({ id: 'laundry', kind: 'vague', weight: .35, title: `${bullets} bullet points`, why: 'A list this long usually means they have not decided what the job is.', spans: [] });
  return out;
}
const span = (m) => ({ start: m.index, end: m.index + m[0].length });

/** Things a real advert would usually tell you. Their absence is weak evidence, and drives the questions we write for you. */
const MISSING = [
  { id: 'pay', has: ['pay-named'], question: "What's the salary range for this role?" },
  { id: 'why', has: ['reason'], question: 'Is this a new role, or are you replacing someone?' },
  { id: 'manager', has: ['manager'], question: 'Who would I report to, and how big is the team?' },
  { id: 'process', has: ['process'], question: 'What are the interview steps, and when do you hope to decide?' },
  { id: 'date', has: ['deadline'], question: 'When do you want someone to start?' },
];

const pile = (list) => 1 - list.reduce((p, f) => p * (1 - f.weight), 1);

export function analyze(text, history = null) {
  const findings = [];
  for (const s of SIGNALS) {
    s.re.lastIndex = 0;
    const spans = [...text.matchAll(s.re)].slice(0, 6).map(span).filter((x) => x.end > x.start);
    if (spans.length) findings.push({ id: s.id, kind: s.kind, weight: s.weight, title: s.title, why: s.why, spans });
  }
  findings.push(...compound(text));
  if (history && history.days >= 21) findings.push({ id: 'seen-before', kind: 'ghost', weight: Math.min(.7, .35 + history.days / 300), title: `We first saw this ${history.days} days ago`, why: 'Someone pasted nearly the same advert here back then, and it is still up.', spans: [] });

  const of = (k) => findings.filter((f) => f.kind === k);
  const have = new Set(findings.map((f) => f.id));
  const missing = MISSING.filter((m) => !m.has.some((id) => have.has(id)));
  const life = pile(of('alive'));
  const raw = {
    scam: pile(of('scam')),
    // Silence counts a little; proof of life pulls it back down.
    ghost: 1 - (1 - pile(of('ghost'))) * (1 - .05 * missing.length),
    vague: 1 - (1 - pile(of('vague'))) * (1 - .06 * missing.length),
  };
  const scores = {
    scam: Math.round(raw.scam * 100), // a scam can copy a real advert, so good signs never excuse it
    ghost: Math.round(raw.ghost * (1 - .6 * life) * 100),
    vague: Math.round(raw.vague * (1 - .5 * life) * 100),
    alive: Math.round(life * 100),
  };
  const worst = Math.max(scores.ghost, scores.vague * .7);
  const verdict = scores.scam >= 65 ? 'scam' : scores.scam >= 40 ? 'careful' : worst >= 60 ? 'dead' : worst >= 34 ? 'faint' : 'alive';
  const order = { scam: 0, ghost: 1, vague: 2, alive: 3 };
  findings.sort((a, b) => order[a.kind] - order[b.kind] || b.weight - a.weight);
  return { verdict, scores, decay: Math.max(scores.scam, worst) / 100, findings, message: verdict === 'scam' ? null : writeMessage(missing, findings) };
}

function writeMessage(missing, findings) {
  const asks = missing.map((m) => m.question);
  if (findings.some((f) => ['talent-pool', 'evergreen', 'old-post', 'repost', 'seen-before'].includes(f.id))) asks.unshift('Is this role still open, and is the budget approved?');
  if (findings.some((f) => f.id === 'free-work')) asks.push('Is the trial work paid?');
  if (findings.some((f) => f.id === 'junior-senior')) asks.push('Would you consider someone at entry level, or is the experience essential?');
  const top = asks.slice(0, 3);
  if (!top.length) return "Hi,\n\nI'd like to apply for this role. You've covered everything I'd normally ask, which I appreciate.\n\nCould you tell me when you expect to review applications?\n\nThank you";
  return `Hi,\n\nI'm interested in this role, and I'd like to send you a good application. Before I do, could you tell me:\n\n${top.map((q) => `- ${q}`).join('\n')}\n\nThank you`;
}
