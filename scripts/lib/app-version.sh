#!/usr/bin/env bash
# ============================================================
# ZenBill APP version rules (see CLAUDE.md「App 版號規則」)
# ============================================================
# Source this file; it defines functions only (no side effects).
#
# Bump level comes from the Conventional Commits that went into the
# release (app/ repo + root packages/shared):
#   - `type!:` subject or `BREAKING CHANGE:` footer  -> major (X.0.0)
#   - any `feat:` / `feat(scope):`                    -> minor (x.Y.0)
#   - anything else (fix, refactor, chore, ...)       -> patch (x.y.Z)
# ZENBILL_RELEASE_BUMP=major|minor|patch overrides the inferred level
# (handled by the caller, build-apk.sh).
#
# versionCode:
#   - legacy line 1.0.x (released up to v1.0.83): 1*10000 + 0*100 + patch
#   - everything else: MAJOR*1_000_000 + MINOR*1_000 + PATCH
# The 1.0.x line is frozen: any bump from 1.0.x goes to at least 1.1.0, so
# the legacy formula never reaches its 1.0.100 == 1.1.0 collision.
#
# New release tags are annotated with "app_git_sha: <sha>" so the next
# release knows which app/ commits it adds. Older (lightweight) tags fall
# back to "app commits since the tag's date".
# ============================================================

# Print the Android versionCode for MAJOR MINOR PATCH.
app_version_code() {
    local major="$1" minor="$2" patch="$3"
    if [[ "${major}" -eq 1 && "${minor}" -eq 0 ]]; then
        if [[ "${patch}" -gt 99 ]]; then
            echo "app_version_code: 1.0.${patch} is past the frozen legacy line (max 1.0.99)" >&2
            return 1
        fi
        echo $(( major * 10000 + minor * 100 + patch ))
        return 0
    fi
    if [[ "${minor}" -gt 999 || "${patch}" -gt 999 ]]; then
        echo "app_version_code: ${major}.${minor}.${patch}: minor and patch must be <= 999" >&2
        return 1
    fi
    echo $(( major * 1000000 + minor * 1000 + patch ))
}

# Read NUL-terminated commit messages (subject + body) on stdin and print
# the bump level they call for: major, minor or patch.
app_version_classify() {
    local msg subject level="patch"
    local breaking=$'\n''BREAKING[ -]CHANGE:'
    while IFS= read -r -d '' msg; do
        subject="${msg%%$'\n'*}"
        if [[ "${subject}" =~ ^[a-zA-Z]+(\([^\)]*\))?!: ]] \
            || [[ $'\n'"${msg}" =~ ${breaking} ]]; then
            echo "major"
            return 0
        fi
        if [[ "${subject}" =~ ^feat(\([^\)]*\))?: ]]; then
            level="minor"
        fi
    done
    echo "${level}"
}

# Print the next version after MAJOR MINOR PATCH for LEVEL (major|minor|patch).
app_version_next() {
    local major="$1" minor="$2" patch="$3" level="$4"
    case "${level}" in
        major) major=$(( major + 1 )); minor=0; patch=0 ;;
        minor) minor=$(( minor + 1 )); patch=0 ;;
        patch)
            if [[ "${major}" -eq 1 && "${minor}" -eq 0 ]]; then
                minor=1; patch=0   # leave the frozen legacy line
            else
                patch=$(( patch + 1 ))
            fi
            ;;
        *)
            echo "app_version_next: unknown level '${level}' (major|minor|patch)" >&2
            return 1
            ;;
    esac
    echo "${major}.${minor}.${patch}"
}

# Print the app/ commit SHA recorded in an annotated release tag, or nothing.
#   app_version_tag_app_sha <root_dir> <tag>
app_version_tag_app_sha() {
    local root="$1" tag="$2"
    git -C "${root}" tag -l --format='%(contents)' "${tag}" 2>/dev/null \
        | sed -n 's/^app_git_sha: *\([0-9a-f]\{7,40\}\) *$/\1/p' | head -n 1
}

# Print, NUL-terminated, the full messages of the commits a release built
# from the current trees would add since <last_tag>: app/ repo commits plus
# root commits touching packages/shared. Merge commits are skipped.
#   app_version_commits <root_dir> <last_tag>
app_version_commits() {
    local root="$1" tag="$2"
    [[ -n "${tag}" ]] || return 0

    local base since
    base="$(app_version_tag_app_sha "${root}" "${tag}")"
    if [[ -d "${root}/app" ]]; then
        if [[ -n "${base}" ]] && git -C "${root}/app" cat-file -e "${base}^{commit}" 2>/dev/null; then
            git -C "${root}/app" log -z --no-merges --format='%B' "${base}..HEAD"
        else
            since="$(git -C "${root}" log -1 --format='%cI' "${tag}" 2>/dev/null)"
            if [[ -n "${since}" ]]; then
                git -C "${root}/app" log -z --no-merges --format='%B' --since="${since}" HEAD
            fi
        fi
    fi
    git -C "${root}" log -z --no-merges --format='%B' "${tag}..HEAD" -- packages/shared
}

# Read NUL-terminated commit messages on stdin and print release notes
# (Markdown, zh-TW): 新功能 from feat, 修正 from fix; other types are left out.
app_version_release_notes() {
    local msg subject text feats="" fixes=""
    while IFS= read -r -d '' msg; do
        subject="${msg%%$'\n'*}"
        if [[ "${subject}" =~ ^([a-zA-Z]+)(\([^\)]*\))?!?:[[:space:]]*(.*)$ ]]; then
            text="${BASH_REMATCH[3]}"
            [[ -n "${text}" ]] || continue
            case "${BASH_REMATCH[1]}" in
                feat) [[ $'\n'"${feats}" == *$'\n'"- ${text}"$'\n'* ]] || feats+="- ${text}"$'\n' ;;
                fix)  [[ $'\n'"${fixes}" == *$'\n'"- ${text}"$'\n'* ]] || fixes+="- ${text}"$'\n' ;;
            esac
        fi
    done

    if [[ -z "${feats}" && -z "${fixes}" ]]; then
        echo "內部調整與穩定性改善。"
        return 0
    fi
    if [[ -n "${feats}" ]]; then
        printf '## 新功能\n\n%s' "${feats}"
        [[ -z "${fixes}" ]] || printf '\n'
    fi
    if [[ -n "${fixes}" ]]; then
        printf '## 修正\n\n%s' "${fixes}"
    fi
}
