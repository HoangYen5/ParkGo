<#
.SYNOPSIS
  Nạp CSDL ParkGo 3D vào PostgreSQL + PostGIS cài trên máy (Windows) và tạo file sao lưu để chia sẻ.

.EXAMPLE
  .\db\setup-local.ps1                 # tạo database "parkgo", nạp dữ liệu, xuất db\share\parkgo.backup
  .\db\setup-local.ps1 -Recreate       # xóa database cũ rồi tạo lại không hỏi
  .\db\setup-local.ps1 -NoBackup       # không xuất file sao lưu

  Mật khẩu: script hỏi mật khẩu user "postgres" (đặt lúc cài PostgreSQL) — không lưu lại ở đâu.
#>
param(
  [string]$Database = 'parkgo',
  [string]$User = 'postgres',
  [string]$DbHost = 'localhost',
  [int]$Port = 5432,
  [switch]$Recreate,
  [switch]$NoBackup
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$env:PGCLIENTENCODING = 'UTF8'
$env:PGOPTIONS = '-c client_min_messages=warning'   # ẩn NOTICE
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Find-PgBin {
  $cmd = Get-Command psql.exe -ErrorAction SilentlyContinue
  if ($cmd) { return Split-Path $cmd.Source }
  $dirs = Get-ChildItem 'C:\Program Files\PostgreSQL' -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path "$($_.FullName)\bin\psql.exe" } |
    Sort-Object { [int]($_.Name -replace '\D', '') } -Descending
  if (-not $dirs) { throw 'Không tìm thấy PostgreSQL (psql.exe). Hãy cài PostgreSQL trước.' }
  return "$($dirs[0].FullName)\bin"
}

$bin = Find-PgBin
$psql = Join-Path $bin 'psql.exe'
$pgDump = Join-Path $bin 'pg_dump.exe'
$conn = @('-h', $DbHost, '-p', $Port, '-U', $User, '-w')

function Invoke-Psql([string]$db, [string[]]$extra) {
  & $psql @conn -d $db -v ON_ERROR_STOP=1 @extra
  if ($LASTEXITCODE -ne 0) { throw "psql lỗi (mã $LASTEXITCODE)" }
}
function Get-Scalar([string]$db, [string]$sql) {
  $r = & $psql @conn -d $db -tAc $sql
  if ($LASTEXITCODE -ne 0) { throw "Không truy vấn được: $sql" }
  return "$r".Trim()
}

Write-Host "PostgreSQL: $bin" -ForegroundColor Cyan

# Mật khẩu chỉ giữ trong biến môi trường của tiến trình này
$hadPassword = [bool]$env:PGPASSWORD
if (-not $hadPassword) {
  $sec = Read-Host "Mật khẩu PostgreSQL của user '$User'" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
  $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

try {
  Write-Host "Phiên bản: $(Get-Scalar 'postgres' 'SHOW server_version')"

  $postgis = Get-Scalar 'postgres' "SELECT default_version FROM pg_available_extensions WHERE name = 'postgis'"
  if (-not $postgis) {
    throw 'PostgreSQL chưa có PostGIS. Cài "PostGIS bundle" đúng phiên bản PostgreSQL (Stack Builder hoặc https://download.osgeo.org/postgis/windows/) rồi chạy lại.'
  }
  Write-Host "PostGIS sẵn có: $postgis" -ForegroundColor Green

  $exists = Get-Scalar 'postgres' "SELECT 1 FROM pg_database WHERE datname = '$Database'"
  if ($exists) {
    if (-not $Recreate) {
      $ans = Read-Host "Database '$Database' đã tồn tại. Xóa và nạp lại từ đầu? (y/N)"
      if ($ans -notmatch '^(y|yes|c|co)$') { Write-Host 'Đã hủy, không thay đổi gì.'; return }
    }
    Write-Host "Xóa database cũ '$Database'…" -ForegroundColor Yellow
    Invoke-Psql 'postgres' @('-q', '-c', "DROP DATABASE `"$Database`" WITH (FORCE)")
  }
  Invoke-Psql 'postgres' @('-q', '-c', "CREATE DATABASE `"$Database`" ENCODING 'UTF8' TEMPLATE template0")
  Write-Host "Đã tạo database '$Database'" -ForegroundColor Green

  $files = @(Get-ChildItem "$root\sql\*.sql" | Sort-Object Name) + @(Get-ChildItem "$root\seed\*.sql" | Sort-Object Name)
  foreach ($f in $files) {
    $t = [Diagnostics.Stopwatch]::StartNew()
    Invoke-Psql $Database @('-q', '-X', '-f', $f.FullName) | Out-Null
    Write-Host ("  ✔ {0,-28} {1,6} ms" -f $f.Name, $t.ElapsedMilliseconds)
  }

  Write-Host "`nTổng quan:" -ForegroundColor Cyan
  Invoke-Psql $Database @('-x', '-c', 'SELECT * FROM baocao.tong_quan')
  # Tham số dòng lệnh chỉ dùng ASCII (PowerShell 5.1 truyền theo mã ANSI)
  Invoke-Psql $Database @('-tA', '-c', "SELECT 'Topology connected=' || (net.topology_report() ->> 'connected') || ', engine=' || (net.topology_report() ->> 'engine')")

  # Tự kiểm tra: so sánh bộ máy tìm đường + chạy toàn bộ truy vấn mẫu trong giao dịch ROLLBACK (không đổi dữ liệu)
  $log = Join-Path $root 'kiem_tra_ketqua.txt'
  $ErrorActionPreference = 'Continue'
  & $psql @conn -d $Database -X -v ON_ERROR_STOP=1 -f "$root\queries\kiem_tra.sql" `
      -c 'BEGIN' -f "$root\queries\truy_van_mau.sql" -c 'ROLLBACK' 2>&1 |
    ForEach-Object { "$_" } | Out-File -FilePath $log -Encoding utf8
  $code = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($code -ne 0) { Write-Warning "Truy vấn kiểm tra có lỗi — xem $log" }
  else { Write-Host "Kiểm tra truy vấn mẫu: OK (chi tiết: $log)" -ForegroundColor Green }

  if (-not $NoBackup) {
    $out = Join-Path $root 'share\parkgo.backup'
    New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
    & $pgDump @conn -d $Database -Fc -Z 9 -f $out
    if ($LASTEXITCODE -ne 0) { throw 'pg_dump lỗi' }
    Write-Host ("`nĐã xuất file sao lưu: {0} ({1:N1} MB)" -f $out, ((Get-Item $out).Length / 1MB)) -ForegroundColor Green

    # Đóng gói để gửi bạn bè: backup + role + script khôi phục + hướng dẫn + truy vấn mẫu
    $share = Split-Path $out
    Copy-Item (Join-Path $root 'queries\truy_van_mau.sql') $share -Force
    $zip = Join-Path (Split-Path $root) 'ParkGo3D_CSDL.zip'
    Compress-Archive -Path "$share\*" -DestinationPath $zip -Force
    Write-Host ("Gói chia sẻ: {0} ({1:N1} MB) — gửi file này cho bạn bè" -f $zip, ((Get-Item $zip).Length / 1MB)) -ForegroundColor Green
  }

  Write-Host "`nXong! Mở pgAdmin 4 → Servers → PostgreSQL → Databases → $Database." -ForegroundColor Green
  Write-Host "Truy vấn mẫu: $root\queries\truy_van_mau.sql (Tools → Query Tool → Open File)."
}
finally {
  if (-not $hadPassword) { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
}
