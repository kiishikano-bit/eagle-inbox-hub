param(
    [int]$MaxWait = 60,
    [int]$RetentionDays = 7
)

$NodeExe = "C:\Program Files\nodejs\node.exe"
$JsScript = "C:\Users\Admin\.gemini\config\scripts\eagle-inbox-sync.js"

if (-not (Test-Path -LiteralPath $NodeExe)) {
    Write-Error "Node.js executable not found at $NodeExe"
    exit 1
}

& $NodeExe $JsScript --max-wait $MaxWait --retention-days $RetentionDays
exit $LASTEXITCODE
