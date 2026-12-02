# Contributing to Panda Tasker

See [AGENTS.md](AGENTS.md) for development checks, the PostgreSQL test database, and backend and frontend conventions.

## Contribution terms

By submitting a contribution, you confirm that you have the right to submit it
under these terms. You license your contribution to Luca Mattivi, the licensor,
under the [MIT License](https://opensource.org/license/mit), in addition to the
[project license](LICENSE), so it can also be included in commercial licenses.

## Releases

Choose a release commit on `main` and run `gh release create vX.Y.Z --generate-notes`.
If the tag does not exist, the command tags the tip of the default branch. For
an earlier commit on `main`, add `--target <commit-sha>`. The tag push runs CI
and checks that the commit is reachable from `origin/main`. After CI passes,
the workflow publishes `X.Y.Z`, `X.Y`, and `latest` images for Linux amd64 and
arm64. If you push the tag yourself, the workflow creates the GitHub release
with generated notes after publishing the images.

The `main` and `main-<sha8>` image tags are for development builds.
