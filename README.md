# x402-run-index

An index of the conformance suite runs that people posted in [x402-foundation/tsc issue 4](https://github.com/x402-foundation/tsc/issues/4). Each row points at one comment. The comment is the source; this repository only says where to look.

It lists 93 comments by 10 runners, posted from 2026-09-24 to 2026-12-05.

The table is in [INDEX.md](INDEX.md). The data is in [data/runs.json](data/runs.json). At the snapshot of 6 December 2026 (`source` in data/runs.json), every comment of the issue that is not a row is in [data/considered.json](data/considered.json), with a class and a one-line reason.

## The rule

A comment is a row when all four hold:

1. It is a comment on x402-foundation/tsc issue 4.
2. Its author ran the suite or vector set and reports that run. A comment that summarizes, thanks, lists or acknowledges someone else's run is not a row, and neither is a proposal that reports no run of its own.
3. It contains at least one result written `a/b` or `a of b`, where both numbers are at least 2. Other forms, such as "all 30 agree" or "28 tests pass", do not count; such comments are listed as class B in data/considered.json so that a runner can claim them.
4. It names the commit, tag or version the run was made at. A pull request number alone is not enough.

The scripts check the form of parts 1, 3 and 4 for every row: the comment is on issue 4, the figures recorded for the row are exactly the `a/b` or `a of b` figures (both numbers at least 2) that the comment holds, and the pins recorded for the row are exactly the commit-like tokens, or the version number, that the comment holds, and there is at least one. Whether a figure is the runner's own result (part 2), and whether a token is the commit the run was made at (part 4), are judgments made by reading each comment. That is why the comments that came close are listed in data/considered.json with the reason they are not a row.

Two rows of the first draft (v0) named only a pull request. By part 4 they are not rows. They are in data/considered.json as class B, and they come back when the runner names a commit, tag or version.

The index does not tell apart a run by an outside implementer from a run that a suite owner made of their own suite. That is a judgment about independence, and this index makes none.

## What a row holds

| Field | Meaning |
|---|---|
| `comment_id`, `url` | The comment. |
| `date` | When the comment was created, as the GitHub API gives it (UTC). |
| `runner` | The GitHub account that posted the comment. |
| `addressed_to` | The first account the comment mentions with `@`. Often the owner of the suite that was run, not always. May be empty. |
| `figures` | Every `a/b` or `a of b` figure in the comment, verbatim and in order. It is what the online check looks for in the comment, not a score. Some figures may be results of other people that the runner quotes, or measurements that are not suite runs. Link targets and lists of RFC numbers are not read. Read the comment. |
| `not_figures` | Present when a hit of the figure pattern is not a figure, for example a date such as 10/12. One entry removes one hit. |
| `pins` | Commit-like tokens (7 to 40 hex characters with a letter and a digit) in the comment, exactly as the script finds them, plus a version number where that is the only pin. Some of them are file hashes rather than commits. |
| `body_sha256` | SHA-256 of the comment body as the GitHub API returns it (`GET /repos/x402-foundation/tsc/issues/comments/{id}`). It lets anyone see when a comment was edited later. We keep no copy of anyone's comment; the reasons in data/considered.json may quote a few words of one. |
| `note` | Present when a row needs a remark. It is text written by us, and the scripts do not check it against anything. |
| `own_statement` | Present when the runner asked for it. A link to a comment of this issue that the runner wrote, in which they say what they had or had not opened before the run. The runner chooses the link; we do not fill it in, repeat it or weigh it. The scripts check that the link is the exact link to a comment of this issue that this index lists and that the same runner wrote. They do not read what the statement says. |
| `listed_since` | The version of this index in which the row first appeared. |

There is no result column on purpose: runs get re-scored as suites change, and the comment, not this table, is where a figure and its history live.

A statement is easier to compare with others when it says when the verdicts were frozen, gives a SHA-256 of the frozen verdicts, and names what had been opened before the freeze. This is a suggestion and not a rule, and a row without a statement is not worse. The three statements that ogasurfproject-jpg linked each give these three things.

## What this index does not show

- It does not judge the independence or the quality of any run.
- Where a comment calls a run clean-room, that is the runner's own word. This index neither confirms nor disputes it.
- We re-ran nothing. A row says that a comment reporting a run exists, with the fields above. It does not say the run is right.
- A row is a comment, not a run. A comment may report several runs, and a later comment may correct an earlier one.
- The recorded figures and pins are what the comment holds, not scores. They include results that the runner quotes from others, controls, and other numbers written as a/b.
- Runners often state limits of their own run in the comment, for example that they had read the other side's README first. Those statements stay in the comments. This index neither repeats nor weighs them, except where a row carries a note, and except that a row can link to the statement (`own_statement`), as a link only.

## Checked by others

- On 4 December 2026 StillOSdev wrote a second reader of the row rule from this README alone, without opening our scripts, and compared it with the data. On 305 comments it found that no row of the 90 in v1 fails parts 3 and 4, and that each of the 28 class C comments which pass the form carries a part 2 reason it agrees with. It also says that part 2, the reading by a person, is where a future disagreement will come from. Method and commands: [RUN-INDEX-COLD-READ.md](https://github.com/StillOSdev/tsc4-runs/blob/main/RUN-INDEX-COLD-READ.md).
- Runners checked their own rows against their published comments and reported nothing missing or wrong: babyblueviper1 (31 rows, [comment](https://github.com/x402-foundation/tsc/issues/4#issuecomment-7411722111)), robertolocatelli81-dev (24 rows, [comment](https://github.com/x402-foundation/tsc/issues/4#issuecomment-7414667510)) and TKCollective (3 rows, [comment](https://github.com/x402-foundation/tsc/issues/4#issuecomment-7413483874)).

These are checks of the index, not of any run. We still re-ran nothing.

## Checking it yourself

Node 20 or later, no dependencies.

```sh
node scripts/verify.mjs            # offline: data, README count and INDEX.md agree
node scripts/verify.mjs --online   # also reads every comment of the issue from the GitHub API
node scripts/build.mjs             # rebuilds INDEX.md from data/runs.json
node --test                        # the tests, offline
```

The online check uses `GITHUB_TOKEN` when it is set, and the `gh` command line tool otherwise. It reads all comments of the issue, 100 per page. For every row it checks the author, the creation time, that the comment is on issue 4, that the recorded figures and pins are exactly what the comment holds, and the first mention. A comment edited since it was recorded is reported as a note with what differs, not hidden; a row whose comment shows no edit but whose hash differs is an error. For every comment in data/considered.json it checks author and creation time. A comment of the issue that is neither a row nor in data/considered.json is an error when its id is not above the newest comment classified at the snapshot (`newest_comment_id`), and a note when it is above it, which means it was posted later.

In CI the offline tests run on Node 20 and 24. The online check is a separate job that does not block, because the GitHub API can fail for reasons that have nothing to do with the data.

## Adding, removing or correcting a row

- A runner who has a missing run can post the link in issue 4 or open an issue here. The row is added if it meets the rule; if it does not, the reason is written in data/considered.json. If the comment lacked a pin, the runner can post a new comment that names the run and its pin. That new comment becomes the row, and the old one stays in data/considered.json with that reason.
- A runner who wants `own_statement` on a row can post the link in issue 4 or open an issue here. The link must be to a comment of issue 4 that the runner wrote. If the statement is somewhere else, the runner can post a comment in issue 4 that holds it or links to it; that comment is then listed in data/considered.json and can be linked.
- A runner can ask for their own rows to be removed or reworded, here or in issue 4. Such a request is followed.
- Anyone who finds a wrong row can open an issue.

Corrections are made in public. The old text stays visible: in the git history, and in the changelog below, which keeps the earlier wording next to the new one.

## Changelog

- v1.3.3, 7 December 2026. giskard09 gave an `own_statement` link for their one row (7441892805), pointing at the row comment itself. Two comments came in after the snapshot of v1.3.2, so the snapshot is now 322 comments: our reply to babyblueviper1 and the comment with the link, both class C. No row was added.
- v1.3.2, 6 December 2026. babyblueviper1 gave `own_statement` links for five more of their 31 rows (5984471929, 6352331928, 6764598244, 6767950559, 7353166965), each pointing at the row comment itself, so ten of their rows now carry a link. They left 21 rows empty and named why: some are reruns of other runners' checkers, one is a rerun of a checker of theirs that was already frozen, two say clean-room without saying what was opened, and the rest are spec or corpus comments. The five rows that already had a link (6239932667, 6245277513, 6321173684, 6459005403, 6646485643) stay as they are. Two comments came in after the snapshot of v1.3.1, so the snapshot is now 320 comments: our reply to Tetsurohhori and the comment with the five links, both class C. No row was added.
- v1.3.1, 6 December 2026. Tetsurohhori gave `own_statement` links for nine of their 14 rows (6126498724, 6134569800, 6204152019, 6244943187, 6268697252, 6303226273, 6327691458, 6365127487, 6455792222), each pointing at the row comment itself. They left the other five empty and named them: three are runs of other people's checkers and two are reruns of a reader that was already frozen. Two comments came in after the snapshot of v1.3, so the snapshot is now 318 comments: our reply to giskard09 and robertolocatelli81-dev, and the comment with the nine links, both class C. No row was added.
- v1.3, 5 December 2026. One new row: 7441892805 (giskard09, 127 of 127 vectors of the x402 acceptance record at 491bd6b9, a clean-room checker that the runner says was frozen before the run). The row meets the rule: it is on issue 4, it reports the runner's own run, it holds figures written a/b and it names a commit. Our own reply 7420559892 is classified as class C. The runner's own account of what was opened first stays in their comment; the index repeats none of it and weighs none of it. Also in v1.3: robertolocatelli81-dev gave `own_statement` links for twelve of their 25 rows (6015635502, 6023275339, 6117080837, 6248668457, 6309030276, 6322918063, 6330875448, 6478986452, 6684578096, 6691305578, 6709734788, 6763469305), each pointing at the row comment itself. They left the other 13 empty, because those comments say nothing in their own text about what was opened first. The comment with the twelve links is class C, so the snapshot is now 316 comments.
- v1.2.1, 4 December 2026. babyblueviper1 gave `own_statement` links for five of their 31 rows (6239932667, 6245277513, 6321173684, 6459005403, 6646485643), each pointing at the row comment itself. They left the other 26 empty, because those comments say nothing in their own text about what was opened first. Two comments came in after the snapshot of v1.2, so the snapshot is now 313 comments: our reply to ogasurfproject-jpg and the comment with the five links, both class C. No row was added.
- v1.2, 4 December 2026. New optional field `own_statement` on a row: a link to the runner's own account of what they had opened before the run, as a link only. ogasurfproject-jpg asked for it on three rows (6618906442, 6646673603, 6765044198) and gave the links, which point at the three row comments themselves. Two comments came in after the snapshot of v1.1, so the snapshot is now 311 comments: our own reply announcing v1.1 and the comment with the three links, both class C. No row was added.
- v1.1, 4 December 2026. Eight comments came in after the snapshot of v1, so the snapshot is now 309 comments. Two are rows: 7412391146 (StillOSdev, a replay at a pinned commit that gives the pin missing from comment 6138751809) and 7414667510 (robertolocatelli81-dev, a replay at tag v0.1.0 that gives the pin missing from comment 5884076766). The two earlier comments stay in data/considered.json with a changed reason, because the rule asks that the comment itself names the pin. One new comment is class B (7413860204, which repeats the figures of 7412391146 from a public copy) and five are class C.
- v1, 4 December 2026. Read all 301 comments of the issue one by one, with the rule above written down first. Added the 7 rows that babyblueviper1 and Tetsurohhori pointed out and 32 more that meet the rule, 90 rows in all. Two v0 rows moved to class B because they name only a pull request (comments 5884076766 and 5901161665). One addressee corrected: comment 6449737803 was listed in v0 with no addressee; its first mention is actaseal. Old text: "2026-10-27 | maximusrufus | - | 6449737803". The v0 comment in issue 4 remains as it was posted.
- v0, 3 December 2026. Posted as a comment in issue 4: 53 rows found by a script. The doubtful ones were read, and five that were thanks, a proposal or an audit were left out.

## Licence

MIT, see [LICENSE](LICENSE). The comments themselves belong to their authors; this repository holds links, figures, pins, hashes, and our own short notes and reasons.

Cite as: github.com/holistis/x402-run-index, 4 December 2026.
