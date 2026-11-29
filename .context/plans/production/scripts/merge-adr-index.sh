# Resolves an epic sync whose only conflict is the index of Architecture Decision Records (ADRs).
# Runbook section 3, "Epic sync": run it with E set to the epic worktree, while the merge of
# origin/main stops on that conflict:
#   E=/Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-SLUG zsh \
#     /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/scripts/merge-adr-index.sh
# It writes the resolved index into the worktree and prints INDEX-OK only when every check holds:
# the index is the only conflicted path; since the merge base, main only added whole index entries
# and changed or removed no line; no added ADR number is already on the epic branch; and the result
# is the epic branch's index plus main's entries, in ADR order. Otherwise it prints a STOP line,
# exits non-zero, and the manager aborts the merge and calls the lead. It stages and commits nothing.
F=.context/decisions/README.md
if [ "$(git -C "$E" diff --name-only --diff-filter=U)" != "$F" ]; then
  echo "STOP: the conflicted paths are not only $F"
  exit 1
fi
/opt/homebrew/bin/python3 - "$E" "$F" <<'EOF'
import re, subprocess, sys
e, f = sys.argv[1], sys.argv[2]
def git(*args):
    return subprocess.run(["git", "-C", e, *args], check=True, capture_output=True, text=True).stdout
def stop(why):
    sys.exit("STOP: " + why)
entry = re.compile(r"- \[ADR (\d{4})\]\(")
def num(line):
    m = entry.match(line)
    return m.group(1) if m else None
base_rev = git("merge-base", "HEAD", "MERGE_HEAD").strip()
ours = git("show", "HEAD:" + f).split("\n")
base = git("show", base_rev + ":" + f).split("\n")
theirs = git("show", "MERGE_HEAD:" + f).split("\n")
added = [line for line in theirs if line not in base]
if [line for line in base if line not in theirs]:
    stop("main changed or removed a line of the index")
if not added or any(num(line) is None for line in added):
    stop("main added something other than index entries")
lines = list(ours)
for line in added:
    n = num(line)
    entries = [i for i, x in enumerate(lines) if num(x)]
    if any(num(lines[i]) == n for i in entries):
        stop("ADR " + n + " has an entry on both sides")
    later = [i for i in entries if num(lines[i]) > n]
    lines.insert(later[0] if later else entries[-1] + 1, line)
numbers = [num(x) for x in lines if num(x)]
if numbers != sorted(set(numbers)):
    stop("the resolved index is not in ADR order")
if [x for x in lines if x not in ours] != added:
    stop("the resolution adds something other than main's entries")
with open(e + "/" + f, "w") as out:
    out.write("\n".join(lines))
print("INDEX-OK; entries taken from main:")
print("\n".join(added))
EOF
