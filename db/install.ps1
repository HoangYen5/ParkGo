<#
  Cài CSDL vào PostgreSQL + PostGIS đã cài sẵn trên Windows (không dùng Docker).
  Ví dụ:
    .\db\install.ps1 -Database parkgo -User postgres
  Yêu cầu: psql trong PATH, extension PostGIS đã cài (Stack Builder).
#>
param(
  [string]$Database = 'parkgo',
  [string]$User = 'postgres',
  [string]$DbHost = 'localhost',
  [int]$Port = 5432
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$exists = & psql -h $DbHost -p $Port -U $User -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$Database'"
if (-not $exists) {
  & psql -h $DbHost -p $Port -U $User -d postgres -c "CREATE DATABASE $Database"
}

$files = @(Get-ChildItem "$root\sql\*.sql" | Sort-Object Name) + @(Get-ChildItem "$root\seed\*.sql" | Sort-Object Name)
foreach ($f in $files) {
  Write-Host ">> $($f.Name)"
  & psql -h $DbHost -p $Port -U $User -d $Database -v ON_ERROR_STOP=1 -q -f $f.FullName
  if ($LASTEXITCODE -ne 0) { throw "Lỗi khi chạy $($f.Name)" }
}
Write-Host "Hoàn tất. Kiểm tra: psql -d $Database -c 'SELECT api.topology_report();'"
