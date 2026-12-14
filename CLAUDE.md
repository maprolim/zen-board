# Zen Board: rules for Claude sessions

- Repo text (docs, comments, commits, PRs) is English; CI checks it. Chat with the author is Portuguese.
- `main` is protected: open a PR, merge only on the author's yes.
- Test on the author's Home Assistant only with `scripts/dev-deploy.ps1` (see `docs/dev-deploy.md`).
  No pre-releases or tags for testing, and never ask the author to copy files by hand.
- Run `scripts/dev-deploy.ps1 -Restore` when you finish, and turn the TV off.
- Never deploy or restore over another branch's lock (`scripts/dev-deploy.ps1 -Status` shows it): wait, or ask the author.
- Only the lock owner runs `-Restore`. `-Force` is the author's call, never yours.
- Builds are heavy for the author's PC: run one at a time.
