# Resolves the conflicts of an epic sync that main caused only by renaming the npm packages,
# outside the Architecture Decision Records (ADRs): step A1.5 renamed the scope @nemarorg to
# @nemar-org (ADR 0017), and step A1.7 dropped that scope for the unscoped names orcid-mock and
# orcid-mock-testing (ADR 0018, which supersedes ADR 0017).
# Runbook section 3, "Epic sync": run it with E set to the epic worktree, while the merge of
# origin/main stops on a conflict in a path outside .context/decisions/, before merge-adr-index.sh:
#   E=/Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-SLUG zsh \
#     /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/scripts/merge-scope-rename.sh
# For each conflicted path outside .context/decisions/, main's version must be exactly the merge
# base's with the rename applied, so main changed it only by the rename; the result is the epic
# branch's version with the same rename applied. The rename is both steps' substitutions, in order:
# A1.5's ("@nemarorg" becomes "@nemar-org", then "nemarorg-orcid-mock" becomes "nemar-org-orcid-mock"),
# then A1.7's ("@nemar-org/" and "@nemar-org%2f" are removed, then "nemar-org-orcid-mock" becomes
# "orcid-mock"); on a side that already has a later name, the earlier substitutions change nothing.
# Then no tracked path outside .context/decisions/ and .context/plans/production/ may still name
# either old scope. Conflicts under .context/decisions/ are left for merge-adr-index.sh.
# It writes and stages (git add) the resolved paths and prints SCOPE-OK only when every check holds.
# Otherwise it prints a STOP line, writes nothing, and exits non-zero; the manager then aborts the
# merge and calls the lead. It commits nothing.
# Python runs through uv (AGENTS.md, Tooling), isolated (-I), with only the standard library.
uv run --no-project --python '>=3.10' python -I - "$E" <<'EOF'
import os, re, subprocess, sys
e = sys.argv[1]
OLD = re.compile(rb"@nemarorg|nemarorg-orcid-mock|@nemar-org|nemar-org-orcid-mock")
def stop(why):
    sys.exit("STOP: " + why)
def run(*args):
    return subprocess.run(args, capture_output=True)
def git(*args):
    r = run("git", "-C", e, *args)
    if r.returncode != 0:
        stop("git " + " ".join(args) + " failed: " + r.stderr.decode("utf-8", "replace").strip())
    return r.stdout
def rename(data):
    data = data.replace(b"@nemarorg", b"@nemar-org").replace(b"nemarorg-orcid-mock", b"nemar-org-orcid-mock")
    data = re.sub(rb"@nemar-org(?:/|%2[fF])", b"", data)
    return data.replace(b"nemar-org-orcid-mock", b"orcid-mock")
if not e or not os.path.isdir(e):
    stop("E is not set to the epic worktree")
if not re.fullmatch(r"feature/issue-\d+-epic-[a-z]+", git("rev-parse", "--abbrev-ref", "HEAD").decode().strip()):
    stop(e + " is not on an epic branch")
if run("git", "-C", e, "rev-parse", "-q", "--verify", "MERGE_HEAD").returncode != 0:
    stop("no merge is in progress in " + e)
if git("rev-parse", "MERGE_HEAD") != git("rev-parse", "origin/main"):
    stop("the merge in progress is not of origin/main")
# NUL-separated, so a path with a space or a non-ASCII byte stays one path.
conflicted = [p for p in git("diff", "--name-only", "-z", "--diff-filter=U").decode("utf-8").split("\0") if p]
mine = [p for p in conflicted if not p.startswith(".context/decisions/")]
if not mine:
    stop("no conflicted path outside .context/decisions/")
writes = {}
for p in mine:
    sides = []
    for n, side in ((1, "the merge base"), (2, "the epic branch"), (3, "main")):
        r = run("git", "-C", e, "show", ":%d:%s" % (n, p))
        if r.returncode != 0:
            stop(p + " has no version from " + side)
        sides.append(r.stdout)
    base, ours, theirs = sides
    if rename(base) != theirs:
        stop(p + ": main changed it other than by the scope rename")
    writes[p] = rename(ours)
# Every other tracked path outside the ADRs and the plan pack, as the merge left it.
listed = git("ls-files", "-z", "--", ".", ":!.context/decisions/", ":!.context/plans/production/").split(b"\0")
for raw in sorted(set(x for x in listed if x)):
    p = raw.decode("utf-8")
    if p in writes or p in conflicted:
        data = writes.get(p, b"")
    else:
        full = os.path.join(e, p)
        if not os.path.isfile(full):
            continue
        with open(full, "rb") as f:
            data = f.read()
    if OLD.search(data):
        stop(p + " still names an old npm scope after the merge (an epic-only line): the lead decides")
for p, data in writes.items():
    with open(os.path.join(e, p), "wb") as out:
        out.write(data)
    git("add", "--", p)
print("SCOPE-OK; resolved and staged by the scope rename:")
print("\n".join(sorted(writes)))
left = [p for p in conflicted if p.startswith(".context/decisions/")]
print("still conflicted, for merge-adr-index.sh: " + (", ".join(left) or "none"))
EOF
