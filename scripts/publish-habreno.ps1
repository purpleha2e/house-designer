[CmdletBinding()]
param(
    [ValidatePattern('^[a-z0-9][a-z0-9-]{0,63}$')]
    [string]$Release = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'),
    [switch]$UsePrepared
)

$ErrorActionPreference = 'Stop'
$server = 'habdeploy@167.99.204.129'
$key = Join-Path $env:USERPROFILE '.ssh/habreno_do'
$sshOptions = @('-i', $key, '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=yes')
$spacesOptions = @('--endpoint-url', 'https://lon1.digitaloceanspaces.com', '--profile', 'habreno-spaces',
                   '--acl', 'public-read', '--only-show-errors')
$bucket = 's3://habreno-catalogue-prod'
$remote = "/srv/habreno/releases/$Release"

Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    $stage = Join-Path 'tmp/habreno-releases' $Release
    $previous = ssh @sshOptions $server "set -e; test ! -e '$remote'; readlink -f /srv/habreno/current"
    if ($LASTEXITCODE -ne 0) { throw 'Check SSH access and choose a release name that is unused on the Droplet.' }
    if (!$UsePrepared) {
        node scripts/stage-habreno-hosting.mjs $Release
        if ($LASTEXITCODE -ne 0) { throw 'Build failed. Check that the local asset portal is running.' }
    }
    foreach ($file in @('site/index.html', 'site/catalogue/materials.json', "spaces/releases/$Release/materials.json")) {
        if (!(Test-Path -LiteralPath (Join-Path $stage $file) -PathType Leaf)) { throw "Incomplete release: missing $file" }
    }

    # Bundled media keys contain a content hash. Portal files keep their authored URLs.
    aws s3 sync "$stage/spaces/catalogue-media" "$bucket/catalogue-media/" @spacesOptions --size-only --cache-control 'public,max-age=31536000,immutable'
    if ($LASTEXITCODE -ne 0) { throw 'Bundled media upload failed.' }
    if (Test-Path "$stage/spaces/manufacturer-assets") {
        aws s3 sync "$stage/spaces/manufacturer-assets" "$bucket/manufacturer-assets/" @spacesOptions
        if ($LASTEXITCODE -ne 0) { throw 'Portal asset upload failed.' }
    }
    aws s3 cp "$stage/site/catalogue/materials.json" "$bucket/releases/$Release/materials.json" @spacesOptions --content-type application/json
    if ($LASTEXITCODE -ne 0) { throw 'Catalogue archive upload failed.' }

    $incoming = ssh @sshOptions $server "mktemp -d /srv/habreno/releases/.incoming-$Release-XXXXXXXX"
    if ($LASTEXITCODE -ne 0 -or $incoming -notmatch '^/srv/habreno/releases/\.incoming-[a-zA-Z0-9-]+$') { throw 'Could not prepare the upload directory.' }
    scp @sshOptions -r "$stage/site" "${server}:$incoming/"
    if ($LASTEXITCODE -ne 0) { throw 'Editor transfer failed. The previous release is still active.' }
    $indexHash = (Get-FileHash "$stage/site/index.html").Hash.ToLowerInvariant()
    $catalogueHash = (Get-FileHash "$stage/site/catalogue/materials.json").Hash.ToLowerInvariant()
    # flock serializes the switch. A slower upload cannot replace a newer deployment.
    $activate = @"
set -eu
exec 9>/srv/habreno/.publish-lock
flock 9
test ! -e '$remote'
readlink -f /srv/habreno/current | grep -Fxq '$previous'
cd '$incoming/site'
echo '$indexHash  index.html' | sha256sum --check
echo '$catalogueHash  catalogue/materials.json' | sha256sum --check
cp -aln /srv/habreno/current/assets/. assets/
chmod 755 '$incoming'
mv -T '$incoming' '$remote'
ln -s '$remote/site' '$remote/current-link'
mv -Tf '$remote/current-link' /srv/habreno/current
"@
    ssh @sshOptions $server ($activate.Replace("`r", ''))
    if ($LASTEXITCODE -ne 0) { throw 'Release switch failed. Inspect the SSH output before retrying.' }

    $liveCheck = Join-Path $stage 'live-release.check'
    $checks = @{ '/' = $indexHash; '/catalogue/materials.json' = $catalogueHash }
    foreach ($path in $checks.Keys) {
        curl.exe -fsS --retry 2 --max-time 30 "https://www.habreno.com${path}?release=$Release" -o $liveCheck
        if ($LASTEXITCODE -ne 0 -or (Get-FileHash $liveCheck).Hash.ToLowerInvariant() -ne $checks[$path]) {
            throw "Release switched but live verification failed for $path. Previous release: $previous"
        }
    }
    Write-Host "Live at https://www.habreno.com/ ($Release). Previous release: $previous"
} finally {
    Pop-Location
}
