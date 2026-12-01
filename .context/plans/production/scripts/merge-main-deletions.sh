# Resolves the conflicts of an epic sync where main only deleted lines that sit next to the epic
# branch's own additions, outside the Architecture Decision Records (ADRs). The first case was the
# 1.0.0 release cut (PR #128), which deleted README's prerelease paragraph right above the epic
# branch's new "Upgrading to 1.1.0" section (the lead's ruling lead-rel-1 of 2026-11-30).
# Runbook section 3, "Epic sync": run it with E set to the epic worktree, while the merge of
# origin/main stops on a conflict in a path outside .context/decisions/, after merge-scope-rename.sh
# has printed STOP and written nothing, and before merge-adr-index.sh:
#   E=/Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-SLUG zsh \
#     /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/scripts/merge-main-deletions.sh
# For each conflicted path outside .context/decisions/, it merges the three versions again with the
# merge base shown (git merge-file --diff3), so every change that merged cleanly is kept, and each
# conflicted hunk must have this shape: main's side is empty (main deleted the base's lines), the
# base's side is not empty, and the epic branch's side is the base's lines followed or preceded by
# lines of its own (the epic branch kept the deleted lines and added next to them). The result of
# such a hunk is the epic branch's own lines, without the lines main deleted.
# It refuses a path that git merge-file cannot merge (a binary file, exit 255), that is not UTF-8,
# or whose merge holds no conflict hunk (the lead's fix of 2026-12-01, review of PR #147).
# Conflicts under .context/decisions/ are left for merge-adr-index.sh.
# It writes and stages (git add) the resolved paths and prints DELETIONS-OK only when every hunk of
# every such path has that shape. Otherwise it prints a STOP line, writes nothing, and exits
# non-zero; the manager then aborts the merge and calls the lead. It commits nothing.
# Python runs through uv (AGENTS.md, Tooling), isolated (-I), with only the standard library.
uv run --no-project --python '>=3.10' python -I - "$E" <<'EOF'
import os, re, subprocess, sys, tempfile
e = sys.argv[1]
def stop(why):
    sys.exit("STOP: " + why)
def run(*args):
    return subprocess.run(args, capture_output=True)
def git(*args):
    r = run("git", "-C", e, *args)
    if r.returncode != 0:
        stop("git " + " ".join(args) + " failed: " + r.stderr.decode(errors="replace").strip())
    return r.stdout
if not e or not os.path.isdir(e):
    stop("E is not set to the epic worktree")
if not re.fullmatch(r"feature/issue-\d+-epic-[a-z]+", git("rev-parse", "--abbrev-ref", "HEAD").decode().strip()):
    stop(e + " is not on an epic branch")
if run("git", "-C", e, "rev-parse", "-q", "--verify", "MERGE_HEAD").returncode != 0:
    stop("no merge is in progress in " + e)
if git("rev-parse", "MERGE_HEAD") != git("rev-parse", "origin/main"):
    stop("the merge in progress is not of origin/main")
conflicted = [p.decode() for p in git("diff", "--name-only", "-z", "--diff-filter=U").split(b"\0") if p]
paths = [p for p in conflicted if not p.startswith(".context/decisions/")]
if not paths:
    stop("no conflicted path outside .context/decisions/")
resolved = {}
report = []
with tempfile.TemporaryDirectory() as tmp:
    for p in paths:
        files = []
        for n, side in ((2, "epic"), (1, "base"), (3, "main")):
            r = run("git", "-C", e, "show", ":%d:%s" % (n, p))
            if r.returncode != 0:
                stop(p + " has no version from " + side)
            f = os.path.join(tmp, "%s-%d" % (side, len(resolved)))
            with open(f, "wb") as out:
                out.write(r.stdout)
            files.append(f)
        r = run("git", "merge-file", "-p", "--diff3", "-L", "epic", "-L", "base", "-L", "main", *files)
        # merge-file exits with the number of conflicts (at most 127), or 255 on an error such as a
        # binary file, when stdout is empty: never treat that as a merge.
        if r.returncode >= 128 or r.returncode < 0:
            stop(p + ": git merge-file failed: " + r.stderr.decode(errors="replace").strip())
        if r.returncode == 0:
            stop(p + " merges cleanly now; nothing to resolve")
        try:
            lines = r.stdout.decode("utf-8").split("\n")
        except UnicodeDecodeError:
            stop(p + " is not UTF-8 text")
        result, i, hunks, dropped = [], 0, 0, 0
        while i < len(lines):
            if not lines[i].startswith("<<<<<<< epic"):
                result.append(lines[i])
                i += 1
                continue
            try:
                b = next(k for k in range(i, len(lines)) if lines[k].startswith("||||||| base"))
                m = next(k for k in range(b, len(lines)) if lines[k] == "=======")
                t = next(k for k in range(m, len(lines)) if lines[k].startswith(">>>>>>> main"))
            except StopIteration:
                stop(p + ": a conflict hunk is malformed")
            epic, base, main = lines[i + 1:b], lines[b + 1:m], lines[m + 1:t]
            if main:
                stop(p + ": main changed a hunk, not only deleted it (line %d of the diff3 merge)" % (i + 1))
            if not base:
                stop(p + ": a hunk has no base lines (line %d of the diff3 merge)" % (i + 1))
            if epic[:len(base)] == base:
                own = epic[len(base):]
            elif epic[-len(base):] == base:
                own = epic[:-len(base)]
            else:
                stop(p + ": the epic branch changed the lines main deleted (line %d of the diff3 merge)" % (i + 1))
            result.extend(own)
            hunks += 1
            dropped += len(base)
            i = t + 1
        if hunks == 0:
            stop(p + ": git merge-file reported conflicts but no conflict hunk was found")
        text = "\n".join(result)
        if re.search(r"^(<<<<<<< |\|\|\|\|\|\|\| |=======$|>>>>>>> )", text, re.M):
            stop(p + ": conflict markers remain")
        resolved[p] = text
        report.append("%s: %d hunk(s), %d line(s) main deleted" % (p, hunks, dropped))
# Every file is written first, then staged in one call.
for p, text in resolved.items():
    with open(os.path.join(e, p), "w", encoding="utf-8", newline="") as out:
        out.write(text)
git("add", "--", *resolved)
left = [p for p in conflicted if p.startswith(".context/decisions/")]
print("DELETIONS-OK; resolved:")
for line in report:
    print(line)
if left:
    print("still conflicted, for merge-adr-index.sh: " + ", ".join(left))
EOF
