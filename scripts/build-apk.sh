#!/usr/bin/env bash
# shellcheck source-path=SCRIPTDIR
set -euo pipefail

# ============================================================
# ZenBill APK Build Script (Local Gradle Build)
# ============================================================
# Builds Android APK locally using Gradle and uploads to
# GitHub Release.
#
# Usage:
#   ./scripts/build-apk.sh              # Production build
#   ./scripts/build-apk.sh --preview    # Preview/staging build
# ============================================================

# Parse arguments
BUILD_VARIANT="production"
for arg in "$@"; do
    case "$arg" in
        --preview) BUILD_VARIANT="preview" ;;
    esac
done

# Ensure ANDROID_HOME is set (git hooks may have minimal env)
export ANDROID_HOME="${ANDROID_HOME:-${HOME}/Library/Android/sdk}"
export PATH="${ANDROID_HOME}/platform-tools:${ANDROID_HOME}/emulator:${PATH}"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
APP_DIR="${PROJECT_DIR}/app"
LOG_FILE="${PROJECT_DIR}/deploy.log"
REPO="BIBIOTA/zenbill-index"

if [[ "${BUILD_VARIANT}" == "preview" ]]; then
    if [[ -z "${ZENBILL_PREVIEW_API_URL:-}" ]]; then
        echo "ERROR: ZENBILL_PREVIEW_API_URL is not set. Add it to your ~/.zshrc" >&2
        exit 1
    fi
    API_URL="${ZENBILL_PREVIEW_API_URL}"
    # Web URL for shareable links (e.g. shared-ledger invites); optional for preview
    WEB_URL="${ZENBILL_PREVIEW_WEB_URL:-}"
    if [[ -z "${WEB_URL}" ]]; then
        echo "WARNING: ZENBILL_PREVIEW_WEB_URL is not set. Invite links in this build will not open." >&2
    fi
    export APP_VARIANT="preview"
else
    API_URL="https://zenapi.bibiota.com/api/v1"
    WEB_URL="https://zenbill.bibiota.com"
fi

log() {
    local msg="[$(date '+%Y-%m-%d %H:%M:%S')] [build-apk] $1"
    echo "$msg"
    echo "$msg" >> "${LOG_FILE}"
}

cleanup() {
    log "Cleanup complete."
}

# ============================================================
# Phase 1: Pre-flight checks
# ============================================================

log "=== Starting local APK build (${BUILD_VARIANT}) ==="
log "Git SHA: $(git -C "${PROJECT_DIR}" rev-parse --short HEAD 2>/dev/null || echo 'unknown')"

# ANDROID_HOME check with fallback
if [[ -z "${ANDROID_HOME:-}" ]]; then
    if [[ -d "${HOME}/Library/Android/sdk" ]]; then
        export ANDROID_HOME="${HOME}/Library/Android/sdk"
        log "ANDROID_HOME not set, using fallback: ${ANDROID_HOME}"
    else
        log "ERROR: ANDROID_HOME is not set and ~/Library/Android/sdk not found."
        exit 1
    fi
fi
log "ANDROID_HOME: ${ANDROID_HOME}"

# gh CLI check
if ! command -v gh &>/dev/null; then
    log "ERROR: gh CLI not found. Install with: brew install gh"
    exit 1
fi

# gh auth check
if ! gh auth status &>/dev/null; then
    log "ERROR: gh CLI not authenticated. Run: gh auth login"
    exit 1
fi
log "Pre-flight checks passed."

# ============================================================
# Phase 1.5: Skip if app content unchanged (production only)
# ============================================================
# design.md D2/D7: compare the app content hash with the latest
# recorded release BEFORE creating a tag. Lookup failure ⇒ build.

APP_CONTENT_HASH=""
if [[ "${BUILD_VARIANT}" != "preview" ]]; then
    # shellcheck source=lib/app-content-hash.sh
    source "${SCRIPT_DIR}/lib/app-content-hash.sh"
    # shellcheck source=lib/release-webhook.sh
    source "${SCRIPT_DIR}/lib/release-webhook.sh"
    if APP_CONTENT_HASH="$(app_content_hash "${PROJECT_DIR}")"; then
        log "App content hash: ${APP_CONTENT_HASH}"
        if ! release_should_build "${APP_CONTENT_HASH}"; then
            log "app unchanged (hash ${APP_CONTENT_HASH}), skipping APK build"
            exit 0
        fi
    else
        APP_CONTENT_HASH=""
        log "WARN: failed to compute app content hash; building anyway."
    fi
fi

# ============================================================
# Phase 2: Determine version
# ============================================================

cd "${PROJECT_DIR}"

# Rules: CLAUDE.md「App 版號規則」. The bump level comes from the
# Conventional Commits since the last release; ZENBILL_RELEASE_BUMP
# (major|minor|patch) overrides it, e.g. `ZENBILL_RELEASE_BUMP=minor git push`.
# shellcheck source=lib/app-version.sh
source "${SCRIPT_DIR}/lib/app-version.sh"

LATEST_TAG=$(git describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*' 2>/dev/null || true)
APP_GIT_SHA="$(git -C "${APP_DIR}" rev-parse HEAD 2>/dev/null || echo unknown)"
RELEASE_NOTES=""

if [[ -n "${LATEST_TAG}" ]]; then
    PREV_VERSION="${LATEST_TAG#v}"
    IFS='.' read -r V_MAJOR V_MINOR V_PATCH <<< "${PREV_VERSION}"

    BUMP_LEVEL="$(app_version_commits "${PROJECT_DIR}" "${LATEST_TAG}" | app_version_classify)" \
        || { log "WARN: could not read commits since ${LATEST_TAG}; assuming patch."; BUMP_LEVEL="patch"; }
    if [[ -n "${ZENBILL_RELEASE_BUMP:-}" ]]; then
        log "ZENBILL_RELEASE_BUMP=${ZENBILL_RELEASE_BUMP} overrides inferred level '${BUMP_LEVEL}'"
        BUMP_LEVEL="${ZENBILL_RELEASE_BUMP}"
    fi
    if ! NEXT_VERSION="$(app_version_next "${V_MAJOR}" "${V_MINOR}" "${V_PATCH}" "${BUMP_LEVEL}")"; then
        log "ERROR: cannot bump ${PREV_VERSION} with level '${BUMP_LEVEL}' (major|minor|patch)."
        exit 1
    fi
    IFS='.' read -r V_MAJOR V_MINOR V_PATCH <<< "${NEXT_VERSION}"
    # Never reuse an existing tag: step the patch until it is free.
    while git rev-parse -q --verify "refs/tags/v${V_MAJOR}.${V_MINOR}.${V_PATCH}" &>/dev/null; do
        log "Tag v${V_MAJOR}.${V_MINOR}.${V_PATCH} already exists, skipping..."
        V_PATCH=$(( V_PATCH + 1 ))
    done
    log "Previous tag: ${LATEST_TAG} → ${BUMP_LEVEL} bump to ${V_MAJOR}.${V_MINOR}.${V_PATCH}"

    RELEASE_NOTES="$(app_version_commits "${PROJECT_DIR}" "${LATEST_TAG}" | app_version_release_notes)" \
        || RELEASE_NOTES=""
else
    # Fallback: start from 1.1.0 (the 1.0.x line is frozen)
    V_MAJOR=1; V_MINOR=1; V_PATCH=0
    log "No git tag found. Starting at v1.1.0"
fi

VERSION="${V_MAJOR}.${V_MINOR}.${V_PATCH}"
if ! VERSION_CODE="$(app_version_code "${V_MAJOR}" "${V_MINOR}" "${V_PATCH}")"; then
    log "ERROR: no valid versionCode for ${VERSION}."
    exit 1
fi
NEW_TAG="v${VERSION}"

# The GitHub release is public: fall back to generic notes when the commit
# subjects trip the public-safety check (secrets, personal data, denylist).
if [[ -z "${RELEASE_NOTES}" ]] \
    || ! printf '%s\n' "${RELEASE_NOTES}" | "${SCRIPT_DIR}/check-public-safety.sh" --stdin >/dev/null 2>&1; then
    [[ -z "${RELEASE_NOTES}" ]] || log "WARN: release notes failed the public-safety check; using generic notes."
    RELEASE_NOTES="ZenBill ${VERSION}"
fi

# Create and push new tag (skip for preview builds). The tag records the
# app/ commit so the next release can list exactly the app commits it adds.
if [[ "${BUILD_VARIANT}" != "preview" ]]; then
    git tag -a "${NEW_TAG}" -m "ZenBill ${VERSION}" -m "app_git_sha: ${APP_GIT_SHA}"
    git push github "${NEW_TAG}"
    log "Created and pushed tag: ${NEW_TAG} (version: ${VERSION}, code: ${VERSION_CODE})"
else
    log "Preview build: skipping tag creation (version: ${VERSION}, code: ${VERSION_CODE})"
fi

if [[ "${BUILD_VARIANT}" == "preview" ]]; then
    APK_NAME="zenbill-dev-v${VERSION}.apk"
else
    APK_NAME="zenbill-v${VERSION}.apk"
fi
log "Will produce: ${APK_NAME}"

# ============================================================
# Phase 3: Set version via environment variables
# ============================================================

# Set trap for cleanup on exit
trap cleanup EXIT

cd "${APP_DIR}"

# app.config.ts reads ZENBILL_VERSION and ZENBILL_VERSION_CODE from env
export ZENBILL_VERSION="${VERSION}"
export ZENBILL_VERSION_CODE="${VERSION_CODE}"
log "Version set via env: ZENBILL_VERSION=${VERSION}, ZENBILL_VERSION_CODE=${VERSION_CODE}"

# ============================================================
# Phase 4: Expo prebuild
# ============================================================

log "Running expo prebuild (clean)..."
if EXPO_PUBLIC_API_BASE_URL="${API_URL}" EXPO_PUBLIC_WEB_URL="${WEB_URL}" ZENBILL_VERSION="${VERSION}" ZENBILL_VERSION_CODE="${VERSION_CODE}" npx expo prebuild --platform android --clean 2>&1 | tee -a "${LOG_FILE}"; then
    log "Expo prebuild completed."
else
    log "ERROR: Expo prebuild failed."
    exit 1
fi

# Downgrade Gradle wrapper to 8.13 (Gradle 9.x has foojay resolver compatibility issues)
GRADLE_PROPS="${APP_DIR}/android/gradle/wrapper/gradle-wrapper.properties"
sed -i '' 's|gradle-9\.[0-9]*\.[0-9]*-bin\.zip|gradle-8.13-bin.zip|' "${GRADLE_PROPS}"
log "Gradle wrapper set to 8.13"

# ============================================================
# Phase 5: Inject signing config into build.gradle
# ============================================================

GRADLE_FILE="${APP_DIR}/android/app/build.gradle"

if [[ ! -f "${GRADLE_FILE}" ]]; then
    log "ERROR: build.gradle not found at ${GRADLE_FILE}"
    exit 1
fi

log "Injecting signing config into build.gradle..."

GRADLE_FILE_ESC=$(echo "${GRADLE_FILE}" | sed 's/\//\\\//g')
node -e "
const fs = require('fs');
const gradlePath = '${GRADLE_FILE}';
let content = fs.readFileSync(gradlePath, 'utf8');

// 1. Add release signing config inside existing signingConfigs block
const releaseConfig = \`
        release {
            if (project.hasProperty('ZENBILL_RELEASE_STORE_FILE')) {
                storeFile file(project.property('ZENBILL_RELEASE_STORE_FILE'))
                storePassword project.property('ZENBILL_RELEASE_STORE_PASSWORD')
                keyAlias project.property('ZENBILL_RELEASE_KEY_ALIAS')
                keyPassword project.property('ZENBILL_RELEASE_KEY_PASSWORD')
            }
        }\`;

// Insert release config after the debug config closing brace inside signingConfigs
content = content.replace(
    /(signingConfigs\s*\{[\s\S]*?debug\s*\{[\s\S]*?\})/,
    '\$1' + releaseConfig
);

// 2. In buildTypes > release, replace signingConfig signingConfigs.debug with .release
// Match the release block inside buildTypes (after 'buildTypes {')
content = content.replace(
    /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
    '\$1signingConfig signingConfigs.release'
);

fs.writeFileSync(gradlePath, content);
console.log('Signing config injected successfully.');
"

log "Signing config injected."

# ============================================================
# Phase 6: Gradle build
# ============================================================

cd "${APP_DIR}/android"

log "Running Gradle assembleRelease..."
if EXPO_PUBLIC_API_BASE_URL="${API_URL}" EXPO_PUBLIC_WEB_URL="${WEB_URL}" ZENBILL_VERSION="${VERSION}" ZENBILL_VERSION_CODE="${VERSION_CODE}" ./gradlew assembleRelease 2>&1 | tee -a "${LOG_FILE}"; then
    log "Gradle build completed."
else
    log "ERROR: Gradle assembleRelease failed."
    exit 1
fi

# ============================================================
# Phase 7: Copy and rename APK
# ============================================================

APK_SOURCE="${APP_DIR}/android/app/build/outputs/apk/release/app-release.apk"

if [[ ! -f "${APK_SOURCE}" ]]; then
    log "ERROR: APK not found at ${APK_SOURCE}"
    exit 1
fi

APK_DEST="${PROJECT_DIR}/${APK_NAME}"
cp "${APK_SOURCE}" "${APK_DEST}"
log "APK copied to: ${APK_DEST}"

# ============================================================
# Phase 8: Upload to GitHub Release
# ============================================================

cd "${PROJECT_DIR}"

# For preview builds, attach to the latest existing release
# For production builds, create a new release with the new tag
if [[ "${BUILD_VARIANT}" == "preview" ]]; then
    LATEST_RELEASE_TAG=$(gh release list --repo "${REPO}" --limit 1 --json tagName --jq '.[0].tagName' 2>/dev/null || true)
    if [[ -z "${LATEST_RELEASE_TAG}" ]]; then
        log "ERROR: No existing release found to attach preview APK."
        log "APK available locally: ${APK_DEST}"
        exit 1
    fi

    log "Uploading ${APK_NAME} to latest release ${LATEST_RELEASE_TAG}..."
    if gh release upload "${LATEST_RELEASE_TAG}" "${APK_DEST}" --repo "${REPO}" --clobber 2>&1 | tee -a "${LOG_FILE}"; then
        log "Preview APK uploaded to release ${LATEST_RELEASE_TAG}."
    else
        log "ERROR: Failed to upload preview APK."
        exit 1
    fi

    DOWNLOAD_URL="https://github.com/${REPO}/releases/download/${LATEST_RELEASE_TAG}/${APK_NAME}"

    rm -f "${APK_DEST}"
    log "Cleaned up ${APK_DEST}"

    log "=== Preview APK build and upload complete ==="
    log "Version: ${VERSION}"
    log "Release: https://github.com/${REPO}/releases/tag/${LATEST_RELEASE_TAG}"
    log "Download: ${DOWNLOAD_URL}"
else
    log "Uploading ${APK_NAME} to GitHub Release ${NEW_TAG}..."

    if gh release view "${NEW_TAG}" --repo "${REPO}" &>/dev/null; then
        log "Release ${NEW_TAG} exists. Uploading APK with --clobber..."
        if gh release upload "${NEW_TAG}" "${APK_DEST}" --repo "${REPO}" --clobber 2>&1 | tee -a "${LOG_FILE}"; then
            log "APK uploaded to existing release ${NEW_TAG}."
        else
            log "ERROR: Failed to upload APK to release."
            exit 1
        fi
    else
        log "Creating new release ${NEW_TAG}..."
        if gh release create "${NEW_TAG}" "${APK_DEST}" \
            --repo "${REPO}" \
            --title "ZenBill ${NEW_TAG}" \
            --notes "${RELEASE_NOTES}" \
            2>&1 | tee -a "${LOG_FILE}"; then
            log "Release ${NEW_TAG} created with APK."
        else
            log "ERROR: Failed to create release."
            exit 1
        fi
    fi

    # ============================================================
    # Phase 9: Notify backend (record release + push to users)
    # ============================================================
    # Failure here never fails the build: the release is already public.
    # Re-send later with: scripts/notify-release.sh ${NEW_TAG}

    APK_URL="https://github.com/${REPO}/releases/download/${NEW_TAG}/${APK_NAME}"
    APK_SHA256="$(shasum -a 256 < "${APK_DEST}" || true)"
    APK_SHA256="${APK_SHA256%% *}"
    log "APK sha256: ${APK_SHA256}"

    if [[ -z "${APP_CONTENT_HASH}" ]]; then
        APP_CONTENT_HASH="$(app_content_hash "${PROJECT_DIR}" 2>/dev/null || true)"
    fi

    if [[ -z "${APP_CONTENT_HASH}" ]]; then
        log "ERROR: no app content hash; release webhook not sent. Retry with: scripts/notify-release.sh ${NEW_TAG}"
    else
        rc=0
        release_notify "${VERSION}" "${VERSION_CODE}" "${APK_URL}" "${APK_SHA256}" \
            "${APP_CONTENT_HASH}" "${APP_GIT_SHA}" || rc=$?
        if [[ "${rc}" -eq 1 ]]; then
            log "ERROR: release webhook failed for ${NEW_TAG}. Retry with: scripts/notify-release.sh ${NEW_TAG}"
        fi
    fi

    rm -f "${APK_DEST}"
    log "Cleaned up ${APK_DEST}"

    log "=== APK build and upload complete ==="
    log "Version: ${VERSION}"
    log "Tag: ${NEW_TAG}"
    log "Release: https://github.com/${REPO}/releases/tag/${NEW_TAG}"
fi
