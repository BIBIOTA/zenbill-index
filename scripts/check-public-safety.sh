#!/usr/bin/env bash
# ============================================================
# Public-safety check for the zenbill-index repo (PUBLIC on GitHub)
# ============================================================
# Scans the lines a commit adds for secrets and personal data.
#
#   ./scripts/check-public-safety.sh            # check staged changes (pre-commit)
#   ./scripts/check-public-safety.sh --all      # check every tracked file
#   ./scripts/check-public-safety.sh --stdin    # check text on stdin (e.g. release notes)
#   ./scripts/check-public-safety.sh --install  # install as .git/hooks/pre-commit
#
# Two layers of patterns:
#   1. Generic patterns below (keys, tokens, phone numbers, card numbers, ...).
#   2. Personal strings in .public-safety-denylist (gitignored, one extended
#      regex per line, '#' comments). It holds the real values to keep out
#      (your phone, partner's name, hostnames...), so it must never be committed.
#
# Placeholders that pass: 09xxxxxxxx, 0912345678, A123456789 (and the bad-checksum
# A123456788), owner@example.com, Taiwanese banks' statement sender addresses,
# card numbers starting 1234/0000/0123. Images are not scanned: screenshots
# must show fake data.
# ============================================================
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
# Worktrees share the main checkout's gitignored denylist.
MAIN="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
DENYLIST="${ROOT}/.public-safety-denylist"
[[ -f "$DENYLIST" ]] || DENYLIST="${MAIN}/.public-safety-denylist"

if [[ "${1:-}" == "--install" ]]; then
    hook="$(git rev-parse --git-common-dir)/hooks/pre-commit"
    # Branches made before the script existed fall back to the main checkout's copy.
    cat > "$hook" <<'HOOK'
#!/usr/bin/env bash
script="$(git rev-parse --show-toplevel)/scripts/check-public-safety.sh"
[[ -x "$script" ]] || script="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/scripts/check-public-safety.sh"
exec "$script" "$@"
HOOK
    chmod +x "$hook"
    echo "installed: $hook"
    [[ -f "$DENYLIST" ]] || echo "note: create $DENYLIST with your personal strings (see header)"
    exit 0
fi

GENERIC='-----BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|sk-ant-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|xox[abpr]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|(PASSWORD|SECRET|TOKEN|API_KEY)[A-Z_]*[=:][ "'"'"']*[A-Za-z0-9+/_.-]{8,}|\b09[0-9]{8}\b|\b[A-Z][12][0-9]{8}\b|\b[0-9]{4}[ -][0-9]{4}[ -][0-9]{4}[ -][0-9]{4}\b|(^|[^0-9.])[0-9]{16}([^0-9]|$)|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'
ALLOW='09xxxxxxxx|0912345678|A12345678[89]|@[a-z0-9.]*\b(ctbcbank|megabank|taishinbank|cathaybk|taipeifubon|dbs|banksinopac|esunbank|ubot|hncb)\.com(\.tw)?\b|\b(1234|0000|0123)[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}\b|@(example\.(com|org)|anthropic\.com|zenbill\.(dev|local)|mail\.bibiota\.com|yourdomain\.com|email\.com|users\.noreply\.github\.com|[a-z.]*\.gov\.tw)\b|你的email@|(PASSWORD|SECRET|TOKEN|API_KEY)[A-Z_]*[=:][ "'"'"']*(<|\$|REDACTED|your|changeme|xxx|test|dummy|example)'
EXCLUDE='(^|/)pnpm-lock\.yaml$|\.(png|jpe?g|gif|webp|pdf|ico|apk|aab|keystore|jar|zip)$|^scripts/check-public-safety\.sh$'

# --stdin: read the text once; added_lines runs once per pattern layer.
STDIN_TEXT=""
if [[ "${1:-}" == "--stdin" ]]; then
    STDIN_TEXT="$(cat)"
fi

# Emit "path:line" records of added content.
added_lines() {
    if [[ "${1:-}" == "--stdin" ]]; then
        printf '%s\n' "$STDIN_TEXT" | awk '{ print "stdin:" NR ": " $0 }'
    elif [[ "${1:-}" == "--all" ]]; then
        git ls-files -z | while IFS= read -r -d '' f; do
            [[ "$f" =~ $EXCLUDE ]] && continue
            [[ -f "$f" ]] && grep -IHn '' -- "$f" 2>/dev/null || true
        done
    else
        git diff --cached --no-color --unified=0 --diff-filter=ACMR | awk -v ex="$EXCLUDE" '
            /^\+\+\+ / { f = substr($0, 7); skip = (f ~ ex); next }
            /^@@/      { split($3, a, ","); n = substr(a[1], 2) + 0; next }
            /^\+/      { if (!skip) print f ":" n ": " substr($0, 2); n++ }'
    fi
}

hits=$(added_lines "${1:-}" | grep -E -- "$GENERIC" | grep -vE -- "$ALLOW" || true)
if [[ -f "$DENYLIST" ]]; then
    personal=$(grep -vE '^\s*(#|$)' "$DENYLIST" || true)
    if [[ -n "$personal" ]]; then
        hits+=$'\n'$(added_lines "${1:-}" | grep -E -f <(printf '%s\n' "$personal") || true)
    fi
fi
hits=$(printf '%s\n' "$hits" | sed '/^$/d' | sort -u)

if [[ -n "$hits" ]]; then
    echo "✋ public-safety: possible secrets or personal data (zenbill-index is PUBLIC):" >&2
    printf '%s\n' "$hits" | cut -c1-200 | sed 's/^/   /' >&2
    echo "Replace them with placeholders (see CLAUDE.md「公開 repo 的資料衛生」)." >&2
    echo "Real false positive? Widen ALLOW in scripts/check-public-safety.sh." >&2
    exit 1
fi
