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
  'request', 'problem', 'everyone', 'nobody'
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

/**
 * Sets `task.actualRequester` on every task.
 * Single first names ("Louise") are upgraded to a full name ("Louise Barry-Taylor")
 * when exactly one full name with that first name is known (from other tickets
 * or from assignee names). Falls back to the submitter when no name is found.
 */
function resolveRequesters(tasks) {
  const extracted = tasks.map(t => extractRequesterName(t.name) || extractRequesterName(t.rawName));

  const fullByFirst = new Map(); // first name (lowercase) → Set of full names
  const addFull = n => {
    if (!n || !n.includes(' ')) return;
    const first = n.split(' ')[0].toLowerCase();
    if (!fullByFirst.has(first)) fullByFirst.set(first, new Set());
    fullByFirst.get(first).add(n);
  };
  extracted.forEach(addFull);
  // Also learn full names listed in the Requester segment ("Leighton Harris / Marco Boratyn")
  const fullRe = new RegExp(`^${FULL_NAME}`, 'u');
  tasks.forEach(t => {
    const seg = (t.name || '').match(/requester\s*:\s*([^\n]*?)(?:\s+[A-Z][a-z]+\s*:|\n|$)/i);
    if (!seg) return;
    seg[1].split(/[\/,&()]|\band\b|\bfor\b|\bvia\b|\bby\b/).forEach(part => {
      const m = part.trim().match(fullRe);
      if (m) addFull(m[0]);
    });
  });
  tasks.forEach(t => (t.assignees || []).forEach(a => addFull(a.name)));

  const expand = n => {
    if (!n || n.includes(' ')) return n;
    const opts = fullByFirst.get(n.toLowerCase());
    return opts && opts.size === 1 ? [...opts][0] : n;
  };

  tasks.forEach((t, i) => {
    const fromText = extracted[i];
    const fallback = t.requester && t.requester !== 'Unknown' ? nameFromEmail(t.requester.toLowerCase()) : null;
    t.actualRequester = expand(fromText || fallback) || 'Unknown';
  });
  return tasks;
}

module.exports = { extractRequesterName, resolveRequesters, nameFromEmail };
