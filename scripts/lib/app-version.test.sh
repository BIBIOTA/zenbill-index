#!/usr/bin/env bash
# shellcheck source-path=SCRIPTDIR
# Tests for scripts/lib/app-version.sh. Run: scripts/lib/app-version.test.sh
set -euo pipefail

# shellcheck source=app-version.sh
source "$(cd "$(dirname "$0")" && pwd)/app-version.sh"

fails=0
check() {
    local name="$1" want="$2" got="$3"
    if [[ "${got}" == "${want}" ]]; then
        echo "ok   ${name}"
    else
        echo "FAIL ${name}"
        echo "     want: $(printf '%q' "${want}")"
        echo "     got:  $(printf '%q' "${got}")"
        fails=$(( fails + 1 ))
    fi
}

# NUL-terminate each argument, like `git log -z --format=%B`.
msgs() { printf '%s\0' "$@"; }

# --- versionCode ---------------------------------------------------------
check "code legacy 1.0.83" "10083" "$(app_version_code 1 0 83)"
check "code 1.1.0 above every legacy code" "1001000" "$(app_version_code 1 1 0)"
check "code 2.13.7" "2013007" "$(app_version_code 2 13 7)"
check "code rejects 1.0.100" "err" "$(app_version_code 1 0 100 2>/dev/null || echo err)"
check "code rejects patch 1000" "err" "$(app_version_code 1 2 1000 2>/dev/null || echo err)"

# --- classify ------------------------------------------------------------
check "classify fix only" "patch" "$(msgs 'fix(app): a' 'refactor: b' 'chore: c' | app_version_classify)"
check "classify feat" "minor" "$(msgs 'fix(app): a' 'feat(rewards): b' | app_version_classify)"
check "classify feat no scope" "minor" "$(msgs 'feat: b' | app_version_classify)"
check "classify bang" "major" "$(msgs 'feat(app): a' 'refactor(api)!: drop v1' | app_version_classify)"
check "classify breaking footer" "major" "$(msgs $'fix: a\n\nBREAKING CHANGE: old app cannot log in' | app_version_classify)"
check "classify breaking text mid-line is not a footer" "patch" "$(msgs $'fix: a\n\nno BREAKING CHANGE: here' | app_version_classify)"
check "classify non-conventional" "patch" "$(msgs 'Merge branch x' '更新文件' | app_version_classify)"
check "classify 'feature' is not feat" "patch" "$(msgs 'feature: x' | app_version_classify)"
check "classify empty" "patch" "$(printf '' | app_version_classify)"

# --- next ----------------------------------------------------------------
check "next patch leaves legacy line" "1.1.0" "$(app_version_next 1 0 83 patch)"
check "next minor from legacy" "1.1.0" "$(app_version_next 1 0 83 minor)"
check "next major from legacy" "2.0.0" "$(app_version_next 1 0 83 major)"
check "next patch" "1.4.3" "$(app_version_next 1 4 2 patch)"
check "next minor" "1.5.0" "$(app_version_next 1 4 2 minor)"
check "next major" "2.0.0" "$(app_version_next 1 4 2 major)"
check "next bad level" "err" "$(app_version_next 1 4 2 huge 2>/dev/null || echo err)"

# --- release notes -------------------------------------------------------
check "notes feat + fix, dedupe, skip others" \
    $'## 新功能\n\n- 共同支出加圖片\n\n## 修正\n\n- 選字被打斷' \
    "$(msgs 'feat(app): 共同支出加圖片' 'fix: 選字被打斷' 'chore: bump deps' 'feat(web): 共同支出加圖片' $'fix(app)!: 選字被打斷\n\nbody' | app_version_release_notes)"
check "notes fix only" $'## 修正\n\n- a' "$(msgs 'fix: a' | app_version_release_notes)"
check "notes nothing user-facing" "內部調整與穩定性改善。" "$(msgs 'refactor: a' | app_version_release_notes)"

# --- commits from git ----------------------------------------------------
tmp="$(mktemp -d "${TMPDIR:-/tmp}/app-version-test.XXXXXX")"
trap 'rm -rf "${tmp}"' EXIT
g() { git -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false -c tag.gpgsign=false "$@"; }
mkdir -p "${tmp}/packages/shared" "${tmp}/app"
g -C "${tmp}" init -q
g -C "${tmp}/app" init -q
echo a > "${tmp}/app/a"; g -C "${tmp}/app" add a; g -C "${tmp}/app" commit -qm 'fix(app): before release'
app_base="$(git -C "${tmp}/app" rev-parse HEAD)"
echo r > "${tmp}/r"; g -C "${tmp}" add r; g -C "${tmp}" commit -qm 'chore: root'
g -C "${tmp}" tag -a v1.1.0 -m $'ZenBill 1.1.0\n\napp_git_sha: '"${app_base}"
echo b > "${tmp}/app/a"; g -C "${tmp}/app" commit -qam 'feat(app): after release'
echo s > "${tmp}/packages/shared/s"; g -C "${tmp}" add packages; g -C "${tmp}" commit -qm 'fix(shared): shared change'
echo r2 > "${tmp}/r"; g -C "${tmp}" commit -qam 'feat(web): web only, not in app'

check "tag app sha" "${app_base}" "$(app_version_tag_app_sha "${tmp}" v1.1.0)"
check "commits since tag" $'feat(app): after release\n|fix(shared): shared change\n|' \
    "$(app_version_commits "${tmp}" v1.1.0 | tr '\0' '|')"
check "level from repo" "minor" "$(app_version_commits "${tmp}" v1.1.0 | app_version_classify)"

echo
if [[ "${fails}" -gt 0 ]]; then
    echo "${fails} test(s) failed"
    exit 1
fi
echo "all passed"
