param(
  [Parameter(Mandatory = $true)][string]$BaseUrl,
  [Parameter(Mandatory = $true)][string]$Key,
  [string]$MessageId = "<demo-001@caldova>"
)
$ErrorActionPreference = "Stop"
$sampleDirectory = Join-Path $PSScriptRoot "..\sample-documents\nordmarsch-inputs"
$types = @{
  ".docx" = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ".xlsx" = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ".pdf" = "application/pdf"
  ".zip" = "application/zip"
}
$files = @(Get-ChildItem -LiteralPath $sampleDirectory -File | Where-Object { $types.ContainsKey($_.Extension.ToLowerInvariant()) -and $_.Name -ne "nordmarsch-seed-data.zip" } | Sort-Object Name | ForEach-Object {
  @{
    name = $_.Name
    contentType = $types[$_.Extension.ToLowerInvariant()]
    size = $_.Length
    contentBytes = [Convert]::ToBase64String([IO.File]::ReadAllBytes($_.FullName))
  }
})
if ($files.Count -eq 0) { throw "No input documents found in sample-documents\nordmarsch-inputs." }
$payload = @{
  source = "email"
  internetMessageId = $MessageId
  from = "AndreL@Caldova27253403.OnMicrosoft.com"
  to = "atlas-intake@alpenkreuz.ch"
  cc = ""
  subject = "Weserstein Versicherung AG - Property Cat XoL 1.1.2027 - Lead quote request - UMR B9999MRB2701401"
  receivedAt = [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")
  umr = "B9999MRB2701401"
  body = "<html><body>Demo renewal submission. Please review the attachments.</body></html>"
  files = $files
} | ConvertTo-Json -Depth 8 -Compress
$bytes = [Text.Encoding]::UTF8.GetBytes($payload)
if ($bytes.Length -gt 30 * 1024 * 1024) { throw "JSON payload exceeds 30 MB, including base64 overhead." }
Invoke-RestMethod -Uri "$($BaseUrl.TrimEnd('/'))/api/intake/submissions" -Method Post `
  -Headers @{ "x-atlas-intake-key" = $Key } -ContentType "application/json; charset=utf-8" -Body $bytes | ConvertTo-Json -Depth 8
