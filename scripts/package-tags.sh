#!/usr/bin/env bash
# Core Kit releases as git tags (D18). Each package is published as its own tag, <package>-v<version>, pointing at a
# commit whose root is that package's folder (git subtree split), so a platform installs it with
#   npm install "github:chadhowell11/SimplexCore#tenancy-v0.1.0"
# A tag is never moved: a changed package needs a new version in its package.json.
#   scripts/package-tags.sh --check   fail if a package changed since its tag without a version bump (CI, pull requests)
#   scripts/package-tags.sh --tag     make the missing tags locally
#   scripts/package-tags.sh --push    make the missing tags and push them (the release workflow, after a merge to main)
set -euo pipefail
mode="${1:---check}"
cd "$(git rev-parse --show-toplevel)"
git fetch --quiet --tags origin 2>/dev/null || true
status=0
for dir in packages/*/; do
  dir="${dir%/}"; pkg="$(basename "$dir")"
  [ -f "$dir/package.json" ] || continue
  version="$(node -p "require('./$dir/package.json').version")"
  name="$(node -p "require('./$dir/package.json').name")"
  [ "$name" = "@simplexit/$pkg" ] || { echo "error: $dir/package.json is named $name, expected @simplexit/$pkg"; status=1; continue; }
  tag="$pkg-v$version"
  split="$(git subtree split --quiet --prefix="$dir" HEAD)"
  if git rev-parse --quiet --verify "refs/tags/$tag" >/dev/null; then
    if [ "$(git rev-parse "$tag^{tree}")" != "$(git rev-parse "$split^{tree}")" ]; then
      echo "error: $pkg changed since $tag; raise the version in $dir/package.json"; status=1
    else
      echo "ok     $tag (unchanged)"
    fi
    continue
  fi
  if [ "$mode" = "--check" ]; then echo "new    $tag (tagged after merge)"; continue; fi
  git tag -a "$tag" -m "@simplexit/$pkg $version" "$split"
  echo "tagged $tag -> ${split:0:12}"
  if [ "$mode" = "--push" ]; then git push --quiet origin "refs/tags/$tag"; echo "pushed $tag"; fi
done
exit $status
