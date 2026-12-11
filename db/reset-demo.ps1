<#
  Làm mới dữ liệu vận hành demo (xe, phiên gửi xe, lịch sử 24h) về thời điểm hiện tại.
  Chạy trước buổi demo:  .\db\reset-demo.ps1        (psql sẽ hỏi mật khẩu postgres)
#>
param(
  [string]$Database = 'parkgo',
  [string]$User = 'postgres',
  [string]$DbHost = 'localhost',
  [int]$Port = 5432
)
$ErrorActionPreference = 'Stop'

$psql = (Get-Command psql -ErrorAction SilentlyContinue).Source
if (-not $psql) {
  $psql = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $psql) { throw 'Không tìm thấy psql.exe — cài PostgreSQL hoặc thêm thư mục bin vào PATH' }

& $psql -h $DbHost -p $Port -U $User -d $Database -f "$PSScriptRoot\reset_demo_ops.sql"
if ($LASTEXITCODE -ne 0) { throw 'Làm mới dữ liệu demo thất bại — dữ liệu cũ được giữ nguyên' }
Write-Host 'Xong. Dashboard, nhật ký và phí tạm tính đã tính lại theo giờ hiện tại.'
