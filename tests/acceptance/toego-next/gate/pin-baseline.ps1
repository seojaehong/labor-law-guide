param(
    [string]$SourceRepo = 'D:/Users/iceam/dev/_wt/toego-next',
    [string]$BaselineTree = 'D:/Users/iceam/dev/_wt/toego-baseline-1bcb6f0f'
)

$ErrorActionPreference = 'Stop'
$commit = '1bcb6f0fa0d87aca59a3f3ee2080c18d74132f5e'

function Read-Git([string]$Tree, [string[]]$GitArgs) {
    $result = & git --no-optional-locks -c "safe.directory=$($Tree.Replace('\','/'))" -C $Tree @GitArgs
    if ($LASTEXITCODE -ne 0) { throw "git $($GitArgs -join ' ') failed in $Tree" }
    return $result
}

function Assert-Pin {
    $top = Read-Git $BaselineTree @('rev-parse', '--show-toplevel')
    if ((Resolve-Path -LiteralPath $top).Path -ne (Resolve-Path -LiteralPath $BaselineTree).Path) {
        throw "Expected a separate worktree at $BaselineTree"
    }
    $head = Read-Git $BaselineTree @('rev-parse', '--verify', 'HEAD')
    $branch = Read-Git $BaselineTree @('rev-parse', '--abbrev-ref', 'HEAD')
    if ($head -cne $commit -or $branch -cne 'HEAD') { throw "Unexpected baseline: $head ($branch)" }
    $status = Read-Git $BaselineTree @('status', '--porcelain', '--untracked-files=all')
    $status = @($status | Where-Object { $_ -and $_ -cne '?? ci.err' })
    if ($status) { throw "Baseline is dirty: $($status -join [Environment]::NewLine)" }
}

if (!(Test-Path -LiteralPath $BaselineTree)) {
    Read-Git $SourceRepo @('worktree', 'add', '--detach', $BaselineTree, $commit)
}
Assert-Pin

# This worktree resolves its own installed dependencies.
if (!(Test-Path -LiteralPath (Join-Path $BaselineTree 'node_modules') -PathType Container)) {
    throw "Install dependencies in the pinned worktree before running the gate."
}
Assert-Pin
Write-Output "QA_BASELINE_ROOT=$((Resolve-Path -LiteralPath $BaselineTree).Path)"
Write-Output "HEAD=$commit"
