#!/bin/sh
# Prepares a Forty release: bumps the version and creates the vX.Y.Z tag.
# It never pushes. Pushing the tag (git push --follow-tags) starts the GitHub build.
set -eu

VERSION="${1:-}"
if ! printf '%s' "$VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "Usage : npm run release -- 0.2.0" >&2
  exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "Le dépôt a des changements non enregistrés." >&2
  exit 1
fi
if ! git symbolic-ref -q HEAD >/dev/null; then
  echo "Place-toi sur une branche avant de publier." >&2
  exit 1
fi
NOTES="docs/release-notes/$VERSION.md"
if [ ! -f "$NOTES" ]; then
  echo "Notes de version manquantes : $NOTES" >&2
  exit 1
fi

npm version "$VERSION" -m "release: v%s"
echo
echo "Version v$VERSION prête. Pour la publier sur GitHub :"
echo "  git push --follow-tags"
