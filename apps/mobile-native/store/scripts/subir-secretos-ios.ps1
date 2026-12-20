<#
.SINOPSIS
    Carga en el repo de Black Ticket los secretos que necesita «iOS · TestFlight».

.DESCRIPCION
    Black Ticket se publica con el MISMO equipo de Apple que NEXARA, ARTA, Ágora y Finanvoz (AHNW9K8745),
    así que reusa la llave de App Store Connect y el certificado de distribución del equipo, que viven en
    C:\dev\secrets\arta-ios (AuthKey_*.p8, issuer-id.txt, arta_distribution.cer y arta_distribution.key).
    GitHub no deja copiar secretos de un repo a otro, por eso se vuelven a cargar aquí.
    Ningún valor se imprime ni queda en el historial de PowerShell.

    Secretos que carga (los lee .github/workflows/ios-testflight.yml):
      APP_STORE_CONNECT_KEY_ID        del nombre AuthKey_XXXXXXXXXX.p8
      APP_STORE_CONNECT_ISSUER_ID     issuer-id.txt
      APP_STORE_CONNECT_PRIVATE_KEY   el texto del .p8
      DISTRIBUTION_CERT_CER_BASE64    el .cer de distribución en base64
      CERTIFICATE_PRIVATE_KEY         la llave privada (PEM) de ese certificado

    La llave de App Store Connect necesita rol Admin: el flujo registra el bundle id y crea el perfil con ella
    (scripts/asc_signing.py).

.EJEMPLO
    pwsh -File apps\mobile-native\store\scripts\subir-secretos-ios.ps1
#>
[CmdletBinding()]
param(
    [string]$Repo = 'AdamPark7014/BOLETERA-app',
    [string]$Carpeta = 'C:\dev\secrets\arta-ios'
)

$ErrorActionPreference = 'Stop'
function Fallo($m) { Write-Host "  ERROR: $m" -ForegroundColor Red; exit 1 }

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { Fallo "No hay 'gh'. Instala GitHub CLI: https://cli.github.com" }
& gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { Fallo "GitHub CLI no tiene sesión. Ejecuta: gh auth login" }

$p8 = Get-ChildItem -Path $Carpeta -Filter 'AuthKey_*.p8' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $p8) { Fallo "Falta AuthKey_XXXXXXXXXX.p8 en $Carpeta" }
$keyId = $p8.BaseName -replace '^AuthKey_', ''
$rutaIssuer = Join-Path $Carpeta 'issuer-id.txt'
if (-not (Test-Path $rutaIssuer)) { Fallo "Falta $rutaIssuer" }
$issuer = (Get-Content -Raw $rutaIssuer).Trim()
if ($issuer -notmatch '^[0-9a-fA-F-]{36}$') { Fallo 'El Issuer ID debe ser un UUID de 36 caracteres.' }
$cer = Join-Path $Carpeta 'arta_distribution.cer'
$llave = Join-Path $Carpeta 'arta_distribution.key'
if (-not (Test-Path $cer)) { Fallo "Falta $cer" }
if (-not (Test-Path $llave)) { Fallo "Falta $llave" }

function Poner([string]$nombre, [string]$valor) {
    # Por stdin: el valor no aparece en la línea de comandos ni en el historial.
    $valor | & gh secret set $nombre --repo $Repo 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { Fallo "No se pudo guardar $nombre en $Repo" }
    Write-Host "  ok  $nombre" -ForegroundColor Green
}

Write-Host "Llave de App Store Connect: $($p8.Name) -> APP_STORE_CONNECT_KEY_ID" -ForegroundColor DarkGray
Write-Host "Cargando secretos de iOS en $Repo ..."
Poner 'APP_STORE_CONNECT_KEY_ID' $keyId
Poner 'APP_STORE_CONNECT_ISSUER_ID' $issuer
Poner 'APP_STORE_CONNECT_PRIVATE_KEY' (Get-Content -Raw $p8.FullName)
Poner 'DISTRIBUTION_CERT_CER_BASE64' ([Convert]::ToBase64String([IO.File]::ReadAllBytes($cer)))
Poner 'CERTIFICATE_PRIVATE_KEY' (Get-Content -Raw $llave)

Write-Host ''
Write-Host 'Listo. Antes de lanzar «iOS · TestFlight» la app «Black Ticket» (mx.boletera.mobile) tiene que existir' -ForegroundColor Cyan
Write-Host 'en App Store Connect: Apps > + > Nueva app > iOS (la crea Adam; ver apps/mobile-native/store/PUBLICAR-DESDE-GITHUB.md).'
