# Resolves an epic sync whose only conflicts are in the Architecture Decision Records (ADRs):
# the ADR index, and status lines where each side added an "amended by" note.
# Runbook section 3, "Epic sync": run it with E set to the epic worktree, while the merge of
# origin/main stops on such a conflict:
#   E=/Users/yahya/Documents/git/nemar/orcid-mock-worktrees/epic-SLUG zsh \
#     /Users/yahya/Documents/git/nemar/orcid-mock-plan/.context/plans/production/scripts/merge-adr-index.sh
# Every conflicted path must be .context/decisions/README.md or an ADR file NNNN-*.md (not 0000).
# The index: since the merge base, main only added whole entries for ADR numbers the epic branch
# lacks and added ADR numbers to the "(amended by ...)" ending of existing entries, and the epic
# branch changed those entries only by adding to the same endings; main may also mark an entry
# superseded by appending " (superseded by ADR NNNN)", where NNNN is an entry main adds and the epic
# branch left the marked entry as it was in the merge base. The result is the epic branch's index
# plus main's entries in ADR order, each such ending naming both sides' ADRs, and main's markers.
# An ADR file: since the merge base, each side only appended "; amended by [ADR NNNN](NNNN-*.md)"
# notes to its status line, for different ADRs (or the same note word for word), and the rest of
# the file merges without a conflict. The result is that merge, with both sides' notes in ADR order.
# It writes the resolved files into the worktree and prints ADR-OK only when every check holds.
# Otherwise it prints a STOP line, writes nothing, and exits non-zero; the manager then aborts the
# merge and calls the lead. It stages and commits nothing.
# Python runs through uv (AGENTS.md, Tooling), isolated (-I), with only the standard library.
uv run --no-project --python '>=3.10' python -I - "$E" <<'EOF'
import os, re, subprocess, sys, tempfile
e = sys.argv[1]
INDEX = ".context/decisions/README.md"
def stop(why):
    sys.exit("STOP: " + why)
def run(*args):
    return subprocess.run(args, capture_output=True, text=True, encoding="utf-8")
def git(*args):
    r = run("git", "-C", e, *args)
    if r.returncode != 0:
        stop("git " + " ".join(args) + " failed: " + r.stderr.strip())
    return r.stdout
if not e or not os.path.isdir(e):
    stop("E is not set to the epic worktree")
if not re.fullmatch(r"feature/issue-\d+-epic-[a-z]+", git("rev-parse", "--abbrev-ref", "HEAD").strip()):
    stop(e + " is not on an epic branch")
if run("git", "-C", e, "rev-parse", "-q", "--verify", "MERGE_HEAD").returncode != 0:
    stop("no merge is in progress in " + e)
if git("rev-parse", "MERGE_HEAD") != git("rev-parse", "origin/main"):
    stop("the merge in progress is not of origin/main")
# NUL-separated, so a path with a space or a non-ASCII byte stays one path.
conflicted = [p for p in git("diff", "--name-only", "-z", "--diff-filter=U").split("\0") if p]
if not conflicted:
    stop("no path is conflicted")
for p in conflicted:
    m = re.fullmatch(r"\.context/decisions/(\d{4})-[a-z0-9-]+\.md", p)
    if p != INDEX and (not m or m.group(1) == "0000"):
        stop("the conflicted path " + p + " is not the ADR index or an ADR")
def stages(p):
    out = []
    for n, side in ((1, "the merge base"), (2, "the epic branch"), (3, "main")):
        r = run("git", "-C", e, "show", ":%d:%s" % (n, p))
        if r.returncode != 0:
            stop(p + " has no version from " + side)
        out.append(r.stdout.split("\n"))
    return out
def names(nums):
    a = ["ADR " + n for n in nums]
    if len(a) < 3:
        return " and ".join(a) or "none"
    return ", ".join(a[:-1]) + ", and " + a[-1]
writes, report = {}, []

# The index.
entry = re.compile(r"- \[ADR (\d{4})\]\((\d{4})-[a-z0-9-]+\.md\): ")
ending = re.compile(r"(.*) \(amended by (ADR \d{4}(?:(?:, | and |, and )ADR \d{4})*)\)")
superseded = re.compile(r"(.*) \(superseded by ADR (\d{4})\)")
def num(line):
    m = entry.match(line)
    return m.group(1) if m and m.group(1) == m.group(2) else None
def entries(lines, side):
    d = {}
    for line in lines:
        n = num(line)
        if n and n in d:
            stop("ADR " + n + " has two index entries on " + side)
        if n:
            d[n] = line
    return d
def split(line, side):
    m = ending.fullmatch(line)
    if not m:
        return line, []
    nums = re.findall(r"ADR (\d{4})", m.group(2))
    if nums != sorted(set(nums)) or names(nums) != m.group(2):
        stop("the ending of ADR " + num(line) + "'s index entry on " + side + " is not in ADR order and form")
    return m.group(1), nums
def insert(lines, new):
    lines = list(lines)
    for line in new:
        idx = [i for i, x in enumerate(lines) if num(x)]
        if not idx:
            stop("the index has no entries to place ADR " + num(line) + " among")
        later = [i for i in idx if num(lines[i]) > num(line)]
        lines.insert(later[0] if later else idx[-1] + 1, line)
    return lines
if INDEX in conflicted:
    base, ours, theirs = stages(INDEX)
    be, oe, te = entries(base, "the merge base"), entries(ours, "the epic branch"), entries(theirs, "main")
    if set(be) - set(te):
        stop("main removed the index entry of ADR " + min(set(be) - set(te)))
    added = [te[n] for n in sorted(set(te) - set(be))]
    changed, retired = {}, {}
    for n in sorted(be):
        s = superseded.fullmatch(te[n])
        if s and s.group(1) == be[n] and s.group(2) in set(te) - set(be):
            retired[n] = te[n]
        elif te[n] != be[n]:
            bp, bnums = split(be[n], "the merge base")
            tp, tnums = split(te[n], "main")
            if tp != bp or not set(bnums) < set(tnums):
                stop("main changed ADR " + n + "'s index entry other than by adding to its ending")
            changed[n] = (bp, bnums, tnums)
    if insert([te[num(x)] if num(x) in changed or num(x) in retired else x for x in base], added) != theirs:
        stop("main changed the index other than by adding entries and endings")
    for line in added:
        if num(line) in oe:
            stop("ADR " + num(line) + " has an index entry on both sides")
    for n in list(changed) + list(retired):
        if n not in oe:
            stop("the epic branch removed the index entry of ADR " + n)
    result, merged = [], []
    for line in ours:
        n = num(line)
        if n in changed:
            bp, bnums, tnums = changed[n]
            op, onums = split(line, "the epic branch")
            if op != bp or not set(bnums) <= set(onums):
                stop("the epic branch changed ADR " + n + "'s index entry other than by adding to its ending")
            nums = sorted(set(onums) | set(tnums))
            line = op + " (amended by " + names(nums) + ")"
            merged.append("ADR " + n + " (amended by " + names(nums) + ")")
        elif n in retired:
            if line != be[n]:
                stop("the epic branch changed ADR " + n + "'s index entry, which main marked superseded")
            line = retired[n]
            merged.append("ADR " + n + " marked superseded")
        result.append(line)
    result = insert(result, added)
    numbers = [num(x) for x in result if num(x)]
    if numbers != sorted(set(numbers)):
        stop("the resolved index is not in ADR order")
    writes[INDEX] = result
    report.append(INDEX + ": entries taken from main: " + names([num(x) for x in added]) + "; endings merged: " + ("; ".join(merged) or "none"))

# The status lines of ADR files.
STATUS = "**Status:** "
note = re.compile(r"amended by \[ADR (\d{4})\]\((\d{4})-[a-z0-9-]+\.md\)")
def status(lines, p, side):
    idx = [i for i, x in enumerate(lines) if x.startswith(STATUS)]
    if len(idx) != 1:
        stop(p + " has " + str(len(idx)) + " status lines on " + side)
    parts = lines[idx[0]].split("; amended by ")
    notes = {}
    for part in parts[1:]:
        m = note.match("amended by " + part)
        if not m or m.group(1) != m.group(2) or m.group(1) in notes:
            stop(p + ": a status note on " + side + " is not one 'amended by [ADR NNNN](NNNN-*.md)' per ADR")
        notes[m.group(1)] = "amended by " + part
    if list(notes) != sorted(notes):
        stop(p + ": the status notes on " + side + " are not in ADR order")
    return idx[0], parts[0], notes
for p in conflicted:
    if p == INDEX:
        continue
    base, ours, theirs = stages(p)
    bi, bh, bn = status(base, p, "the merge base")
    oi, oh, on = status(ours, p, "the epic branch")
    ti, th, tn = status(theirs, p, "main")
    if not bh == oh == th:
        stop(p + ": the status before its amendment notes differs between the sides")
    for n in bn:
        if on.get(n) != bn[n] or tn.get(n) != bn[n]:
            stop(p + ": the status note of ADR " + n + " was changed or removed")
    for n in set(on) & set(tn):
        if on[n] != tn[n]:
            stop(p + ": the two sides add different status notes for ADR " + n)
    notes = {**on, **tn}
    # Merge the rest of the file as git does, with each side's status line held at the base's.
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        for name, lines, i in (("ours", ours, oi), ("base", base, bi), ("theirs", theirs, ti)):
            held = list(lines)
            held[i] = base[bi]
            files.append(os.path.join(tmp, name))
            with open(files[-1], "w", encoding="utf-8") as out:
                out.write("\n".join(held))
        r = run("git", "merge-file", "-p", *files)
    if r.returncode != 0:
        stop(p + " has a conflict outside its status line")
    out = r.stdout.split("\n")
    idx = [i for i, x in enumerate(out) if x.startswith(STATUS)]
    if len(idx) != 1 or out[idx[0]] != base[bi]:
        stop(p + ": the merged file does not keep one status line")
    out[idx[0]] = "; ".join([bh] + [notes[n] for n in sorted(notes)])
    writes[p] = out
    report.append(p + ": status notes for " + names(sorted(notes)) + "; taken from main: " + names(sorted(set(tn) - set(on))))

for p, lines in writes.items():
    with open(os.path.join(e, p), "w", encoding="utf-8") as out:
        out.write("\n".join(lines))
print("ADR-OK; resolved:")
print("\n".join(report))
EOF
