# Repository Guidelines

## Coding Style & Naming Conventions
- Default indentation: 2 spaces for JSON/YAML/JS/TS; 4 spaces for Python; tabs only when the language mandates it (e.g., Makefiles).
- Filenames: prefer `kebab-case.ext` for modules and `PascalCase` for components/types; tests use `.spec.ext` or `_test.ext` matching the language.
- Write pure, side-effect-free helpers where possible; keep functions under ~50 lines and avoid hidden global state.
- Adopt a formatter and linter for the chosen stack (e.g., Prettier/ESLint for JS/TS, Black/Ruff for Python, gofmt/golangci-lint for Go) and commit their config.

## Testing Guidelines
- Aim for high coverage on critical paths; block regressions with small, focused tests close to the code under test.
- Prefer deterministic, hermetic tests; avoid network and timing dependencies unless explicitly mocked.
- Name tests after behavior (`does_x_when_y`), and keep fixtures minimal and reusable.
- Add `make test` (or equivalent) to CI as the first gate; include a smoke test that verifies startup paths.

## Commit & Pull Request Guidelines
- Commits: imperative mood, <=72 char subject, scoped prefix when helpful (`feat:`, `fix:`, `chore:`); group related changes and avoid drive-by edits.
- Reference issues with `#id` in the body; include a concise summary of the change and its rationale.
- Pull requests should include: what changed, how to test, any follow-up work, screenshots for UI tweaks, and known risks or roll-back steps.

## Security & Configuration Tips
- Never commit secrets, tokens, or personal data; use `.env` locally and `.env.example` for shared defaults.
- Rotate any leaked secrets immediately; prefer scoped, least-privilege credentials.
- Validate third-party dependencies before adding them; document why they are needed in the PR description.
