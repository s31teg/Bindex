#!/bin/sh
# The pixel guard of the picture engine: no existing part picture changes by a
# pixel unless the picture version is raised. The one way to run it, for the
# workflow (.github/workflows/pictures.yml) and for a person:
#
#     sh scripts/check-pictures.sh <base commit>
#
# It makes a clean copy of the base commit in a temporary folder outside the
# repository, puts THIS tree's test and its helpers into that copy (so the base
# is drawn by the base's engine but recorded by the present test, also when the
# base has only an older test), writes the base's record there, then checks
# this tree (the working tree, as it is, uncommitted changes included) against
# it, on the same machine with the same Node and the same packages. It draws a
# fixed set of sample pictures that covers every built-in type
# (test/picture-baseline.test.ts), twice, in a minute or two each: for each
# picture the raw pixels and the WebP file the engine would store. The copy and
# the record are removed when it ends, also when it fails.
#
# Both trees are drawn with the present sample list, so a sample added to the
# test is compared at once with the picture the base's engine draws for it. New
# and removed samples are listed only when a record written from another sample
# list is checked (a record from an older commit of the test, and later, when
# samples come from a parts folder).
#
# The rule (test/helpers/picture-record.ts): a picture whose pixels or encoded
# file differ from the base's passes only when PICTURE_VERSION
# (src/lib/part-picture/url.ts) is higher than the base's. With the same version
# it fails and names the samples that moved, and says for each whether its
# pixels moved or only its encoding. A sample only in this tree, or only in the
# base, is listed and fails nothing.
#
# The base is a commit, or any name git resolves to one. A name that is no
# commit here is a mistake (a typo, a branch that was not fetched, a commit a
# force-push lost), and the script fails with exit 2 and says so; it never
# passes for want of a base. The one exception is forty zeros, which GitHub
# gives as the commit before a branch's first push: there is nothing to compare
# with, so it says so and passes. After a force-push to main the commit before
# it may be gone: run the script by hand against the right base.
#
# Exit status: 0 the check passed, or the base is forty zeros (it says so);
# 1 the pictures moved without a higher version, or a drawing failed; 2 the
# script was not called or set up properly, or the base is no commit here.
# Needs git, tar and a tree where `npm ci` has run. Reads no secret and makes no
# network request, except `npm ci` when the base's package-lock.json differs
# from this tree's (then the base's own packages are installed in the copy, and
# the base is drawn with the runner installed there).
#
# test/check-pictures-script.test.ts runs it with a stub in place of vitest.

set -u

# The files of this tree that the guard is made of; they replace the base's.
GUARD_FILES="test/picture-baseline.test.ts test/helpers/picture-record.ts test/helpers/picture-samples.ts"

usage() {
  echo "Usage: sh scripts/check-pictures.sh <base commit>" >&2
  echo "Checks that no picture of this tree differs from the one the base commit draws, unless PICTURE_VERSION is higher." >&2
  exit 2
}

[ $# -eq 1 ] || usage
BASE=$1
case "$BASE" in
  '' | -*) usage ;;
esac

REPO=$(git rev-parse --show-toplevel 2>/dev/null) || {
  echo "This is not a git repository, so there is no base commit to compare with." >&2
  exit 2
}
cd "$REPO" || exit 2

# GitHub's name for "no commit before this one": a branch's first push.
if [ "$BASE" = "0000000000000000000000000000000000000000" ]; then
  echo "There is no commit before this push (a branch's first push has none), so there is nothing to compare the pictures with. The pictures check passes without comparing."
  exit 0
fi
BASE_SHA=$(git rev-parse --verify --quiet "${BASE}^{commit}" 2>/dev/null) || {
  echo "There is no commit \"$BASE\" in this repository, so the pictures cannot be compared with it. Fetch it (the branch or the history it is on), or check the name; after a force-push the commit before it may be gone, and then run this script by hand against the right base. The pictures check did not run." >&2
  exit 2
}

if [ ! -d "$REPO/node_modules" ]; then
  echo "There is no node_modules folder: run npm ci first." >&2
  exit 2
fi
VITEST="$REPO/node_modules/.bin/vitest"
if [ ! -e "$VITEST" ]; then
  echo "node_modules has no vitest: run npm ci first." >&2
  exit 2
fi
for file in $GUARD_FILES; do
  if [ ! -f "$REPO/$file" ]; then
    echo "This tree has no $file." >&2
    exit 2
  fi
done

WORK=$(mktemp -d "${TMPDIR:-/tmp}/bindex-pictures.XXXXXX") || {
  echo "Could not make a temporary folder." >&2
  exit 2
}
cleanup() {
  [ -n "${WORK:-}" ] && [ -d "$WORK" ] && rm -rf "$WORK"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' HUP TERM

# The test refuses a record inside the repository; so does this.
REAL_REPO=$(pwd -P)
REAL_WORK=$(cd "$WORK" && pwd -P)
case "$REAL_WORK/" in
  "$REAL_REPO"/*)
    echo "The temporary folder $WORK is inside the repository; set TMPDIR to a folder outside it." >&2
    exit 2
    ;;
esac

COPY="$WORK/base"
RECORD="$WORK/base-record.txt"
mkdir "$COPY" || exit 2

HEAD_NAME=$(git rev-parse --short HEAD 2>/dev/null || echo "?")
if [ -n "$(git status --porcelain 2>/dev/null)" ]; then
  HEAD_NAME="$HEAD_NAME plus the changes in the working tree"
fi
echo "Checking that no picture differs from the base $(git rev-parse --short "$BASE_SHA") in this tree ($HEAD_NAME)."

# A clean copy of the base commit: its files and nothing of this working tree.
git archive "$BASE_SHA" | tar -x -C "$COPY" || {
  echo "Could not make a copy of the base commit." >&2
  exit 2
}

# This tree's guard replaces the base's, so that the base is recorded by the present test.
for file in $GUARD_FILES; do
  mkdir -p "$COPY/$(dirname "$file")" && cp "$REPO/$file" "$COPY/$file" || {
    echo "Could not copy $file into the base's copy." >&2
    exit 2
  }
done

# The packages: this tree's when the base asks for the same ones, else the base's own.
# The base is drawn with this tree's runner when the packages are this tree's.
BASE_VITEST="$VITEST"
if [ -f "$COPY/package-lock.json" ] && cmp -s "$REPO/package-lock.json" "$COPY/package-lock.json"; then
  ln -s "$REPO/node_modules" "$COPY/node_modules" || exit 2
else
  echo "The base's package-lock.json differs from this tree's: installing the base's packages in the copy (npm ci)."
  (cd "$COPY" && npm ci --no-audit --no-fund) || {
    echo "npm ci failed in the copy of the base." >&2
    exit 1
  }
  # The base is drawn with the runner of the packages just installed in the copy.
  BASE_VITEST="$COPY/node_modules/.bin/vitest"
  if [ ! -e "$BASE_VITEST" ]; then
    echo "The base's packages have no vitest in the copy (node_modules/.bin/vitest)." >&2
    exit 1
  fi
fi

# No database is needed, and none may be touched (the test setup would migrate one).
run_guard() {
  env -u TEST_DATABASE_URL -u DATABASE_URL PICTURE_BASELINE="$2" \
    "$1" run test/picture-baseline.test.ts --disableConsoleIntercept
}

echo
echo "Drawing the pictures of the base commit..."
START_BASE=$(date +%s)
(cd "$COPY" && run_guard "$BASE_VITEST" "write:$RECORD") || {
  echo
  echo "FAILED: the base commit's pictures could not be drawn with this tree's test (see above)." >&2
  exit 1
}
END_BASE=$(date +%s)

echo
echo "Drawing the pictures of this tree and comparing them with the base's..."
START_HEAD=$(date +%s)
if run_guard "$VITEST" "check:$RECORD"; then
  RESULT=0
else
  RESULT=1
fi
END_HEAD=$(date +%s)

echo
echo "Drawing took $((END_BASE - START_BASE)) s for the base and $((END_HEAD - START_HEAD)) s for this tree (each with the test runner's start-up)."
if [ "$RESULT" -eq 0 ]; then
  echo "The pictures check passed."
else
  echo "FAILED: the pictures check did not pass (see above)." >&2
fi
exit "$RESULT"
