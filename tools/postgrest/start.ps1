# Chạy PostgREST: .\tools\postgrest\start.ps1  (cần libpq.dll từ thư mục bin của PostgreSQL)
$env:PATH = "C:\Program Files\PostgreSQL\19\bin;$env:PATH"
& "$PSScriptRoot\postgrest.exe" "$PSScriptRoot\postgrest.conf"
