# How to apply Student 4's work

The patches are based on Student 2's branch (`origin/feature/student2-payment-engine`, commit 8472631), because the payment event contract lives there and is not on `main` yet.

```bash
git fetch origin
git checkout -b feature/student4-platform origin/feature/student2-payment-engine
git am student4/0*.patch          # keeps the 6 commits, including the failing-test-first TDD pair
cd backend && npm ci && npm run lint && npm run test:cov && npm run build
```

If `git am` complains, use `git apply --index student4/all-in-one.diff` instead and commit yourself.

Then:
1. Read every file. You are asked about each line in the discussion.
2. Fill the TODOs: your name in `docs/report-student4.md`, the real prompt in `docs/patterns/observer-notifications.md`, then move `docs/drafts/prompt-log-student4-draft.md` into `docs/prompt-log.md`.
3. Open a PR (reviewer: Student 1). Tell Student 2 about commit 9b19802 and the AuthModule change in 6bd693b, which touch their files.
4. Set up the self-hosted runner (`docs/deployment.md`) and run `perf/payments.k6.js` once the mock billers exist; paste the numbers into `docs/analysis-quality-attributes.md`.
