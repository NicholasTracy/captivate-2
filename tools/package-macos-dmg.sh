#!/usr/bin/env bash
# Build the arm64 and x64 macOS DMGs.
#
# electron-builder's dmgbuild can fail after the image is written when hdiutil
# cannot eject the temporary disk ("Resource busy"). Retry only that detach
# failure. Before each attempt, detach leftover Captivate mounts and delete the
# partial DMG for that architecture. Any other packaging error exits immediately.
# The step still fails after the last attempt.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "tools/package-macos-dmg.sh must run on macOS" >&2
  exit 1
fi

OUTPUT="${CAPTIVATE_EBUILDER_OUTPUT:-release/build}"
ATTEMPTS="${CAPTIVATE_MAC_DMG_ATTEMPTS:-4}"
if ! [[ "$ATTEMPTS" =~ ^[1-9][0-9]*$ ]]; then
  echo "CAPTIVATE_MAC_DMG_ATTEMPTS must be a positive integer, got: ${ATTEMPTS}" >&2
  exit 1
fi

VERSION="$(node -p "require('./release/app/package.json').version")"
if [[ -z "$VERSION" || "$VERSION" == "undefined" ]]; then
  echo "Could not read the app version from release/app/package.json" >&2
  exit 1
fi

log() {
  echo "[captivate] $*"
}

# Detach disk images left mounted by a previous DMG attempt. Only images whose
# path is inside the installer output directory, or whose volume is a Captivate
# volume, are touched.
detach_leftover_mounts() {
  local info image="" dev="" mount="" line related
  info="$(hdiutil info 2>/dev/null || true)"
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" =~ ^image-path[[:space:]]*:[[:space:]]*(.*)$ ]]; then
      image="${BASH_REMATCH[1]}"
      continue
    fi
    if [[ "$line" == "================================================" ]]; then
      image=""
      continue
    fi
    if [[ "$line" =~ ^/dev/(disk[0-9]+) ]]; then
      dev="/dev/${BASH_REMATCH[1]}"
      mount=""
      if [[ "$line" =~ (/Volumes/.+)$ ]]; then
        mount="${BASH_REMATCH[1]}"
      fi
      related=0
      if [[ -n "$image" && ( "$image" == "$OUTPUT"/* || "$image" == *"/${OUTPUT}/"* || "$image" == *Captivate* ) ]]; then
        related=1
      fi
      if [[ "$mount" == /Volumes/Captivate* ]]; then
        related=1
      fi
      if [[ "$related" -eq 1 ]]; then
        log "Detaching leftover mount ${dev}${mount:+ ($mount)} from ${image:-unknown image}"
        if ! hdiutil detach "$dev"; then
          log "Normal detach failed for ${dev}; trying a forced detach"
          hdiutil detach -force "$dev" || log "Could not detach ${dev} yet"
        fi
      fi
    fi
  done <<< "$info"
}

remove_partial_dmg() {
  local arch="$1"
  local dmg="${OUTPUT}/Captivate 2-${VERSION}-${arch}.dmg"
  local path
  shopt -s nullglob
  for path in "$dmg" "${dmg}.blockmap" "${OUTPUT}"/rw.*Captivate\ 2-${VERSION}-${arch}.dmg; do
    if [[ -e "$path" ]]; then
      log "Removing partial DMG artifact: ${path}"
      rm -f "$path"
    fi
  done
  shopt -u nullglob
}

is_busy_detach_failure() {
  local log_file="$1"
  grep -Eiq 'resource busy|unable to detach device cleanly|couldn.t eject|hdiutil:.*(detach|eject)' "$log_file"
}

build_arch() {
  local arch="$1"
  local attempt=1
  local status=0
  local log_file
  local dmg="${OUTPUT}/Captivate 2-${VERSION}-${arch}.dmg"

  while (( attempt <= ATTEMPTS )); do
    log "macOS ${arch} DMG attempt ${attempt}/${ATTEMPTS}"
    detach_leftover_mounts
    remove_partial_dmg "$arch"

    log_file="$(mktemp)"
    set +e
    npx electron-builder build --mac dmg --"${arch}" --publish never --config.directories.output="${OUTPUT}" 2>&1 | tee "$log_file"
    status=${PIPESTATUS[0]}
    set -e

    if [[ "$status" -eq 0 ]]; then
      if [[ ! -s "$dmg" ]]; then
        log "macOS ${arch} DMG attempt ${attempt}/${ATTEMPTS} exited 0 but ${dmg} is missing or empty"
        rm -f "$log_file"
        exit 1
      fi
      log "macOS ${arch} DMG attempt ${attempt}/${ATTEMPTS} succeeded: ${dmg}"
      rm -f "$log_file"
      return 0
    fi

    if ! is_busy_detach_failure "$log_file"; then
      log "macOS ${arch} DMG attempt ${attempt}/${ATTEMPTS} failed with a non-retryable error (exit ${status})"
      rm -f "$log_file"
      exit "$status"
    fi

    log "macOS ${arch} DMG attempt ${attempt}/${ATTEMPTS} hit a busy hdiutil detach (exit ${status})"
    rm -f "$log_file"

    if (( attempt == ATTEMPTS )); then
      log "macOS ${arch} DMG failed after ${ATTEMPTS} attempts"
      exit "$status"
    fi

    local delay=$(( attempt * 5 ))
    log "Waiting ${delay}s before the next macOS ${arch} DMG attempt"
    sleep "$delay"
    attempt=$(( attempt + 1 ))
  done
}

mkdir -p "$OUTPUT"
build_arch arm64
build_arch x64

app_arm="${OUTPUT}/mac-arm64/Captivate 2.app"
app_x64="${OUTPUT}/mac/Captivate 2.app"
if [[ -d "$app_arm" ]]; then
  codesign --verify --deep --strict "$app_arm"
fi
if [[ -d "$app_x64" ]]; then
  codesign --verify --deep --strict "$app_x64"
fi
if [[ ! -d "$app_arm" || ! -d "$app_x64" ]]; then
  echo "Expected both macOS app bundles after packaging:" >&2
  echo "  ${app_arm}" >&2
  echo "  ${app_x64}" >&2
  exit 1
fi

echo "macOS DMG artifacts:"
ls -la "${OUTPUT}/Captivate 2-${VERSION}-arm64.dmg" "${OUTPUT}/Captivate 2-${VERSION}-x64.dmg"
