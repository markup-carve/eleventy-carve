# Report: open points of eleventy-carve

Base: origin/main at d291a83. Branch: cloud/b16-11ty.

## What changed

1. **Included file that is also copied** (`src/index.js`, `test/include-rebuilds.test.js`, `docs/guide.md`). In an incremental build Eleventy sorts a changed passthrough file as "copy" and then skips every template. The plugin now hides the passthrough list from that one Eleventy method (`getFileShape`) while a file that a Carve page includes is rebuilt. Eleventy still copies the file itself, and renders only the pages that include it. A copied file that no page includes still renders nothing.
   - A follow-up commit in this branch repairs a fault of the first one: on Eleventy before 3.1.1 the dependency lookup returns a set instead of an array for a file nobody includes, and the watch build failed. The existing new test "renders no page when watch mode sees a change to a copied file that no page includes" fails there without it.
2. **Test that fails at random on Node.js 20**: nothing changed, it does not reproduce on the base (see below).
3. **Development tools** (`package.json`, both lockfiles): vitest 2.1.9 to 4.1.12, Eleventy 3.1.6 to 3.2.0, and their dependencies. Lockfiles written by npm 10.8.2.

## Changelog lines

- An incremental build renders a page again when a file it includes changes, also when `addPassthroughCopy()` copies that file.
- (Development only, no line needed for users) vitest 4.1.12 and Eleventy 3.2.0 in the lockfiles.

## Repro of point 1

A site with `index.crv` (`{{ code.txt }}`), `other.crv`, and `addPassthroughCopy({ 'input/code.txt': 'code.txt' })`, run with the real command line `eleventy --watch --incremental`. The script changes `code.txt` twice and reads the written files.

Before (Eleventy 3.1.6):

    start {"page":"<p>One.</p>","copy":"One.\n"}
    after Two. {"page":"<p>One.</p>","copy":"Two.\n"}
    after Three. {"page":"<p>One.</p>","copy":"Three.\n"}
    [11ty] Copied 1 Wrote 0 files (skipped 2)

After (the three state lines are the same on 3.1.6, 3.2.0 and 3.0.0; the last line is from 3.1.6):

    start {"page":"<p>One.</p>","copy":"One.\n"}
    after Two. {"page":"<p>Two.</p>","copy":"Two.\n"}
    after Three. {"page":"<p>Three.</p>","copy":"Three.\n"}
    [11ty] Copied 1 Wrote 1 file (skipped 1)

Plain `--watch` without `--incremental` was already right on the base.

The same in the suite: `npx vitest run test/include-rebuilds.test.js`. Without the change to `src/index.js`: 5 failed, 12 passed. With it: 17 passed.

## Tests

- `npm ci`, `npm install --prefix example`, `npm test` in a clean copy, as in CI, with the final code:

  | Node.js | npm | npm ci | Tests |
  | --- | --- | --- | --- |
  | 20.20.2 | 10.8.2 | exit 0 | 207 passed, 15 files |
  | 22.24.0 | 10.9.9 | exit 0 | 207 passed, 15 files |
  | 24.24.0 | 11.21.3 | exit 0 | 207 passed, 15 files |

  The base has 201 tests; 6 are new. No existing test was changed.
- `test/include-rebuilds.test.js` and `test/template-source.test.js` five more times on each of the three, all three at once: 15 of 15 runs passed.
- `npm audit`: 0 vulnerabilities in the root and in `example/`. The example reported 12 before. There is no offline test for this point; `npm audit` is the check.
- `node scripts/no-git-dependencies.mjs`: passes.
- The repository has no lint or type check, so none was run. The engine-drift and release workflows were not run.
- Spec repository at 1699cd0: HTML, warnings (with lint) and frontmatter of all 1322 `.crv` and `.md` files are identical before and after. The plugin has no formatter, so there is no formatted source to compare.

## Time

Median of 15 builds on Node.js 22.24.0 with Eleventy 3.2.0, three runs before and three after (before: base source):

| 128 KB page | Full build before | Full build after | Incremental, copied include changed, before | after |
| --- | --- | --- | --- | --- |
| ordinary text | 113 to 126 ms | 115 to 123 ms | 1.5 to 2.3 ms | 112 to 121 ms |
| the include repeated | 43 to 45 ms | 38 to 40 ms | 1.6 to 1.8 ms | 39 to 42 ms |

The incremental build takes longer because it now renders the page, which is the fix. Before, it skipped the page and left it stale.

## Points that did not match

- **The random failure on Node.js 20 is already fixed on the base.** The release commit d291a83 made the test reject its promise on `eleventy.before`, with the same assertion. On 20.20.2, `test/template-source.test.js` passed 8 of 8 times on the base. At 89b6734 it failed 4 of 4 times with "Unhandled Rejection".
- **npm 10.9.9 cannot resolve vitest 4.1.12.** It stops with "Cannot read properties of null (reading 'edgesOut')", also in an empty project. npm 10.8.2, which comes with Node.js 20, works and wrote both lockfiles. `npm ci` with 10.9.9 accepts the result. Anyone who updates vitest with npm 10.9.9 will meet the same error.
- npm 11 on Node.js 24 rewrites `example/package-lock.json` during `npm install --prefix example`. CI does not commit that.

## Still open

- A file that Eleventy copies because its extension is listed in `templateFormats` without an engine (`setTemplateFormats(['crv', 'txt'])`) is still only copied, and the including page stays stale. Eleventy decides that from its file list, which a plugin cannot change. The guide says so now.
- On Eleventy 3.0.0 and 3.1.0, a build for one named file (`--incremental=file`) still only copies a copied include, as before, because those versions do not tell the plugin which file it is. Watch mode works there. With the final source, the suite has 1 failure on 3.0.0 (that new test) and 3 on 3.1.0 (that test and two incremental tests that also fail there on the base). CI uses the locked 3.2.0.
- The fix recognizes the Eleventy method by its name in the call stack, because Eleventy offers no hook between the copy step and the skip. If a later Eleventy renames the method, the old behavior returns (the file is copied, the page is stale) and the new tests fail. A change in Eleventy itself would be the better long-term fix.

DONE
