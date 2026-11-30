#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:-1.2026.10}"
if [[ ! "${VERSION}" =~ ^[0-9A-Za-z._-]+$ ]]; then
  echo "Error: invalid version format: ${VERSION}" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_DIR="${REPO_ROOT}/assets/javascripts/vendor/plantuml"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

echo "Fetching @plantuml/core@${VERSION}..."
(
  cd "${TMP_DIR}"
  npm pack "@plantuml/core@${VERSION}" --silent
  tar -xzf plantuml-core-*.tgz
)

PKG_DIR="${TMP_DIR}/package"

if [[ ! -f "${PKG_DIR}/plantuml.js" || ! -f "${PKG_DIR}/viz-global.js" ]]; then
  echo "Error: expected plantuml.js and viz-global.js in @plantuml/core@${VERSION}" >&2
  exit 1
fi

mkdir -p "${TARGET_DIR}"
rm -f "${TARGET_DIR}"/*.js "${TARGET_DIR}/LICENSE" "${TARGET_DIR}/LICENSE.txt" "${TARGET_DIR}/VERSION"

# Required TeaVM + Viz.js runtime files
cp "${PKG_DIR}/plantuml.js" "${TARGET_DIR}/plantuml.js"
cp "${PKG_DIR}/viz-global.js" "${TARGET_DIR}/viz-global.js"

# Optional companion files (bundled if present)
for optional_file in themes.js emoji.js openiconic.js LICENSE LICENSE.txt; do
  if [[ -f "${PKG_DIR}/${optional_file}" ]]; then
    cp "${PKG_DIR}/${optional_file}" "${TARGET_DIR}/${optional_file}"
  fi
done

echo "${VERSION}" > "${TARGET_DIR}/VERSION"

echo "Updated ${TARGET_DIR} from @plantuml/core@${VERSION}:"
ls -lh "${TARGET_DIR}"
