# Contributing

## Workflow

- Work on a short-lived feature branch.
- Keep pull requests focused and reviewable.
- Never commit credentials, customer data or production dumps.
- Add tests for new behavior and regression cases.
- Update architecture and security documentation when boundaries change.
- Do not merge a feature that bypasses authorization or tenant scoping.

## Before opening a pull request

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

If a command is not configured yet, record that gap rather than reporting it as passed.

## Commit conventions

Use conventional commit prefixes: feat, fix, docs, test, refactor, chore, security.
