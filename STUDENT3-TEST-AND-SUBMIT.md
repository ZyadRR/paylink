# Student 3 — Local test and submission checklist

Use a NEW extracted folder for this archive. Do not overwrite the previous working copy.

## 1. Install and run infrastructure
From the project root:
```powershell
Copy-Item backend/.env.example backend/.env
docker compose up --build -d
```
The compose file starts PostgreSQL, the API, and one mock process serving ports 4001, 4002 and 4003.

## 2. Apply migrations (first run on this new compose database)
Open a second PowerShell terminal:
```powershell
cd .\backend
& "C:\Program Files\nodejs\npm.cmd" ci
$env:DATABASE_URL = "postgresql://paylink:paylink@localhost:5432/paylink"
& "C:\Program Files\nodejs\npm.cmd" run migration:show
& "C:\Program Files\nodejs\npm.cmd" run migration:run
```
Do not run `docker compose down -v` on a database containing work you need. The new extracted project folder has its own compose volume by default.

## 3. Verify
From the project root:
```powershell
docker compose ps
Invoke-RestMethod http://localhost:3000
Invoke-RestMethod http://localhost:4001/health
Invoke-RestMethod http://localhost:4002/health
Invoke-RestMethod http://localhost:4003/health
Invoke-RestMethod http://localhost:3000/billers
```
Then from `backend`:
```powershell
& "C:\Program Files\nodejs\npm.cmd" run build
& "C:\Program Files\nodejs\npm.cmd" run lint
& "C:\Program Files\nodejs\npm.cmd" run test:cov
```
The last three are required before opening the PR. If any fails, keep the output and fix it before submission.

## 4. Test a TopUpNet callback
Use a real `paymentId` and `billerReference` from a test payment with status UNKNOWN. The configured local secret is `local-topupnet-callback-secret`. Generate the signature over the exact compact JSON body with HMAC-SHA256 and send it as `x-topupnet-signature`. Do not use an arbitrary payment ID; the callback intentionally checks that the payment exists and matches TopUpNet.

## 5. Push and open PR
Create a branch from the team's Student 2 payment-engine branch, copy these project changes into that working tree, then:
```powershell
git status
git add .
git commit -m "feat: integrate biller catalog and reconciliation"
git push -u origin feature/student3-billers-reconciliation
```
Open a PR targeting the team's agreed integration branch (likely `feature/student2-payment-engine`, not `main` until Student 2's work is merged). Confirm the target with the team first.
