# Release Crystal GUI

**Pushing a new `v*` tag to `xtal-labs/xtal-gui` starts a real release.** The
[Release workflow](../.github/workflows/release.yml) publishes automatically
when all five builds and the checksum step succeed. There is no manual
approval step or **Run workflow** button. A push to `main` alone does nothing.

For a practice run, finish the local checks in step 2 and stop before pushing.
If you already have a failed run, [start with troubleshooting](#troubleshooting).

## 1. Confirm the repository and version

Use Bash, zsh, or Git Bash. Start in the local `crystal-gui/` directory
inside the [backend checkout](../README.md#required-layout). These are two
separate Git repositories. Run all commands below in the GUI repository.

```bash
git remote get-url origin
git status --short --branch
git fetch origin --tags
git tag --list 'v*' --sort=-version:refname | head
```

- Confirm that `origin` points to **xtal-labs/xtal-gui**. Stop if it points
  to `xtal-labs/xtal`, a fork, or an unexpected repository.
- Start with a clean working tree. Confirm which version to release with the
  maintainer and check [Releases](https://github.com/xtal-labs/xtal-gui/releases)
  for an existing draft. You need permission to push release tags. If you
  lack access, hand the merged commit and intended tag to a maintainer.
- Confirm that the backend changes you need are on the default branch of
  [xtal](https://github.com/xtal-labs/xtal). The workflow reads that branch
  when `prepare` runs. Local changes and unmerged backend branches stay out
  of the release. Leave `xtal = { path = ".." }` in the GUI manifest.

## 2. Prepare and test the GUI version

The examples use **1.0.0-rc.5**. Substitute the agreed unused version.
Use the same terminal for the commands below. Skip the edits and pull request
if the intended version and notes are already on `origin/main`.

```bash
VERSION=1.0.0-rc.5
git switch -c "release/v$VERSION" origin/main
npm version "$VERSION" --no-git-tag-version --ignore-scripts
```

1. Set `[package].version` in [Cargo.toml](../Cargo.toml) to the same value
   without a leading `v`. The npm command updates `package.json` and both
   version fields in `package-lock.json` without creating a Git tag.
2. Edit the [release notes template](../.github/RELEASE_TEMPLATE.md).
   Update the changes to test, compatibility notes and application version.
   For `1.0.0-rc.N`, the workflow sets the Windows MSI version to `0.99.N`
   (for example, `0.99.5`). Keep `{{VERSION}}`, `{{DATE}}` and
   `{{CHECKSUMS}}` intact. For a stable release, remove RC-specific wording.
3. Run these checks with the [local prerequisites](../README.md#prerequisites)
   installed. Stop and investigate any failure or unrelated change.

```bash
npm ci
npm run build
npm run build:mac-intel
cargo check
git diff --check
git diff -- Cargo.toml package.json package-lock.json .github/RELEASE_TEMPLATE.md
```

Submit the version changes for review. This branch push does not start a release.

```bash
git add Cargo.toml package.json package-lock.json .github/RELEASE_TEMPLATE.md
git commit -m "Prepare Crystal GUI $VERSION"
git push -u origin "release/v$VERSION"
```

Open a pull request into `main` and wait for it to merge.

## 3. Tag the reviewed GUI commit

If you opened a new terminal or skipped step 2, set `VERSION` again.
Fetch the merged commit, then inspect exactly what you are about to tag.

```bash
git fetch origin --tags
TAG="v${VERSION:?Set VERSION first}"
GUI_SHA=$(git rev-parse origin/main)
git log -1 --oneline "$GUI_SHA"
git show "$GUI_SHA:Cargo.toml" | grep '^version ='
git show "$GUI_SHA:package.json" | grep '"version"'
git ls-remote --tags origin "refs/tags/$TAG"
```

Confirm the commit matches the reviewed revision and both versions match
`$VERSION`. The last command must succeed with **no output**. If the tag
exists, stop. Never move a published tag or force-push to retry a release.

**The following push triggers automatic publication.** A tag such as
`v1.0.0-rc.5` creates a prerelease. A tag such as `v1.0.0` creates a stable
release. Push only the intended tag.

```bash
git tag -a "$TAG" "$GUI_SHA" -m "Crystal GUI $TAG" &&
  git push origin "refs/tags/$TAG"
```

## 4. Watch the run and verify the release

Open [Actions → Release](https://github.com/xtal-labs/xtal-gui/actions/workflows/release.yml)
and select the run for your tag.

- **prepare** checks version consistency and access to the private backend,
  records `Bundling xtal-labs/xtal @ <SHA>` in the run summary, then creates
  a draft. Save the run URL, GUI tag and backend SHA for the maintainer.
- **build** uses that same backend SHA for Windows x64, Linux x64, Linux
  ARM64, Intel Mac and Apple Silicon. Wait for all five jobs. The Intel Mac
  job also checks WebKit compatibility after uploading its build.
- **publish** adds `checksums.txt`, fills in the release notes and publishes.
  Open [Releases](https://github.com/xtal-labs/xtal-gui/releases). Check the
  tag, prerelease status, downloads for all five targets and checksum list.
  Confirm the notes contain no leftover `{{CHECKSUMS}}` marker.

## Troubleshooting

Keep the failed run and its logs. Share the run URL, tag, first failing step
and error with the maintainer. Never paste a token into chat, a Git URL,
a command, or a log.

| Symptom | What to check |
| --- | --- |
| No run appeared | Check the GUI remote and the exact remote tag with `git ls-remote --tags origin "refs/tags/$TAG"`. A local tag or branch push cannot trigger this workflow. |
| Version check failed | Compare the tag without `v` with the tagged Cargo version, npm version and both lockfile versions (`version` and `packages[""].version`). |
| `ORG_PAT is unavailable` | Ask a maintainer to check that the Actions secret is available to **xtal-gui**. |
| Backend checkout reports “Repository not found”, 403 or exit 128 | Inspect the first Git error. Ask the maintainer to check token expiration, organization approval and read access to **xtal**. Local Git access uses separate credentials. |
| Build or publish failed | Check the failing platform, draft and existing uploads first. If assets or `checksums.txt` already exist, ask the maintainer to review before retrying to avoid duplicate uploads. |

**When to retry.** If only the secret changed and `prepare` failed before
creating a draft, open the run and choose **Re-run jobs → Re-run failed jobs**.
Running `prepare` again can select a newer backend commit. A [GitHub
rerun](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)
keeps the original GUI commit and tag. If the fix changed code or workflow
YAML, merge it and release a new version. For example, `v1.0.0-rc.4`
predates the separate backend checkout. Retrying that tag cannot pick up
the fix. Deleting a run does not remove its tag or draft.

### Maintainer access checklist

The intern never needs the secret value. Check both sides of the connection.

- **GUI repository** — Make the `ORG_PAT` Actions secret available to
  `xtal-labs/xtal-gui`. For an [organization secret](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets),
  check the repository access policy. The workflow uses its own
  `GITHUB_TOKEN` with `contents: write` for GUI release assets and publication.
- **Backend repository** — The token owner must have access to
  `xtal-labs/xtal`. For a fine-grained PAT, select the `xtal-labs` owner,
  the `xtal` repository and [Contents read access](https://github.com/actions/checkout/blob/v6.0.2/README.md#recommended-permissions).
  Keep the token scoped to the private backend checkout.
