# Helper script to link and push R1 migrations to Supabase project ixpgejgeccymdlmzoktp ONLY (D-017)
param(
    [string]$ProjectRef = "ixpgejgeccymdlmzoktp"
)

$ErrorActionPreference = "Stop"
$ExpectedRef = "ixpgejgeccymdlmzoktp"
if ($ProjectRef -ne $ExpectedRef) {
    throw "D-017 VIOLATION: Refusing to touch any project other than $ExpectedRef (got $ProjectRef)."
}

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host "Confirmed target project ref: $ExpectedRef" -ForegroundColor Green
Write-Host "Linking Supabase project $ExpectedRef ..." -ForegroundColor Cyan
npx --yes supabase link --project-ref $ExpectedRef
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Pushing migrations in supabase/migrations/ ..." -ForegroundColor Cyan
npx --yes supabase db push
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Done. Next, run supabase/tests/verify_rls_and_deletion.sql and save raw output to docs/verification-A08-A09.md." -ForegroundColor Green
