---
allowed-tools: Bash(git *), Bash(git add:*), Bash(git status:*), Bash(git commit:*), Bash(git diff:*), Bash(git checkout:*), Bash(git branch:*), Bash(git push:*)
argument-hint: [message]
description: Create a git commit with context
---

## Context

- Current git status: !`git status`
- Current git diff: !`git diff HEAD`
- Current branch: !`git branch --show-current`
- Recent commits: !`git log --oneline -10`

## Your task

Based on the above changes, create a single git commit.

**Important: If the current branch is `main`, you MUST create a new branch first before committing.** Use a descriptive branch name based on the changes (e.g., `fix/code-review-issues`, `feat/add-inventory-column`). After committing, push the branch to remote with `git push -u origin <branch-name>`.

If a message was provided via arguments, use it: $ARGUMENTS

Otherwise, analyze the changes and create an appropriate commit message following conventional commits format:

- `feat:` for new features
- `fix:` for bug fixes
- `docs:` for documentation changes
- `refactor:` for code refactoring
- `test:` for adding tests
- `chore:` for maintenance tasks

---

**Last Updated**: May 5, 2026
