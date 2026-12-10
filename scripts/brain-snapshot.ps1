param(
    [Parameter(Position = 0)]
    [ValidateSet("init", "status", "diff", "log", "commit")]
    [string]$Action = "status",

    [Parameter(Position = 1)]
    [string]$Message = "",

    [int]$Limit = 10
)

$ErrorActionPreference = "Stop"

$WorkTree = if (-not [string]::IsNullOrWhiteSpace($env:AGENTIC_BRAIN_VAULT)) {
    $env:AGENTIC_BRAIN_VAULT
} else {
    Join-Path $HOME "Agentic-Brain"
}

$GitDir = if (-not [string]::IsNullOrWhiteSpace($env:AGENTIC_BRAIN_GIT_DIR)) {
    $env:AGENTIC_BRAIN_GIT_DIR
} else {
    Join-Path $HOME ".agentic-brain-git"
}

if (-not (Test-Path -LiteralPath $WorkTree)) {
    Write-Error "Vault work-tree not found: $WorkTree"
    exit 1
}

if (Test-Path -LiteralPath (Join-Path $WorkTree ".git")) {
    Write-Error "SAFETY STOP: .git detected inside vault ($WorkTree\.git). Remove it to avoid cloud-sync corruption."
    exit 1
}

if ($Action -eq "init") {
    if (-not (Test-Path -LiteralPath $GitDir)) {
        & git init --bare $GitDir
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } else {
        Write-Output "External git directory already exists: $GitDir"
    }

    & git --git-dir=$GitDir config core.bare false
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    & git --git-dir=$GitDir config status.showUntrackedFiles all
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    $infoDir = Join-Path $GitDir "info"
    New-Item -ItemType Directory -Force -Path $infoDir | Out-Null
    $excludeFile = Join-Path $infoDir "exclude"
    if (-not (Test-Path -LiteralPath $excludeFile) -or -not (Select-String -Path $excludeFile -SimpleMatch ".obsidian/" -Quiet)) {
        $excludeBlock = @(
            "# Agentic-Brain external git exclude",
            ".obsidian/",
            "*.tmp-*",
            "desktop.ini",
            ".DS_Store",
            "Thumbs.db"
        ) -join [Environment]::NewLine
        Add-Content -Path $excludeFile -Value $excludeBlock -Encoding UTF8
    }

    Write-Output "External Git initialized at: $GitDir (work-tree: $WorkTree)"
    exit 0
}

if (-not (Test-Path -LiteralPath $GitDir)) {
    Write-Error "External git directory not found: $GitDir. Run '.\scripts\brain-snapshot.ps1 init' first."
    exit 1
}

switch ($Action) {
    "status" {
        & git --git-dir=$GitDir --work-tree=$WorkTree status -sb
        exit $LASTEXITCODE
    }
    "diff" {
        & git --git-dir=$GitDir --work-tree=$WorkTree diff
        exit $LASTEXITCODE
    }
    "log" {
        & git --git-dir=$GitDir --work-tree=$WorkTree log -n $Limit --oneline --decorate
        exit $LASTEXITCODE
    }
    "commit" {
        & git --git-dir=$GitDir --work-tree=$WorkTree add -A
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

        & git --git-dir=$GitDir --work-tree=$WorkTree diff --cached --quiet
        if ($LASTEXITCODE -eq 0) {
            Write-Output "No vault changes to commit."
            exit 0
        }

        $commitMsg = if ([string]::IsNullOrWhiteSpace($Message)) {
            "chore: vault snapshot $(Get-Date -Format 'yyyy-MM-dd HH:mm')"
        } else {
            $Message
        }

        & git --git-dir=$GitDir --work-tree=$WorkTree commit -m $commitMsg
        exit $LASTEXITCODE
    }
}
