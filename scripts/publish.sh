#!/usr/bin/env bash
# Push branches to every configured remote, after checking that their whole
# history is safe to publish.
#
# Usage: scripts/publish.sh [-y] [-n] [-f] [-r REMOTE]... [BRANCH...]
#   -y, --yes       do not ask
#   -n, --dry-run   print the plan and stop
#   -f, --force     allow replacing a remote branch whose history differs
#   -r, --remote    push to this remote only (repeatable; default: all remotes)
#   BRANCH          default: main and the current branch
#
# The history check fails on:
#   - a commit author email other than `git config user.email` or Dependabot's,
#     or a committer email other than `git config user.email` or GitHub's own
#     (merges and Dependabot commits made on github.com)
#   - a home-directory path (/Users/<name>, /home/<name>) in a diff or message
#   - a match of any regex in <git-dir>/publish-deny (one per line, local only,
#     for names that must not appear: private vaults, hosts, old emails)
#   - a secret found by betterleaks
set -euo pipefail

yes=0 dry=0 force=0
remotes=() branches=()
while [ $# -gt 0 ]; do
  case "$1" in
    -y|--yes) yes=1 ;;
    -n|--dry-run) dry=1 ;;
    -f|--force) force=1 ;;
    -r|--remote) shift; remotes+=("${1:?--remote needs a name}") ;;
    -h|--help) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "publish: unknown option $1" >&2; exit 2 ;;
    *) branches+=("$1") ;;
  esac
  shift
done

cd "$(git rev-parse --show-toplevel)"
if [ ${#remotes[@]} -eq 0 ]; then
  while IFS= read -r r; do remotes+=("$r"); done < <(git remote)
fi
if [ ${#branches[@]} -eq 0 ]; then
  branches=(main)
  current="$(git branch --show-current)"
  if [ -n "$current" ] && [ "$current" != main ]; then branches+=("$current"); fi
fi
[ ${#remotes[@]} -gt 0 ] || { echo "publish: no remote configured" >&2; exit 1; }
for b in "${branches[@]}"; do
  git rev-parse --verify --quiet "refs/heads/$b" >/dev/null || { echo "publish: no local branch $b" >&2; exit 1; }
done

# --- history check ---------------------------------------------------------
fail=0
email="$(git config user.email)"
dependabot='49699333+dependabot[bot]@users.noreply.github.com'
bad_ids="$({
  git log --format='%ae' "${branches[@]}" | grep -vxF "$dependabot" || true
  git log --format='%ce' "${branches[@]}" | grep -vxF 'noreply@github.com' || true
} | sort -u | grep -vxF "$email" || true)"
if [ -n "$bad_ids" ]; then
  echo "publish: commits carry an email other than $email:" >&2
  echo "$bad_ids" | sed 's/^/  /' >&2
  fail=1
fi

patterns="$(mktemp)"
trap 'rm -f "$patterns"' EXIT
printf '%s\n' '/Users/[A-Za-z0-9._-]+' '/home/[A-Za-z0-9._-]+' > "$patterns"
deny="$(git rev-parse --git-common-dir)/publish-deny"
if [ -f "$deny" ]; then grep -vE '^[[:space:]]*(#|$)' "$deny" >> "$patterns" || true; fi
hits="$(git log -p --format='commit %h %s%n%b' "${branches[@]}" | grep -iEo -f "$patterns" | sort | uniq -c || true)"
if [ -n "$hits" ]; then
  echo "publish: the history contains text that must not be published (count, match):" >&2
  echo "$hits" >&2
  fail=1
fi

if ! command -v betterleaks >/dev/null; then
  echo "publish: betterleaks is not installed; the secret scan is required" >&2
  fail=1
elif ! leaks="$(betterleaks git --no-banner --redact . 2>&1)"; then
  echo "publish: betterleaks found secrets:" >&2
  echo "$leaks" >&2
  fail=1
fi
[ "$fail" -eq 0 ] || { echo "publish: nothing pushed" >&2; exit 1; }
echo "history check passed: ${branches[*]} ($(git rev-list --count "${branches[@]}") commits)"

# --- plan --------------------------------------------------------------------
todo=() blocked=0
for r in "${remotes[@]}"; do
  listing="$(git ls-remote --heads "$r")" || { echo "publish: cannot reach remote $r" >&2; exit 1; }
  for b in "${branches[@]}"; do
    local_sha="$(git rev-parse "refs/heads/$b")"
    remote_sha="$(printf '%s\n' "$listing" | awk -v ref="refs/heads/$b" '$2 == ref { print $1 }')"
    if [ "$remote_sha" = "$local_sha" ]; then
      continue
    elif [ -z "$remote_sha" ]; then
      echo "  create   $r $b"
      todo+=("$r $b new")
    elif git merge-base --is-ancestor "$remote_sha" "$local_sha" 2>/dev/null; then
      echo "  update   $r $b"
      todo+=("$r $b ff")
    elif [ "$force" -eq 1 ]; then
      echo "  REPLACE  $r $b (remote ${remote_sha:0:7} is not in the local history)"
      todo+=("$r $b $remote_sha")
    else
      echo "  blocked  $r $b: remote history differs; rerun with --force to replace it"
      blocked=1
    fi
  done
done
[ "$blocked" -eq 0 ] || exit 1
if [ ${#todo[@]} -eq 0 ]; then echo "everything is up to date"; exit 0; fi
[ "$dry" -eq 0 ] || exit 0

if [ "$yes" -eq 0 ]; then
  [ -t 0 ] || { echo "publish: not a terminal; pass --yes to push" >&2; exit 2; }
  read -r -p "Push ${#todo[@]} branch(es)? [y/N] " answer
  case "$answer" in y|Y) ;; *) echo "nothing pushed"; exit 1 ;; esac
fi

# --- push --------------------------------------------------------------------
for item in "${todo[@]}"; do
  read -r r b how <<< "$item"
  case "$how" in
    new|ff) git push "$r" "refs/heads/$b:refs/heads/$b" ;;
    *) git push --force-with-lease="refs/heads/$b:$how" "$r" "refs/heads/$b:refs/heads/$b" ;;
  esac
done
echo "pushed ${#todo[@]} branch(es)"
