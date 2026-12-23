param(
  [string]$BackupDir = "$PSScriptRoot\backups",
  [string]$ContainerName = "kora-pos-postgres",
  [string]$DbUser = "pos_admin",
  [string]$DbName = "pos_platform",
  [int]$RetentionCount = 30
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$Stamp = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
$OutFile = Join-Path $BackupDir "kora-pos-backup-$Stamp.sql"

Write-Host "[Kora POS Backup] Exportando base de datos desde $ContainerName..."
docker exec $ContainerName pg_dump -U $DbUser -d $DbName --no-owner --clean --if-exists | Out-File -FilePath $OutFile -Encoding utf8

Write-Host "[Kora POS Backup] Respaldo creado: $OutFile"

$Files = Get-ChildItem -Path $BackupDir -Filter "kora-pos-backup-*.sql" | Sort-Object LastWriteTime -Descending
if ($Files.Count -gt $RetentionCount) {
  $Files | Select-Object -Skip $RetentionCount | Remove-Item -Force
}
Write-Host "[Kora POS Backup] Rotación completada (se conservan los últimos $RetentionCount respaldos)."
