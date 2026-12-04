// Verifies the index.
//   node scripts/verify.mjs            offline: internal consistency of data, README and INDEX.md
//   node scripts/verify.mjs --online   also reads every comment of the issue through the GitHub API
// Online mode uses GITHUB_TOKEN when set, otherwise the gh CLI. It only reads.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkCoverage, checkData, checkRowAgainstComment, isCommentId, ISSUE, REPO } from './lib.mjs';
import { renderIndex } from './build.mjs';

export function loadRepo(root) {
  const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
  const data = JSON.parse(read('data/runs.json'));
  const considered = JSON.parse(read('data/considered.json'));
  return { data, considered, readme: read('README.md'), index: read('INDEX.md'), expectedIndex: renderIndex(data) };
}

// The token, when there is one, only ever goes to api.github.com, on a path built from constants and a numeric id.
async function apiGet(path) {
  const token = process.env.GITHUB_TOKEN;
  if (token) {
    const res = await fetch(`https://api.github.com/${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'x402-run-index-verify' },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub API ${res.status} for ${path}`);
    return res.json();
  }
  try {
    return JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch (e) {
    if (String(e.stderr || '').includes('404')) return null;
    throw new Error(`gh api failed for ${path}: ${String(e.stderr || e.message).trim()}`);
  }
}

export async function fetchComment(id) {
  if (!isCommentId(id)) throw new Error(`refusing to fetch "${String(id).slice(0, 40)}": not a comment id`);
  return apiGet(`repos/${REPO}/issues/comments/${id}`);
}

// All comments the issue holds now, 100 per page, with a bound on the number of pages.
export async function fetchIssueComments(getPage = (page) => apiGet(`repos/${REPO}/issues/${ISSUE}/comments?per_page=100&page=${page}`)) {
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const batch = await getPage(page);
    if (!Array.isArray(batch)) throw new Error(`comment list page ${page} was not a list`);
    if (batch.length === 0) return all;
    all.push(...batch);
  }
  throw new Error('the issue has more than 5000 comments; raise the page bound on purpose');
}

export async function verifyOnline(rows, getComment) {
  const errors = [];
  const warnings = [];
  for (const row of rows) {
    if (!isCommentId(row.comment_id)) {
      errors.push(`row ${JSON.stringify(String(row.comment_id).slice(0, 40))}: not a comment id, not fetched`);
      continue;
    }
    const res = checkRowAgainstComment(row, await getComment(row.comment_id));
    errors.push(...res.errors);
    warnings.push(...res.warnings);
  }
  return { errors, warnings };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1]);
if (isMain) {
  const root = new URL('../', import.meta.url);
  const repo = loadRepo(root);
  const offline = checkData(repo);
  for (const e of offline) console.error('FAIL ' + e);
  console.log(`offline: ${repo.data.rows.length} rows, ${offline.length} problems`);
  let failed = offline.length > 0;
  if (process.argv.includes('--online')) {
    const upstream = await fetchIssueComments();
    const byId = new Map(upstream.map((c) => [String(c.id), c]));
    // A row whose comment is missing from the list is fetched on its own before it is called missing.
    const { errors, warnings } = await verifyOnline(repo.data.rows, async (id) => byId.get(String(id)) || fetchComment(id));
    for (const w of warnings) console.log('EDITED ' + w);
    for (const e of errors) console.error('FAIL ' + e);
    console.log(`online: ${repo.data.rows.length} rows checked against the comments, ${errors.length} problems, ${warnings.length} edited since recorded`);
    failed = failed || errors.length > 0;
    const cov = checkCoverage(repo.data, repo.considered, upstream);
    for (const w of cov.warnings) console.log('NOTE ' + w);
    for (const e of cov.errors) console.error('FAIL ' + e);
    console.log(`coverage: the issue holds ${upstream.length} comments, ${repo.data.source.comments_read} were classified at the snapshot, ${cov.errors.length} gaps`);
    failed = failed || cov.errors.length > 0;
  }
  process.exit(failed ? 1 : 0);
}
