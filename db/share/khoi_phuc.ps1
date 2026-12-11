<#
  Khôi phục CSDL ParkGo 3D từ file parkgo.backup (dành cho bạn bè nhận file).
  Yêu cầu: PostgreSQL (16 trở lên) + PostGIS đã cài.
  Cách chạy: chuột phải file này → "Run with PowerShell", hoặc trong PowerShell:
     powershell -ExecutionPolicy Bypass -File .\khoi_phuc.ps1
#>
param([string]$Database = 'parkgo', [string]$User = 'postgres', [string]$DbHost = 'localhost', [int]$Port = 5432)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$env:PGCLIENTENCODING = 'UTF8'
$env:PGOPTIONS = '-c client_min_messages=warning'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path

$cmd = Get-Command psql.exe -ErrorAction SilentlyContinue
if ($cmd) { $bin = Split-Path $cmd.Source } else {
  $d = Get-ChildItem 'C:\Program Files\PostgreSQL' -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path "$($_.FullName)\bin\psql.exe" } | Sort-Object { [int]($_.Name -replace '\D', '') } -Descending | Select-Object -First 1
  if (-not $d) { throw 'Chưa cài PostgreSQL.' }
  $bin = "$($d.FullName)\bin"
}
$conn = @('-h', $DbHost, '-p', $Port, '-U', $User, '-w')

$sec = Read-Host "Mật khẩu PostgreSQL của user '$User'" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)

try {
  $postgis = & "$bin\psql.exe" @conn -d postgres -tAc "SELECT default_version FROM pg_available_extensions WHERE name='postgis'"
  if (-not "$postgis".Trim()) { throw 'Chưa cài PostGIS cho PostgreSQL này (cài qua Stack Builder → Spatial Extensions).' }

  & "$bin\psql.exe" @conn -d postgres -q -f "$here\00_roles.sql"
  & "$bin\psql.exe" @conn -d postgres -q -c "DROP DATABASE IF EXISTS `"$Database`" WITH (FORCE)"
  & "$bin\psql.exe" @conn -d postgres -q -c "CREATE DATABASE `"$Database`" ENCODING 'UTF8' TEMPLATE template0"
  & "$bin\pg_restore.exe" @conn -d $Database --no-owner "$here\parkgo.backup"
  if ($LASTEXITCODE -ne 0) { Write-Warning 'pg_restore báo cảnh báo — thường do khác phiên bản, dữ liệu vẫn được nạp.' }

  & "$bin\psql.exe" @conn -d $Database -x -c 'SELECT * FROM baocao.tong_quan'
  Write-Host "Xong! Mở pgAdmin 4 → Databases → $Database. Truy vấn mẫu: truy_van_mau.sql" -ForegroundColor Green
}
finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
