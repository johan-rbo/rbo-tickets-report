// Extracts the person who actually asked for a ticket from its text.
//
// Tickets are often logged by an IT member on someone else's behalf, so the
// ClickUp creator / Email field (the "submitter") is not the real requester.
// The real person usually appears in the text, e.g.:
//   "Requester: Leighton Harris (for Patrick Naeve) Category: ..."
//   "Louise has requested access to ..."
//   "Issue: Louise sent a potential lead to Amy ..."
//   "Marco's requested update to Amy's description ..."

// Capitalized word; allows O'Brien-style names but not possessives ("Marco's").
const NAME = "[A-ZÀ-Ý](?:[\\p{L}-]*['’][A-Z])?[\\p{L}-]+";
// Allows a trailing initial: "Patrick N", "Patrick N."
const FULL_NAME = `${NAME}(?:\\s+${NAME}){0,2}(?:\\s+[A-Z]\\.?(?![\\p{L}]))?`;

// "Requester: <name>" — name stops before "(", "/", ",", "|", "-" separators,
// a newline or the next "Field:" label.
const LABEL_RE = new RegExp(
  `requester\\s*:\\s*(${FULL_NAME}?)(?=\\s*(?:[(/,|\\n]|\\s-\\s|\\s+[A-Z][a-z]+\\s*:|$))`,
  'iu'
);

// "<Name> has requested / requested / was / needed ..." at the start of the text.
const VERBS = [
  'has requested', 'requested', 'requests', 'says', 'said', 'told',
  'mentioned', 'informed', 'flagged', 'raised', 'reached out', 'has asked', 'asked', 'asks',
  'needs', 'needed', 'wants', 'wanted', 'was', 'is', 'has', 'had',
  'sent', 'reported', 'reports', 'noticed', 'cannot', "can't", 'could not',
  "couldn't", 'would like', 'is having', 'was having'
];
const LEAD_RE = new RegExp(
  `^\\s*(?:(?:[Ii]ssue|[Rr]equest|[Pp]roblem)\\s*:\\s*)?(${FULL_NAME}?)(?:['’]s\\b|\\s+(?:${VERBS.join('|')})\\b)`,
  'u'
);

// First words that look like names but aren't.
const NOT_NAMES = new Set([
  'the', 'this', 'that', 'these', 'hi', 'hey', 'hello', 'issue', 'please',
  'we', 'i', 'it', 'need', 'our', 'there', 'team', 'someone', 'user', 'client',
  'request', 'problem', 'everyone', 'nobody', 'added', 'emails', 'email',
  'pcr', 'okta', 'slack', 'gmail', 'outlook', 'calendly', 'linkedin', 'google',
  'vm', 'cant', 'can', 'new', 'all', 'my', 'some', 'when', 'after', 'since'
]);

function cleanName(raw) {
  if (!raw) return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name || NOT_NAMES.has(name.split(' ')[0].toLowerCase())) return null;
  return name;
}

/** Returns the requester name found in the ticket text, or null. */
function extractRequesterName(text) {
  if (!text) return null;
  const label = text.match(LABEL_RE);
  if (label) {
    const n = cleanName(label[1]);
    if (n) return n;
  }
  const lead = text.match(LEAD_RE);
  return lead ? cleanName(lead[1]) : null;
}

/** "jose.garcia@rbo.team" → "Jose Garcia"; non-emails returned as-is. */
function nameFromEmail(email) {
  if (!email || !email.includes('@')) return email || null;
  return email.split('@')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
}

/** Lowercase, no accents, single spaces: "Mélani  Mandrile" → "melani mandrile". */
function norm(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[.]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Builds a resolver that maps any name variant to a full name.
 * `people` is [{ name, aliases? }]; `extraFullNames` are more known full names.
 */
function buildDirectory(people, extraFullNames = []) {
  const byKey = new Map();       // normalized full name / alias → full name
  const byFirst = new Map();     // normalized first name → Set of full names
  const add = (full, aliases = []) => {
    if (!full || !full.trim().includes(' ')) return;
    const k = norm(full);
    if (!byKey.has(k)) byKey.set(k, full);
    const canonical = byKey.get(k);
    aliases.forEach(a => byKey.set(norm(a), canonical));
    const first = k.split(' ')[0];
    if (!byFirst.has(first)) byFirst.set(first, new Set());
    byFirst.get(first).add(canonical);
  };
  people.forEach(p => add(p.name, p.aliases));
  extraFullNames.forEach(n => add(n));

  const unique = set => (set && set.size === 1 ? [...set][0] : null);

  return function resolve(raw) {
    if (!raw) return null;
    const k = norm(raw);
    if (byKey.has(k)) return byKey.get(k);

    const parts = k.split(' ');
    const first = parts[0];

    // "Patrick N" → the Patrick whose last name starts with N
    if (parts.length === 2 && parts[1].length === 1) {
      const opts = [...(byFirst.get(first) || [])]
        .filter(f => norm(f).split(' ').slice(-1)[0].startsWith(parts[1]));
      if (opts.length === 1) return opts[0];
    }

    if (parts.length === 1) {
      // Exact first name ("Louise"), then a unique prefix ("Mel" → "Mélani")
      const exact = unique(byFirst.get(first));
      if (exact) return exact;
      if (first.length >= 3) {
        const pref = new Set();
        byFirst.forEach((names, f) => {
          if (f.startsWith(first)) names.forEach(n => pref.add(n));
        });
        const p = unique(pref);
        if (p) return p;
      }
    }
    return null;
  };
}

/**
 * Sets `task.actualRequester` on every task: the full name of the person who
 * asked for the ticket. Name found in the ticket text first, then the submitter
 * email. Names not in the directory are kept as found.
 * `memberNames` are ClickUp workspace member names (full names).
 */
function resolveRequesters(tasks, memberNames = []) {
  const people = require('./people');
  const extracted = tasks.map(t => extractRequesterName(t.name) || extractRequesterName(t.rawName));

  // Learn full names from the tickets themselves and from assignees
  const known = [...memberNames];
  extracted.forEach(n => n && n.includes(' ') && !/\s[A-Z]\.?$/.test(n) && known.push(n));
  const fullRe = new RegExp(`^${FULL_NAME}`, 'u');
  tasks.forEach(t => {
    const seg = (t.name || '').match(/requester\s*:\s*([^\n]*?)(?:\s+[A-Z][a-z]+\s*:|\n|$)/i);
    if (seg) {
      seg[1].split(/[\/,&()]|\band\b|\bfor\b|\bvia\b|\bby\b|\bthrough\b|\bbehalf of\b/).forEach(part => {
        const m = part.trim().match(fullRe);
        if (m && m[0].includes(' ')) known.push(m[0]);
      });
    }
    (t.assignees || []).forEach(a => known.push(a.name));
  });
  const resolve = buildDirectory(people, known);

  tasks.forEach((t, i) => {
    const fromText = extracted[i];
    const email = t.requester && t.requester !== 'Unknown' ? t.requester.toLowerCase() : null;
    const fromEmail = email ? nameFromEmail(email) : null;
    t.actualRequester =
      (fromText && (resolve(fromText) || fromText)) ||
      (fromEmail && (resolve(fromEmail) || fromEmail)) ||
      'Unknown';
  });
  return tasks;
}

module.exports = { extractRequesterName, resolveRequesters, nameFromEmail, buildDirectory };
