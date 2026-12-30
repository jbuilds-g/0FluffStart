<#
.SYNOPSIS
    Creates a clean zip archive of the 0FluffStart codebase (well under 100 MB)
    without deleting or modifying any files in the repository.

.PARAMETER OutputPath
    Destination path for the zip file. Defaults to ..\0fluffstart-code.zip
    (one folder above the repo root so it isn't placed inside the repository).

.EXAMPLE
    .\scripts\zip_codebase.ps1
    .\scripts\zip_codebase.ps1 -OutputPath "$env:USERPROFILE\Desktop\0fluffstart-code.zip"
#>
param(
    [string]$OutputPath = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if ([string]::IsNullOrWhiteSpace($OutputPath)) {
    $OutputPath = Join-Path (Split-Path $RepoRoot -Parent) "0fluffstart-code.zip"
}

$ExcludedDirs = @(
    ".git",
    "dist",
    "node_modules",
    ".vscode",
    ".idea",
    "__pycache__"
)

$ExcludedExtensions = @(
    ".zip",
    ".tar",
    ".gz",
    ".7z",
    ".rar",
    ".gif",
    ".webm",
    ".mp4",
    ".mkv"
)

$ExcludedFileNames = @(
    ".DS_Store",
    "Thumbs.db"
)

$ExcludedDirSet = [System.Collections.Generic.HashSet[string]]::new(
    [string[]]$ExcludedDirs,
    [System.StringComparer]::OrdinalIgnoreCase
)
$ExcludedExtSet = [System.Collections.Generic.HashSet[string]]::new(
    [string[]]$ExcludedExtensions,
    [System.StringComparer]::OrdinalIgnoreCase
)
$ExcludedFileSet = [System.Collections.Generic.HashSet[string]]::new(
    [string[]]$ExcludedFileNames,
    [System.StringComparer]::OrdinalIgnoreCase
)

$OutputFullPath = [System.IO.Path]::GetFullPath($OutputPath)
if (Test-Path -LiteralPath $OutputFullPath) {
    Remove-Item -LiteralPath $OutputFullPath -Force
}

$OutputDir = Split-Path $OutputFullPath -Parent
if (-not (Test-Path -LiteralPath $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$PrefixLength = $RepoRoot.TrimEnd('\', '/').Length + 1
$IncludedCount = 0
$SkippedCount = 0
$IncludedBytes = [int64]0

$Archive = [System.IO.Compression.ZipFile]::Open($OutputFullPath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    $Stack = [System.Collections.Generic.Stack[string]]::new()
    $Stack.Push($RepoRoot)

    while ($Stack.Count -gt 0) {
        $CurrentDir = $Stack.Pop()

        foreach ($Dir in [System.IO.Directory]::EnumerateDirectories($CurrentDir)) {
            $DirName = [System.IO.Path]::GetFileName($Dir)
            if ($ExcludedDirSet.Contains($DirName)) {
                continue
            }
            $Stack.Push($Dir)
        }

        foreach ($File in [System.IO.Directory]::EnumerateFiles($CurrentDir)) {
            if ($File.Equals($OutputFullPath, [System.StringComparison]::OrdinalIgnoreCase)) {
                $SkippedCount++
                continue
            }

            $FileName = [System.IO.Path]::GetFileName($File)
            $Ext = [System.IO.Path]::GetExtension($File)

            if ($ExcludedFileSet.Contains($FileName) -or $ExcludedExtSet.Contains($Ext)) {
                $SkippedCount++
                continue
            }

            $RelativePath = $File.Substring($PrefixLength).Replace('\', '/')
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $Archive,
                $File,
                $RelativePath,
                [System.IO.Compression.CompressionLevel]::Optimal
            )

            $IncludedCount++
            $IncludedBytes += (Get-Item -LiteralPath $File -Force).Length
        }
    }
}
finally {
    $Archive.Dispose()
}

$ZipBytes = (Get-Item -LiteralPath $OutputFullPath).Length
$UncompressedMB = [math]::Round($IncludedBytes / 1MB, 2)
$ZipMB = [math]::Round($ZipBytes / 1MB, 2)

Write-Host "Created: $OutputFullPath"
Write-Host "Files included: $IncludedCount ($UncompressedMB MB uncompressed)"
Write-Host "Files skipped (non-excluded dirs): $SkippedCount"
Write-Host "Final zip size: $ZipMB MB"
