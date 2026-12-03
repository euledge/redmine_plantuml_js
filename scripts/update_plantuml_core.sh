#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_DIR="${REPO_ROOT}/assets/javascripts/vendor/plantuml"
VERSION_FILE="${TARGET_DIR}/VERSION"

if [[ -z "${VERSION}" ]]; then
  if [[ -f "${VERSION_FILE}" ]]; then
    VERSION="$(tr -d '[:space:]' < "${VERSION_FILE}")"
  else
    VERSION="1.2026.10"
  fi
fi

if [[ ! "${VERSION}" =~ ^[0-9A-Za-z._-]+$ ]]; then
  echo "Error: invalid version format: ${VERSION}" >&2
  exit 1
fi

OLD_VERSION=""
if [[ -f "${VERSION_FILE}" ]]; then
  OLD_VERSION="$(tr -d '[:space:]' < "${VERSION_FILE}")"
fi

# Verify package license and expected SHA-512 integrity before unpacking
PKG_LICENSE="$(npm view "@plantuml/core@${VERSION}" license | tr -d '[:space:]')"
if [[ "${PKG_LICENSE}" != "MIT" ]]; then
  echo "Error: unexpected license '${PKG_LICENSE}' for @plantuml/core@${VERSION} (expected MIT)" >&2
  exit 1
fi

EXPECTED_INTEGRITY="$(npm view "@plantuml/core@${VERSION}" dist.integrity | tr -d '[:space:]')"
if [[ ! "${EXPECTED_INTEGRITY}" =~ ^sha512-[A-Za-z0-9+/=]+$ ]]; then
  echo "Error: missing or invalid dist.integrity for @plantuml/core@${VERSION}: '${EXPECTED_INTEGRITY}'" >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

echo "Fetching @plantuml/core@${VERSION} (license=${PKG_LICENSE})..."
(
  cd "${TMP_DIR}"
  TGZ_FILE="$(npm pack "@plantuml/core@${VERSION}" --silent | tail -n 1)"
  if [[ ! -f "${TGZ_FILE}" ]]; then
    echo "Error: tarball not found after npm pack" >&2
    exit 1
  fi

  ACTUAL_HASH="$(openssl dgst -sha512 -binary "${TGZ_FILE}" | openssl base64 -A)"
  ACTUAL_INTEGRITY="sha512-${ACTUAL_HASH}"
  if [[ "${ACTUAL_INTEGRITY}" != "${EXPECTED_INTEGRITY}" ]]; then
    echo "Error: integrity mismatch for ${TGZ_FILE}" >&2
    echo "  expected: ${EXPECTED_INTEGRITY}" >&2
    echo "  actual:   ${ACTUAL_INTEGRITY}" >&2
    exit 1
  fi
  echo "Verified tarball integrity: ${ACTUAL_INTEGRITY}"

  tar -xzf "${TGZ_FILE}"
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

echo "${VERSION}" > "${VERSION_FILE}"

# Sync version references in documentation when upgrading from a previous version
if [[ -n "${OLD_VERSION}" && "${OLD_VERSION}" != "${VERSION}" ]]; then
  NEW_VER="${VERSION}" OLD_VER="${OLD_VERSION}" REPO_ROOT="${REPO_ROOT}" python3 - <<'PY'
import os
from pathlib import Path

repo_root = Path(os.environ["REPO_ROOT"])
old_ver = os.environ["OLD_VER"]
new_ver = os.environ["NEW_VER"]

for rel_path in ("README.md", "THIRD_PARTY_LICENSES.md"):
    path = repo_root / rel_path
    if path.is_file():
        content = path.read_text(encoding="utf-8")
        updated = content.replace(old_ver, new_ver)
        if updated != content:
            path.write_text(updated, encoding="utf-8")
            print(f"Updated version references in {rel_path}: {old_ver} -> {new_ver}")
PY
fi

echo "Updated ${TARGET_DIR} from @plantuml/core@${VERSION}:"
ls -lh "${TARGET_DIR}"
