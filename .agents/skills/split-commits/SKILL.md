---
name: split-commits
description: Use when committing multiple unstaged or mixed changes in Eventide III into focused, logical commits matching repository conventions.
---

# Split Commits (Eventide III)

## Overview

Group unstaged working-tree changes into small, single-purpose commits that pair source files with their compiled outputs and respect Eventide III's commit style and Windows PowerShell 5.1 shell rules.

## Workflow

### 1. Inspect Status, Style, and Diffs

Run a single read-only command to see modified files, recent commit subjects, and text diffs:

```powershell
git status -s
git log -n 5 --oneline
git diff --stat
```

Then inspect text diffs by area (`scripts/`, `plugins/`, `main.txt`, `utils/`, `threads/*.txt`) so binary files (`.asi`, `.cm`, `.txd`, `.col`) do not flood output.

### 2. Group Related Files

Keep source and compiled artifacts in the same commit:

| Area | Pair together |
| :--- | :--- |
| **CLEO threads** | `threads/<name>.txt` + compiled `threads/<name>.cm` (and `utils/*_globals.txt` if modified for it) |
| **ASI plugins** | `plugins/<Name>/*.cpp` / `*.hpp` + `plugins/<Name>/<Name>.asi` |
| **`main.scm` / integrity** | `main.txt` + `scripts/check-integrity.ts` (`FROZEN_MAIN_SCM_BYTES`) |
| **Asset builders** | `scripts/build-*.ts` + generated `data/models/*.txd` or `*.col` |
| **Build & E2E tooling** | `deno.jsonc` + `scripts/build.ts` + `scripts/test-e2e.ts` |
| **Docs / story** | `docs/*` in their own commit |

### 3. Write Concise Subjects

Match the repository's existing commit style:
- **Past-tense verb first**, capitalized (`Added ...`, `Converted ...`, `Extracted ...`, `Reallocated ...`)
- **No trailing period**
- **Specific and concise** (one logical change per subject)

### 4. Stage and Commit Sequentially in PowerShell 5.1

Windows PowerShell 5.1 does **not** support `&&`, and parallel `git` calls will collide on `.git/index.lock`. Run all `git add` / `git commit` pairs sequentially in one block with `$LASTEXITCODE` checks:

```powershell
$ErrorActionPreference = 'Stop'
git add <files>; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git commit -m "<Subject>"; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
# ...repeat for each group...
git status -s
git log -n <N> --oneline
```

Quote paths containing spaces (for example, `"docs/Book One.rtf"`).

### 5. Verify Clean State

Confirm `git status -s` prints nothing (or only intentionally excluded files) and `git log -n <N> --oneline` shows the expected commits.
