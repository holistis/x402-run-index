import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROW_KEYS, VERSIONS, checkCoverage, checkData, checkRowAgainstComment, commentIdFromUrl, extractFigures, extractPins, firstMention, isCommentId, isFigure, countSentence } from '../scripts/lib.mjs';
import { renderIndex, writeAtomically } from '../scripts/build.mjs';
import { fetchComment, fetchIssueComments, loadRepo, verifyOnline } from '../scripts/verify.mjs';

const fx = new URL('./fixtures/', import.meta.url);
const readJson = (name) => JSON.parse(fs.readFileSync(new URL(name, fx), 'utf8'));
const readText = (name) => fs.readFileSync(new URL(name, fx), 'utf8');

function fixture() {
  const data = readJson('runs.json');
  return {
    data,
    considered: readJson('considered.json'),
    readme: readText('README.md'),
    index: readText('INDEX.md'),
    expectedIndex: renderIndex(data),
    comments: readJson('comments.json'),
  };
}

// Runs both the offline and the online check (against fixture comments, no network).
async function allProblems(f) {
  const offline = checkData(f);
  const byId = new Map(f.comments.map((c) => [String(c.id), c]));
  const online = await verifyOnline(f.data.rows, async (id) => byId.get(String(id)) || null);
  const coverage = checkCoverage(f.data, f.considered, f.comments);
  return { errors: [...offline, ...online.errors, ...coverage.errors], warnings: [...online.warnings, ...coverage.warnings] };
}

test('pattern helpers', () => {
  assert.deepEqual(extractFigures('ran it: 12/12, then 40 of 44 and 1/1 and 5/3'), ['12/12', '40 of 44']);
  assert.deepEqual(extractFigures('see RFC 3161 / 5652 / 2634 and https://x.test/a/12/12'), []);
  assert.deepEqual(extractFigures('done 27 / 27'), ['27 / 27']);
  assert.ok(isFigure('2/2') && !isFigure('1/9') && !isFigure('9/2') && !isFigure('2/x'));
  assert.deepEqual(extractPins('at `abc1234`, key ed25519, float 1.2345678901234568e+20, x402@cb0ec5b'), ['abc1234', 'cb0ec5b']);
  assert.equal(firstMention('see x402@cb0ec5b and @alice-b then @carol'), 'alice-b');
  assert.equal(firstMention('no mention here'), '');
});

test('the real data, README and INDEX.md agree (zero measurement)', () => {
  const repo = loadRepo(new URL('../', import.meta.url));
  assert.deepEqual(checkData(repo), []);
  assert.equal(repo.index, renderIndex(repo.data));
  assert.ok(repo.readme.includes(countSentence(repo.data.rows)));
  assert.ok(repo.readme.includes('Cite as: github.com/holistis/x402-run-index, 4 December 2026.'));
});

test('every comment of the issue is either a row or listed in considered.json, once', () => {
  const repo = loadRepo(new URL('../', import.meta.url));
  const ids = [...repo.data.rows.map((r) => r.comment_id), ...repo.considered.comments.map((c) => c.comment_id)];
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, repo.data.source.comments_read);
  for (const c of repo.considered.comments) {
    assert.ok(['B', 'C'].includes(c.class), `class of ${c.comment_id}`);
    assert.ok(c.reason && c.reason.length > 5, `reason of ${c.comment_id}`);
  }
});

test('the files are ASCII, with no em or en dash and no double asterisk', () => {
  const root = new URL('../', import.meta.url);
  const files = ['README.md', 'INDEX.md', 'LICENSE', 'package.json', '.gitignore', '.gitattributes', 'data/runs.json', 'data/considered.json',
    'scripts/lib.mjs', 'scripts/build.mjs', 'scripts/verify.mjs', 'test/index.test.mjs', '.github/workflows/test.yml',
    'test/fixtures/README.md', 'test/fixtures/INDEX.md', 'test/fixtures/runs.json', 'test/fixtures/considered.json', 'test/fixtures/comments.json'];
  for (const f of files) {
    const t = fs.readFileSync(new URL(f, root), 'utf8');
    assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(t), `${f} has a non-ASCII character`);
    assert.ok(!t.includes('*'.repeat(2)), `${f} has a double asterisk`);
  }
});

test('fixture is green before any fault is planted', async () => {
  const { errors, warnings } = await allProblems(fixture());
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

// Test the tester: each planted fault must be noticed. Kinds: change, remove, add, duplicate, swap, empty, truncate, variant.
const faults = [
  ['changed author', (f) => { f.data.rows[1].runner = 'someone-else'; }, /author is runner-two, data says someone-else/],
  ['author case variant', (f) => { f.data.rows[0].runner = 'Runner-One'; }, /author is runner-one, data says Runner-One/],
  ['changed date', (f) => { f.data.rows[2].date = '2026-10-03T12:00:01Z'; }, /created 2026-10-03T12:00:00Z, data says/],
  ['wrong issue in the url', (f) => { f.data.rows[0].url = f.data.rows[0].url.replace('/issues/4#', '/issues/5#'); }, /url does not point at/],
  ['comment is on another issue', (f) => { f.comments[0].issue_url = f.comments[0].issue_url.replace(/4$/, '5'); }, /not x402-foundation\/tsc issue 4/],
  ['missing pin in the comment', (f) => { f.data.rows[1].pins = ['fff9999']; }, /recorded pins \[fff9999\] but the comment gives \[def5678\]/],
  ['emptied pins', (f) => { f.data.rows[1].pins = []; }, /no pin/],
  ['figure not in the comment', (f) => { f.data.rows[0].figures = ['13/13']; }, /recorded figures \[13\/13\] but the comment gives \[12\/12\]/],
  ['figure below the rule', (f) => { f.data.rows[0].figures = ['1/1']; }, /is not a figure/],
  ['emptied figures', (f) => { f.data.rows[0].figures = []; }, /no figure/],
  ['duplicated id', (f) => { f.data.rows.push(structuredClone(f.data.rows[2])); }, /duplicated comment_id/],
  ['row removed, README keeps the old count', (f) => { f.data.rows.pop(); f.expectedIndex = renderIndex(f.data); f.index = f.expectedIndex; }, /README count sentence is stale/],
  ['third party summary added as the runner it summarizes', (f) => {
    const c = f.comments[3];
    f.data.rows.push({ comment_id: String(c.id), url: f.data.rows[0].url.replace('1000000001', String(c.id)), date: c.created_at, runner: 'runner-one',
      addressed_to: 'runner-one', figures: ['7/7'], pins: ['0a1b2c3d4e'], body_sha256: f.data.rows[0].body_sha256 });
  }, /author is suite-owner, data says runner-one/],
  ['third party summary added under its own author', (f) => {
    const c = f.comments[3];
    f.data.rows.push({ comment_id: String(c.id), url: f.data.rows[0].url.replace('1000000001', String(c.id)), date: c.created_at, runner: 'suite-owner',
      addressed_to: 'runner-one', figures: ['7/7'], pins: ['0a1b2c3d4e'], body_sha256: '0'.repeat(64) });
  }, /is a row but is also listed in considered.json as class C/],
  ['rows swapped out of date order', (f) => { const r = f.data.rows; [r[0], r[1]] = [r[1], r[0]]; }, /not in date order/],
  ['truncated url', (f) => { f.data.rows[2].url = f.data.rows[2].url.slice(0, -3); }, /url does not point at/],
  ['changed addressee', (f) => { f.data.rows[0].addressed_to = ''; }, /first mention is "suite-owner"/],
  ['stale INDEX.md', (f) => { f.index = f.index.replace('runner-two', 'runner-2'); }, /INDEX.md is not the output/],
  ['README count sentence removed', (f) => { f.readme = '# fixture\n'; }, /README has no count sentence/],
  ['all rows emptied', (f) => { f.data.rows = []; }, /data.rows is empty/],
  ['comment deleted upstream', (f) => { f.comments.splice(1, 1); }, /comment not found/],
  ['older comment dropped from considered.json', (f) => { f.considered.comments = f.considered.comments.filter((c) => c.comment_id !== '1000000000'); }, /neither a row nor in considered.json/],
  ['newest comment dropped from considered.json', (f) => { f.considered.comments = f.considered.comments.filter((c) => c.comment_id !== '1000000004'); }, /newest classified comment is 1000000003/],
  ['comments_read says more than was classified', (f) => { f.data.source.comments_read = 6; }, /comments_read is 6 but rows and considered.json hold 5/],
  ['comments_read says fewer than was classified', (f) => { f.data.source.comments_read = 4; }, /comments_read is 4 but rows and considered.json hold 5/],
  ['newest_comment_id lowered', (f) => { f.data.source.newest_comment_id = '1000000002'; }, /newest_comment_id is 1000000002 but the newest classified comment is 1000000004/],
  ['source removed', (f) => { delete f.data.source; }, /data.source is missing/],
  ['comment listed twice in considered.json', (f) => { f.considered.comments.push(structuredClone(f.considered.comments[0])); }, /listed twice in considered.json/],
  ['row id that is a path, not a number', (f) => { f.data.rows[0].comment_id = '../../user'; }, /not a comment id, not fetched/],
  // the second reader's planted faults: a figure that only matches inside a longer one, lists cut down or padded, nonsense pins
  ['figure that only matches inside a longer figure', (f) => { f.data.rows[1].figures = ['4/44', '40 of 44']; }, /recorded figures \[4\/44, 40 of 44\] but the comment gives \[40 of 44, 44\/44\]/],
  ['figures cut down to one entry', (f) => { f.data.rows[1].figures = ['40 of 44']; }, /recorded figures \[40 of 44\] but the comment gives \[40 of 44, 44\/44\]/],
  ['an extra figure that the comment does not hold', (f) => { f.data.rows[0].figures = ['12/12', '99/99']; }, /recorded figures \[12\/12, 99\/99\] but the comment gives \[12\/12\]/],
  ['pins cut down to one entry', (f) => { f.data.rows[2].pins = ['0a1b2c3d4e']; }, /recorded pins \[0a1b2c3d4e\] but the comment gives \[0a1b2c3d4e, abc1234\]/],
  ['pin that is a single letter', (f) => { f.data.rows[1].pins = ['e']; }, /"e" is not a pin/],
  ['pin that is empty text', (f) => { f.data.rows[1].pins = ['']; }, /"" is not a pin/],
  ['version pin that the comment does not hold', (f) => { f.data.rows[0].pins = ['abc1234', '9.9.9']; }, /version "9.9.9" is not in the comment/],
  ['not_figures used to hide a real figure', (f) => { f.data.rows[0].not_figures = ['12/12']; f.data.rows[0].figures = ['12/12']; }, /recorded figures \[12\/12\] but the comment gives \[\]/],
  ['an extra field on a row', (f) => { f.data.rows[0].result = 'accepted'; }, /unknown field "result"/],
  ['listed_since changed to a version that does not exist', (f) => { f.data.rows[0].listed_since = 'v9 (2030-01-01)'; }, /listed_since "v9 \(2030-01-01\)" is not one of/],
  ['listed_since removed', (f) => { delete f.data.rows[0].listed_since; }, /listed_since "undefined" is not one of/],
  ['note that is not text', (f) => { f.data.rows[0].note = 5; }, /note must be a text/],
  ['body hash changed on a comment that was never edited', (f) => { f.data.rows[0].body_sha256 = 'a'.repeat(64); }, /body hash differs although the comment shows no edit/],
  ['comment body changed upstream without an edit mark', (f) => { f.comments[0].body += ' and more'; }, /body hash differs although the comment shows no edit/],
  ['source repository changed', (f) => { f.data.source.repository = 'someone/else'; }, /source.repository is "someone\/else"/],
  ['source issue changed', (f) => { f.data.source.issue = 5; }, /source.issue is 5/],
  ['source fetched before the newest row', (f) => { f.data.source.fetched = '2026-09-01'; }, /source.fetched is earlier than the newest row/],
  ['source fetched is not a date', (f) => { f.data.source.fetched = 'yesterday'; }, /source.fetched is not a date/],
  ['considered author changed', (f) => { f.considered.comments[1].author = 'someone-else'; }, /considered 1000000004: author is suite-owner, considered.json says someone-else/],
  ['considered date changed', (f) => { f.considered.comments[1].date = '2026-10-04T09:00:01Z'; }, /considered 1000000004: created 2026-10-04T09:00:00Z/],
  ['considered class that does not exist', (f) => { f.considered.comments[1].class = 'Z'; }, /class must be B or C/],
  ['considered reason emptied', (f) => { f.considered.comments[1].reason = ''; }, /reason is missing or too short/],
  ['considered url truncated', (f) => { f.considered.comments[0].url = f.considered.comments[0].url.slice(0, -2); }, /considered 1000000000: url does not point at/],
  ['considered entry that is null', (f) => { f.considered.comments.push(null); }, /holds an entry that is not an object/],
  ['considered entry with an extra field', (f) => { f.considered.comments[0].verdict = 'run'; }, /unknown field "verdict"/],
  // v1.2: the own_statement link must be the exact link to a comment of this issue that this index lists and the same runner wrote
  ['own_statement that is text, not a link', (f) => { f.data.rows[0].own_statement = 'see my comment above'; }, /own_statement is not a link to a comment of x402-foundation\/tsc issue 4/],
  ['own_statement on another issue', (f) => { f.data.rows[0].own_statement = f.data.rows[0].own_statement.replace('/issues/4#', '/issues/5#'); }, /own_statement is not a link/],
  ['own_statement on another repository', (f) => { f.data.rows[0].own_statement = f.data.rows[0].own_statement.replace('x402-foundation/tsc', 'someone/else'); }, /own_statement is not a link/],
  ['own_statement with http instead of https', (f) => { f.data.rows[0].own_statement = f.data.rows[0].own_statement.replace('https:', 'http:'); }, /own_statement is not a link/],
  ['own_statement with a space after the link', (f) => { f.data.rows[0].own_statement += ' '; }, /own_statement is not a link/],
  ['own_statement with an id that is too short', (f) => { f.data.rows[0].own_statement = f.data.rows[0].own_statement.replace('1000000003', '12345'); }, /own_statement is not a link/],
  ['own_statement emptied', (f) => { f.data.rows[0].own_statement = ''; }, /own_statement is not a link/],
  ['own_statement set to null', (f) => { f.data.rows[0].own_statement = null; }, /own_statement is not a link/],
  ['own_statement as a list', (f) => { f.data.rows[0].own_statement = [f.data.rows[0].own_statement]; }, /own_statement is not a link/],
  ['own_statement points at a row of another runner', (f) => { f.data.rows[0].own_statement = f.data.rows[1].url; }, /own_statement points at comment 1000000002, which is by runner-two, not by runner-one/],
  ['own_statement points at a considered comment of another author', (f) => { f.data.rows[0].own_statement = f.considered.comments[1].url; }, /own_statement points at comment 1000000004, which is by suite-owner, not by runner-one/],
  ['own_statement points at a comment this index has not classified', (f) => { f.data.rows[0].own_statement = f.data.rows[0].own_statement.replace('1000000003', '1000000009'); }, /own_statement points at comment 1000000009, which this index has not classified/],
];

for (const [name, plant, expected] of faults) {
  test(`planted fault is noticed: ${name}`, async () => {
    const f = fixture();
    plant(f);
    const { errors } = await allProblems(f);
    assert.ok(errors.some((e) => expected.test(e)), `not noticed; errors were: ${JSON.stringify(errors)}`);
  });
}

test('commentIdFromUrl accepts only the exact link to a comment of this issue', () => {
  const ok = 'https://github.com/x402-foundation/tsc/issues/4#issuecomment-7417230174';
  assert.equal(commentIdFromUrl(ok), '7417230174');
  const bad = [ok + ' ', ' ' + ok, ok + '/', ok.replace('https', 'http'), ok.replace('issues/4', 'issues/5'), ok.replace('/tsc/', '/x402/'),
    ok.replace('github.com', 'example.com'), ok.replace('7417230174', '12345'), ok.replace('7417230174', '7417230174999999'),
    'issuecomment-7417230174', '', null, undefined, 5, [ok], {}];
  for (const b of bad) assert.equal(commentIdFromUrl(b), null, JSON.stringify(b));
});

test('own_statement may link to a considered comment of the same runner', () => {
  const f = fixture();
  const url = 'https://github.com/x402-foundation/tsc/issues/4#issuecomment-1000000006';
  f.considered.comments.push({ comment_id: '1000000006', url, date: '2026-10-05T10:00:00Z', author: 'runner-one', class: 'C', reason: 'a statement, no run' });
  f.data.source.comments_read = 6;
  f.data.source.newest_comment_id = '1000000006';
  f.data.rows[2].own_statement = url;
  f.expectedIndex = renderIndex(f.data);
  f.index = f.expectedIndex;
  assert.deepEqual(checkData(f), []);
});

test('the README documents every field of a row and has a changelog line for every version', () => {
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const k of ROW_KEYS) assert.ok(readme.includes('`' + k + '`'), `README does not document ${k}`);
  for (const v of VERSIONS) assert.ok(readme.includes(`- ${v.split(' ')[0]}, `), `README changelog has no line for ${v}`);
  // the newest version in the code is the one the changelog lists first
  assert.equal(/^- (v[0-9.]+), /m.exec(readme)[1], VERSIONS[VERSIONS.length - 1].split(' ')[0]);
});

test('an edited comment is reported as edited, not hidden', async () => {
  const f = fixture();
  f.comments[0].body += ' Edited later.';
  f.comments[0].updated_at = '2026-12-05T00:00:00Z';
  const { errors, warnings } = await allProblems(f);
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /edited since it was recorded/);
});

test('checkRowAgainstComment passes on the fixture rows', () => {
  const f = fixture();
  for (const r of f.data.rows) {
    const c = f.comments.find((x) => String(x.id) === r.comment_id);
    assert.deepEqual(checkRowAgainstComment(r, c), { errors: [], warnings: [] });
  }
});

test('a comment posted after the snapshot is a note, not an error', async () => {
  const f = fixture();
  f.comments.push({ ...f.comments[3], id: 1000000009, user: { login: 'late-runner' }, created_at: '2026-12-05T08:00:00Z' });
  const { errors, warnings } = await allProblems(f);
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /1 comment\(s\) posted after the snapshot are not classified yet: 1000000009/);
});

test('a considered comment that vanished upstream is a note, not an error', async () => {
  const f = fixture();
  f.comments = f.comments.filter((c) => c.id !== 1000000000);
  const { errors, warnings } = await allProblems(f);
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /comment 1000000000 is in considered.json but no longer in the issue/);
});

test('an id that is not a plain number is never fetched', async () => {
  assert.ok(isCommentId('7404789344') && isCommentId(7404789344));
  for (const bad of ['../../user', '12', '1234567890123', '123456 ', 'abc12345', '', null, undefined, '7404789344/../x']) assert.ok(!isCommentId(bad), String(bad));
  await assert.rejects(() => fetchComment('../../user'), /not a comment id/);
  const f = fixture();
  f.data.rows[0].comment_id = '../../user';
  const asked = [];
  const { errors } = await verifyOnline(f.data.rows, async (id) => { asked.push(String(id)); return null; });
  assert.ok(!asked.includes('../../user'));
  assert.ok(errors.some((e) => /not a comment id, not fetched/.test(e)));
});

test('the comment list is read page by page until an empty page, and bounded', async () => {
  const pages = [[{ id: 11 }, { id: 12 }], [{ id: 13 }], []];
  assert.deepEqual((await fetchIssueComments(async (p) => pages[p - 1])).map((c) => c.id), [11, 12, 13]);
  assert.deepEqual(await fetchIssueComments(async () => []), []);
  await assert.rejects(() => fetchIssueComments(async () => ({ message: 'rate limited' })), /was not a list/);
  let calls = 0;
  await assert.rejects(() => fetchIssueComments(async () => { calls++; return [{ id: 1 }]; }), /more than 5000 comments/);
  assert.equal(calls, 50);
});

test('coverage check: gap, later comment and vanished comment each get their own message', () => {
  const up = (id, login = 'a-runner', at = '2026-10-01T00:00:00Z') => ({ id, user: { login }, created_at: at });
  const data = { source: { newest_comment_id: '2000000005' }, rows: [{ comment_id: '2000000003' }] };
  const considered = { comments: [{ comment_id: '2000000005', author: 'a-runner', date: '2026-10-01T00:00:00Z' }, { comment_id: '2000000001', author: 'a-runner', date: '2026-10-01T00:00:00Z' }] };
  const r = checkCoverage(data, considered, [up(2000000003), up(2000000005), up(2000000004), up(2000000009)]);
  assert.deepEqual(r.errors, ['comment 2000000004 is in the issue but is neither a row nor in considered.json']);
  assert.deepEqual(r.warnings, ['1 comment(s) posted after the snapshot are not classified yet: 2000000009', 'comment 2000000001 is in considered.json but no longer in the issue']);
  assert.deepEqual(checkCoverage(data, considered, [up(2000000003), up(2000000005), up(2000000001)]), { errors: [], warnings: [] });
  // the newest id of the snapshot itself, when unclassified, is a gap and not a late comment
  const edge = checkCoverage({ source: { newest_comment_id: '2000000005' }, rows: [] }, { comments: [] }, [up(2000000005)]);
  assert.deepEqual(edge.errors, ['comment 2000000005 is in the issue but is neither a row nor in considered.json']);
  assert.deepEqual(edge.warnings, []);
  // a considered comment whose author or time differs from what considered.json says
  const off = checkCoverage(data, considered, [up(2000000003), up(2000000005, 'someone-else'), up(2000000001, 'a-runner', '2026-10-02T00:00:00Z')]);
  assert.deepEqual(off.errors, ['considered 2000000005: author is someone-else, considered.json says a-runner', 'considered 2000000001: created 2026-10-02T00:00:00Z, considered.json says 2026-10-01T00:00:00Z']);
});

test('after an edit, differences between row and comment are notes; without an edit they are errors', () => {
  const f = fixture();
  const row = f.data.rows[0];
  const edit = (c) => { c.body = c.body.replace('12/12', 'twelve of twelve'); };
  const edited = structuredClone(f.comments[0]);
  edit(edited);
  edited.updated_at = '2026-12-05T00:00:00Z';
  const soft = checkRowAgainstComment(row, edited);
  assert.deepEqual(soft.errors, []);
  assert.ok(soft.warnings.some((w) => /edited since it was recorded/.test(w)));
  assert.ok(soft.warnings.some((w) => /recorded figures \[12\/12\] but the comment gives \[\]/.test(w)));
  const hard = structuredClone(f.comments[0]);
  edit(hard);
  const res = checkRowAgainstComment(row, hard);
  assert.ok(res.errors.some((e) => /body hash differs although the comment shows no edit/.test(e)));
  assert.ok(res.errors.some((e) => /recorded figures \[12\/12\] but the comment gives \[\]/.test(e)));
});

function scratchDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'x402-run-index-'));
  return { dir, url: (name) => pathToFileURL(path.join(dir, name)) };
}

test('writeAtomically replaces the file and leaves no temporary file', () => {
  const { dir, url } = scratchDir();
  try {
    fs.writeFileSync(url('INDEX.md'), 'old');
    writeAtomically(url('INDEX.md'), 'new');
    assert.equal(fs.readFileSync(url('INDEX.md'), 'utf8'), 'new');
    assert.deepEqual(fs.readdirSync(dir), ['INDEX.md']);
    writeAtomically(url('fresh.md'), 'first');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['INDEX.md', 'fresh.md']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writeAtomically keeps the old file when the write fails', () => {
  const { dir, url } = scratchDir();
  try {
    fs.writeFileSync(url('INDEX.md'), 'old');
    assert.throws(() => writeAtomically(url('INDEX.md'), undefined));
    assert.equal(fs.readFileSync(url('INDEX.md'), 'utf8'), 'old');
    assert.deepEqual(fs.readdirSync(dir), ['INDEX.md']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writeAtomically publishes only at the rename step: a failing rename leaves the old file untouched', () => {
  const { dir, url } = scratchDir();
  const realRename = fs.renameSync;
  try {
    fs.writeFileSync(url('INDEX.md'), 'old');
    fs.renameSync = () => { throw new Error('rename failed on purpose'); };
    assert.throws(() => writeAtomically(url('INDEX.md'), 'new'), /rename failed on purpose/);
    fs.renameSync = realRename;
    assert.equal(fs.readFileSync(url('INDEX.md'), 'utf8'), 'old');
    assert.deepEqual(fs.readdirSync(dir), ['INDEX.md']);
  } finally { fs.renameSync = realRename; fs.rmSync(dir, { recursive: true, force: true }); }
});

test('writeAtomically removes its temporary file when the rename fails', () => {
  const { dir, url } = scratchDir();
  try {
    fs.mkdirSync(url('INDEX.md'));
    fs.writeFileSync(path.join(dir, 'INDEX.md', 'keep.txt'), 'keep');
    assert.throws(() => writeAtomically(url('INDEX.md'), 'new'));
    assert.deepEqual(fs.readdirSync(dir), ['INDEX.md']);
    assert.equal(fs.readFileSync(path.join(dir, 'INDEX.md', 'keep.txt'), 'utf8'), 'keep');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
