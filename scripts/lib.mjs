// Shared helpers for build, verify and the tests. Node only, no dependencies.
import { createHash } from 'node:crypto';

export const REPO = 'x402-foundation/tsc';
export const ISSUE = 4;
export const COMMENT_URL = (id) => `https://github.com/${REPO}/issues/${ISSUE}#issuecomment-${id}`;
export const ISSUE_API_URL = `https://api.github.com/repos/${REPO}/issues/${ISSUE}`;

// The versions of this index that a row can say it was first listed in.
export const VERSIONS = ['v0 (2026-12-03)', 'v1 (2026-12-04)', 'v1.1 (2026-12-04)', 'v1.2 (2026-12-04)', 'v1.2.1 (2026-12-04)', 'v1.3 (2026-12-05)', 'v1.3.1 (2026-12-06)', 'v1.3.2 (2026-12-06)', 'v1.3.3 (2026-12-07)'];
export const ROW_KEYS = ['comment_id', 'url', 'date', 'runner', 'addressed_to', 'figures', 'not_figures', 'pins', 'body_sha256', 'note', 'own_statement', 'listed_since'];
export const CONSIDERED_KEYS = ['comment_id', 'url', 'date', 'author', 'class', 'reason'];

export function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

// A GitHub comment id is a plain number. Anything else is never put into an API path.
export const isCommentId = (id) => /^\d{6,12}$/.test(String(id));

// The comment id of a link that is exactly the canonical link to a comment of this issue, otherwise null.
// No other host, scheme, repository or issue, and nothing before or after the link.
export function commentIdFromUrl(url) {
  const m = /#issuecomment-(\d{6,12})$/.exec(typeof url === 'string' ? url : '');
  return m && url === COMMENT_URL(m[1]) ? m[1] : null;
}

// Remove link targets and RFC number lists ("RFC 3161 / 5652") before looking for figures.
function cleanForFigures(body) {
  return body
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/RFC\s?\d+(\s?\/\s?\d+)+/g, ' ');
}

// A figure is "a/b" or "a of b" with both numbers at least 2 and a <= b.
export function isFigure(s) {
  const m = /^(\d{1,5})\s?(?:\/|of)\s?(\d{1,5})$/.exec(String(s).trim());
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a >= 2 && b >= 2 && a <= b;
}

export function extractFigures(body) {
  const s = cleanForFigures(body);
  const found = [];
  const re = /(?<![\w./-])(\d{1,5})(\s?\/\s?|\sof\s)(\d{1,5})(?![\w/])/g;
  for (const m of s.matchAll(re)) {
    if (isFigure(m[0])) found.push({ at: m.index, text: m[0] });
  }
  return found.sort((x, y) => x.at - y.at).map((f) => f.text);
}

// The figures a row must record: everything extractFigures finds, minus the hits a person has marked as not figures
// (a date such as 10/12 looks like one). One entry of not_figures removes one hit.
export function expectedFigures(body, notFigures = []) {
  const left = [...(Array.isArray(notFigures) ? notFigures : [])];
  return extractFigures(body).filter((f) => {
    const i = left.indexOf(f);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
}

const NOT_PINS = new Set(['ed25519']);

// Commit-like tokens: 7 to 40 hex characters with at least one digit and one letter.
export function extractPins(body) {
  const out = [];
  const re = /(?<![0-9A-Za-z.+])[0-9a-f]{7,40}(?![0-9A-Za-z+]|\.\d)/g;
  for (const m of body.matchAll(re)) {
    const t = m[0];
    if (/[a-f]/.test(t) && /\d/.test(t) && !NOT_PINS.has(t) && !out.includes(t)) out.push(t);
  }
  return out;
}

export const isHexPin = (p) => typeof p === 'string' && /^[0-9a-f]{7,40}$/.test(p) && /[a-f]/.test(p) && /\d/.test(p) && !NOT_PINS.has(p);
export const isVersionPin = (p) => typeof p === 'string' && /^v?\d+\.\d+(\.\d+)?([-+][0-9A-Za-z.-]+)?$/.test(p);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasToken = (body, token) => new RegExp(`(?<![0-9A-Za-z.+])${escapeRe(token)}(?![0-9A-Za-z+]|\\.\\d)`).test(body);
const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

// First account mentioned. A mention is "@name" not preceded by a word character, so "x402@cb0ec5b" is not one.
export function firstMention(body) {
  const m = /(?<![\w.@/-])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/.exec(body);
  return m ? m[1] : '';
}

const COUNT_RE = /It lists (\d+) comments by (\d+) runners, posted from (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})\./;

export function summary(rows) {
  const runners = new Set(rows.map((r) => r.runner));
  const days = rows.map((r) => r.date.slice(0, 10)).sort();
  return { rows: rows.length, runners: runners.size, first: days[0] || '', last: days[days.length - 1] || '' };
}

export function countSentence(rows) {
  const s = summary(rows);
  return `It lists ${s.rows} comments by ${s.runners} runners, posted from ${s.first} to ${s.last}.`;
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const LOGIN = /^[A-Za-z0-9-]{1,39}$/;

// Offline checks: the data, the README claim and the generated index agree with each other.
export function checkData({ data, considered, readme, index, expectedIndex }) {
  const errors = [];
  const rows = Array.isArray(data && data.rows) ? data.rows : null;
  if (!rows) return ['data.rows is missing or not a list'];
  if (rows.length === 0) errors.push('data.rows is empty');
  const seen = new Set();
  let prev = '';
  // Who wrote each comment this index knows: the rows (runner) and the considered comments (author).
  const knownAuthors = new Map();
  for (const r of rows) if (r && typeof r === 'object') knownAuthors.set(String(r.comment_id), r.runner);
  if (considered && Array.isArray(considered.comments)) for (const c of considered.comments) if (c && typeof c === 'object') knownAuthors.set(String(c.comment_id), c.author);
  for (const [i, r] of rows.entries()) {
    const where = `row ${i + 1} (${r && r.comment_id})`;
    if (!r || typeof r !== 'object') { errors.push(`${where}: not an object`); continue; }
    for (const k of Object.keys(r)) if (!ROW_KEYS.includes(k)) errors.push(`${where}: unknown field "${k}"`);
    if (!isCommentId(r.comment_id)) errors.push(`${where}: comment_id is not a number`);
    if (seen.has(r.comment_id)) errors.push(`${where}: duplicated comment_id`);
    seen.add(r.comment_id);
    if (r.url !== COMMENT_URL(r.comment_id)) errors.push(`${where}: url does not point at ${REPO} issue ${ISSUE} comment ${r.comment_id}`);
    if (typeof r.date !== 'string' || !ISO_TIME.test(r.date)) errors.push(`${where}: date is not an ISO time`);
    else {
      if (r.date < prev) errors.push(`${where}: rows are not in date order`);
      prev = r.date;
    }
    if (typeof r.runner !== 'string' || !LOGIN.test(r.runner)) errors.push(`${where}: runner is not a GitHub login`);
    if (typeof r.addressed_to !== 'string') errors.push(`${where}: addressed_to must be a string (may be empty)`);
    if (!Array.isArray(r.figures) || r.figures.length === 0) errors.push(`${where}: no figure`);
    else for (const f of r.figures) if (!isFigure(f)) errors.push(`${where}: "${f}" is not a figure a/b with both numbers at least 2`);
    if (r.not_figures !== undefined) {
      if (!Array.isArray(r.not_figures) || r.not_figures.length === 0 || !r.not_figures.every((f) => typeof f === 'string')) errors.push(`${where}: not_figures must be a non-empty list of strings`);
    }
    if (!Array.isArray(r.pins)) errors.push(`${where}: pins must be a list`);
    else {
      if (r.pins.length === 0) errors.push(`${where}: no pin`);
      for (const p of r.pins) if (!isHexPin(p) && !isVersionPin(p)) errors.push(`${where}: "${p}" is not a pin (7 to 40 hex characters with a letter and a digit, or a version number)`);
    }
    if (r.note !== undefined && (typeof r.note !== 'string' || r.note.length < 10 || r.note.length > 800)) errors.push(`${where}: note must be a text of 10 to 800 characters`);
    if (r.own_statement !== undefined) {
      // A link only: it must be the canonical link to a comment of this issue that this index lists and that the same runner wrote.
      // What the statement says is not read and not checked.
      const id = commentIdFromUrl(r.own_statement);
      if (!id) errors.push(`${where}: own_statement is not a link to a comment of ${REPO} issue ${ISSUE}`);
      else {
        const author = knownAuthors.get(id);
        if (author === undefined) errors.push(`${where}: own_statement points at comment ${id}, which this index has not classified (add it to data/considered.json first)`);
        else if (author !== r.runner) errors.push(`${where}: own_statement points at comment ${id}, which is by ${author}, not by ${r.runner}`);
      }
    }
    if (!/^[0-9a-f]{64}$/.test(String(r.body_sha256))) errors.push(`${where}: body_sha256 is not a sha256`);
    if (!VERSIONS.includes(r.listed_since)) errors.push(`${where}: listed_since "${r.listed_since}" is not one of ${VERSIONS.join(', ')}`);
  }
  const source = data.source && typeof data.source === 'object' ? data.source : null;
  if (!source) errors.push('data.source is missing');
  else {
    if (source.repository !== REPO) errors.push(`source.repository is "${source.repository}", expected ${REPO}`);
    if (source.issue !== ISSUE) errors.push(`source.issue is ${source.issue}, expected ${ISSUE}`);
    if (typeof source.fetched !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(source.fetched)) errors.push('source.fetched is not a date');
    else if (rows.length && source.fetched < rows[rows.length - 1].date.slice(0, 10)) errors.push('source.fetched is earlier than the newest row');
  }
  if (considered && Array.isArray(considered.comments)) {
    const classified = new Set(seen);
    for (const c of considered.comments) {
      if (!c || typeof c !== 'object') { errors.push('considered.json holds an entry that is not an object'); continue; }
      const at = `considered ${c.comment_id}`;
      for (const k of Object.keys(c)) if (!CONSIDERED_KEYS.includes(k)) errors.push(`${at}: unknown field "${k}"`);
      if (!isCommentId(c.comment_id)) errors.push(`${at}: comment_id is not a number`);
      else if (c.url !== COMMENT_URL(c.comment_id)) errors.push(`${at}: url does not point at ${REPO} issue ${ISSUE} comment ${c.comment_id}`);
      if (typeof c.date !== 'string' || !ISO_TIME.test(c.date)) errors.push(`${at}: date is not an ISO time`);
      if (typeof c.author !== 'string' || !LOGIN.test(c.author)) errors.push(`${at}: author is not a GitHub login`);
      if (!['B', 'C'].includes(c.class)) errors.push(`${at}: class must be B or C`);
      if (typeof c.reason !== 'string' || c.reason.length < 6) errors.push(`${at}: reason is missing or too short`);
      if (seen.has(c.comment_id)) errors.push(`comment ${c.comment_id} is a row but is also listed in considered.json as class ${c.class}: ${c.reason}`);
      else if (classified.has(c.comment_id)) errors.push(`comment ${c.comment_id} is listed twice in considered.json`);
      classified.add(c.comment_id);
    }
    if (source) {
      // The snapshot claim "every comment is a row or considered" rests on these two numbers.
      if (source.comments_read !== classified.size) errors.push(`source.comments_read is ${source.comments_read} but rows and considered.json hold ${classified.size} comments`);
      const newest = Math.max(0, ...[...classified].map(Number));
      if (String(source.newest_comment_id) !== String(newest)) errors.push(`source.newest_comment_id is ${source.newest_comment_id} but the newest classified comment is ${newest}`);
    }
  }
  if (typeof readme === 'string') {
    const m = COUNT_RE.exec(readme);
    if (!m) errors.push('README has no count sentence');
    else if (m[0] !== countSentence(rows)) errors.push(`README count sentence is stale: "${m[0]}" but the data gives "${countSentence(rows)}"`);
  }
  if (typeof index === 'string' && typeof expectedIndex === 'string' && index !== expectedIndex) {
    errors.push('INDEX.md is not the output of scripts/build.mjs for this data');
  }
  return errors;
}

// Online coverage: compare the comments that the issue holds now with the ones classified at the snapshot.
// A comment at or below the snapshot's newest id that is neither a row nor considered is a gap (error).
// A comment above it was posted after the snapshot (note). A considered comment that is gone upstream is a note,
// and one whose author or time differs from what considered.json says is an error.
// upstream: the comments as the GitHub API lists them (id, user.login, created_at).
export function checkCoverage(data, considered, upstream) {
  const errors = [];
  const warnings = [];
  const rowIds = new Set(data.rows.map((r) => String(r.comment_id)));
  const consideredList = (considered && Array.isArray(considered.comments)) ? considered.comments.filter((c) => c && typeof c === 'object') : [];
  const consideredIds = new Set(consideredList.map((c) => String(c.comment_id)));
  const byId = new Map(upstream.map((c) => [String(c.id), c]));
  const cutoff = Number(data.source && data.source.newest_comment_id);
  const open = [...byId.keys()].filter((id) => !rowIds.has(id) && !consideredIds.has(id)).sort((a, b) => Number(a) - Number(b));
  for (const id of open.filter((i) => Number(i) <= cutoff)) errors.push(`comment ${id} is in the issue but is neither a row nor in considered.json`);
  const later = open.filter((i) => Number(i) > cutoff);
  if (later.length) warnings.push(`${later.length} comment(s) posted after the snapshot are not classified yet: ${later.join(', ')}`);
  for (const c of consideredList) {
    const up = byId.get(String(c.comment_id));
    if (!up) { warnings.push(`comment ${c.comment_id} is in considered.json but no longer in the issue`); continue; }
    const login = up.user && up.user.login;
    if (login !== c.author) errors.push(`considered ${c.comment_id}: author is ${login}, considered.json says ${c.author}`);
    if (up.created_at !== c.date) errors.push(`considered ${c.comment_id}: created ${up.created_at}, considered.json says ${c.date}`);
  }
  return { errors, warnings };
}

// Online check of one row against the comment as the GitHub API returns it.
// Disagreements between the row and the comment text are errors while the comment is as it was recorded.
// If the comment was edited since (hash differs and the comment shows an edit) they are notes, so that an edit is reported and not hidden.
// A hash that differs without any edit on the comment is an error: the row itself is wrong.
export function checkRowAgainstComment(row, comment) {
  const errors = [];
  const warnings = [];
  const where = `row ${row.comment_id}`;
  if (!comment) return { errors: [`${where}: comment not found`], warnings };
  if (String(comment.id) !== String(row.comment_id)) errors.push(`${where}: API returned comment ${comment.id}`);
  const login = comment.user && comment.user.login;
  if (login !== row.runner) errors.push(`${where}: author is ${login}, data says ${row.runner}`);
  if (comment.created_at !== row.date) errors.push(`${where}: created ${comment.created_at}, data says ${row.date}`);
  if (comment.issue_url !== ISSUE_API_URL) errors.push(`${where}: comment is on ${comment.issue_url}, not ${REPO} issue ${ISSUE}`);
  const body = typeof comment.body === 'string' ? comment.body : '';
  const hashSame = sha256(body) === row.body_sha256;
  const edited = Boolean(comment.updated_at) && comment.updated_at !== comment.created_at;
  const soft = !hashSame && edited;
  const note = (msg) => (soft ? warnings : errors).push(msg);
  if (!hashSame) {
    if (edited) warnings.push(`${where}: comment edited since it was recorded (body hash differs; updated_at ${comment.updated_at})`);
    else errors.push(`${where}: body hash differs although the comment shows no edit`);
  }
  const figures = expectedFigures(body, row.not_figures);
  if (!sameList(row.figures, figures)) note(`${where}: recorded figures [${(row.figures || []).join(', ')}] but the comment gives [${figures.join(', ')}]`);
  const hex = (row.pins || []).filter(isHexPin);
  const found = extractPins(body);
  if (!sameList(hex, found)) note(`${where}: recorded pins [${hex.join(', ')}] but the comment gives [${found.join(', ')}]`);
  for (const p of (row.pins || []).filter((x) => !isHexPin(x))) if (!hasToken(body, p)) note(`${where}: version "${p}" is not in the comment`);
  if (firstMention(body) !== row.addressed_to) note(`${where}: first mention is "${firstMention(body)}", data says "${row.addressed_to}"`);
  return { errors, warnings };
}
