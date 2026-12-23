@echo off
setlocal enabledelayedexpansion

set "REPO_ROOT=%~dp0.."
set "ENV_FILE=%REPO_ROOT%\local-dev\.env"

echo ==========================================
echo    Kora POS Local PC - Inicio Rapido
echo ==========================================

if not exist "%ENV_FILE%" (
  echo [1/3] Generando claves criptograficas unicas para este PC...
  powershell -NoProfile -Command ^
    "$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create();" ^
    "function Hex($n){ $b = New-Object byte[] $n; $rng.GetBytes($b); return ($b | ForEach-Object { $_.ToString('x2') }) -join '' }" ^
    "$pg = Hex 20; $rd = Hex 20; $ja = Hex 32; $jr = Hex 32; $pw = (Hex 6) + 'Aa1!';" ^
    "$content = @(" ^
    "  'POSTGRES_DB=pos_platform'," ^
    "  'POSTGRES_USER=pos_admin'," ^
    "  ('POSTGRES_PASSWORD=' + $pg)," ^
    "  'POSTGRES_PORT=5432'," ^
    "  'REDIS_PORT=6379'," ^
    "  ('REDIS_PASSWORD=' + $rd)," ^
    "  'BFF_PORT=3001'," ^
    "  ('JWT_ACCESS_SECRET=' + $ja)," ^
    "  ('JWT_REFRESH_SECRET=' + $jr)," ^
    "  'JWT_ACCESS_TTL=15m'," ^
    "  'JWT_REFRESH_TTL_DAYS=7'," ^
    "  'CORS_ORIGINS=http://localhost:8081,http://localhost:19006,http://localhost:3000'," ^
    "  'COOKIE_SECURE=false'," ^
    "  'ALLOW_DEMO_SEED=false'," ^
    "  'INITIAL_ADMIN_EMAIL=admin@local.korapos'," ^
    "  'INITIAL_ADMIN_USERNAME=admin'," ^
    "  'INITIAL_ADMIN_NAME=Dueno del Local'," ^
    "  ('INITIAL_ADMIN_PASSWORD=' + $pw)" ^
    ") -join [Environment]::NewLine;" ^
    "Set-Content -Path '%ENV_FILE%' -Value $content -Encoding ascii;" ^
    "Write-Host ''; Write-Host '>>> CUENTA ADMINISTRADOR INICIAL <<<'; Write-Host 'Usuario: admin'; Write-Host ('Contrasena: ' + $pw); Write-Host ''"
)

echo [2/3] Iniciando contenedores kora-pos...
docker compose -f "%REPO_ROOT%\local-dev\docker-compose.yml" up -d --build

echo [3/3] Kora POS iniciado. Abre http://localhost:8081 o revisa http://localhost:3001/api/v1/health/ready
pause
