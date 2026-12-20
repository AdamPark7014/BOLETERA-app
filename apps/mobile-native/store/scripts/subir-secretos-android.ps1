<#
.SINOPSIS
    Carga en el repo de Black Ticket los secretos que necesita «Android · Google Play».

.DESCRIPCION
    Toma de ESTA computadora la llave de subida (blackticket-upload.jks + key.properties de
    C:\dev\secrets\boletera-store) y la llave JSON de la cuenta de servicio de Play, y las publica
    como secretos del repo con `gh secret set` por stdin. Ningún valor se imprime ni queda en el
    historial. Las llaves NUNCA están en el repo.

    Secretos que carga (los lee .github/workflows/android-play.yml):
      ANDROID_UPLOAD_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD,
      ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD, PLAY_SERVICE_ACCOUNT_JSON

.EJEMPLO
    pwsh -File apps\mobile-native\store\scripts\subir-secretos-android.ps1
#>
[CmdletBinding()]
param(
    [string]$Repo = 'AdamPark7014/BOLETERA-app',
    [string]$Carpeta = 'C:\dev\secrets\boletera-store',
    [string]$LlavePlay = (Join-Path $env:USERPROFILE '.claves\play-publisher.json')
)

$ErrorActionPreference = 'Stop'
function Fallo($m) { Write-Host "  ERROR: $m" -ForegroundColor Red; exit 1 }

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { Fallo "No hay 'gh'. Instala GitHub CLI: https://cli.github.com" }
& gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { Fallo "GitHub CLI no tiene sesión. Ejecuta: gh auth login" }

$props = Join-Path $Carpeta 'key.properties'
if (-not (Test-Path $props)) { Fallo "No encuentro $props" }
$kv = @{}
foreach ($linea in Get-Content $props) {
    if ($linea -match '^\s*([^#=]+?)\s*=\s*(.*)$') { $kv[$Matches[1]] = $Matches[2] }
}
foreach ($k in 'storeFile', 'storePassword', 'keyAlias', 'keyPassword') {
    if (-not $kv[$k]) { Fallo "key.properties no tiene $k" }
}
$jks = $kv['storeFile']
if (-not [IO.Path]::IsPathRooted($jks)) { $jks = Join-Path $Carpeta $jks }
if (-not (Test-Path $jks)) { Fallo "No encuentro la llave de subida $jks" }
if (-not (Test-Path $LlavePlay)) { Fallo "No encuentro la llave de Play en $LlavePlay (ver C:\dev\scripts\play\README.md)" }

function Poner($nombre, $valor) {
    # Por stdin: el valor no aparece en la línea de comandos ni en el historial.
    $valor | & gh secret set $nombre --repo $Repo 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { Fallo "No se pudo guardar $nombre en $Repo" }
    Write-Host "  ok  $nombre" -ForegroundColor Green
}

Write-Host "Cargando secretos de Android en $Repo ..."
Poner 'ANDROID_UPLOAD_KEYSTORE_BASE64' ([Convert]::ToBase64String([IO.File]::ReadAllBytes($jks)))
Poner 'ANDROID_KEYSTORE_PASSWORD' $kv['storePassword']
Poner 'ANDROID_KEY_ALIAS' $kv['keyAlias']
Poner 'ANDROID_KEY_PASSWORD' $kv['keyPassword']
Poner 'PLAY_SERVICE_ACCOUNT_JSON' (Get-Content $LlavePlay -Raw)
Write-Host "Listo. Ya puedes correr «Android · Google Play» en GitHub Actions." -ForegroundColor Green
