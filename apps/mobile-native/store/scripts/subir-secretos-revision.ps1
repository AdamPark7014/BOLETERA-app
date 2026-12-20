<#
.SINOPSIS
    Carga en el repo la cuenta de revisión de las tiendas (la que usan Apple y Google para entrar a la app).

.DESCRIPCION
    La cuenta demo NO va en el repo (es público). Vive en C:\dev\secrets\boletera-store\cuenta-revision.txt
    con dos líneas:  correo=<correo de la cuenta de revisión>   y   contrasena=<su contraseña>
    Este script la sube como secretos REVIEW_ACCOUNT_EMAIL y REVIEW_ACCOUNT_PASSWORD, que usa
    apps/mobile-native/store/scripts/asc_ficha.py para llenar «Información de revisión» por API.
    No inventes ni «arregles» credenciales: usa solo la cuenta que de verdad existe en producción.
#>
[CmdletBinding()]
param(
    [string]$Repo = 'AdamPark7014/BOLETERA-app',
    [string]$Archivo = 'C:\dev\secrets\boletera-store\cuenta-revision.txt'
)
$ErrorActionPreference = 'Stop'
function Fallo($m) { Write-Host "  ERROR: $m" -ForegroundColor Red; exit 1 }
if (-not (Test-Path $Archivo)) { Fallo "No existe $Archivo (crea la cuenta de revisión en producción y guárdala ahí)." }
$kv = @{}
foreach ($l in Get-Content $Archivo) { if ($l -match '^\s*([^#=]+?)\s*=\s*(.*)$') { $kv[$Matches[1]] = $Matches[2] } }
if (-not $kv['correo'] -or -not $kv['contrasena']) { Fallo 'El archivo necesita las líneas correo= y contrasena=' }
$kv['correo'] | & gh secret set REVIEW_ACCOUNT_EMAIL --repo $Repo 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { Fallo 'No se pudo guardar REVIEW_ACCOUNT_EMAIL' }
$kv['contrasena'] | & gh secret set REVIEW_ACCOUNT_PASSWORD --repo $Repo 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { Fallo 'No se pudo guardar REVIEW_ACCOUNT_PASSWORD' }
Write-Host '  ok  REVIEW_ACCOUNT_EMAIL, REVIEW_ACCOUNT_PASSWORD' -ForegroundColor Green
