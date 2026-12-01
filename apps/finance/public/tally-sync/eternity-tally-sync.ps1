<#
Eternity Finance -> TallyPrime live sync (Windows PowerShell 5.1 or newer, nothing to install).

Run it on a computer in your office that can reach TallyPrime. It asks Eternity Finance (over the internet, with your API key)
for vouchers posted since the last run and hands each one to TallyPrime's own local HTTP server (default http://localhost:9000).
Eternity never connects into your network. Nothing is changed in Eternity.

Setup (once):
  1. In TallyPrime press F1 (Help) > Settings > Connectivity: set "TallyPrime acts as" = Server or Both, port 9000. Open the company that should receive the vouchers.
  2. In Eternity Finance: Settings > Developer > API keys > make a key with access "vouchers:read" only. Copy it (shown once).
  3. Try it without touching Tally:   .\eternity-tally-sync.ps1 -Key efn_... -DryRun
  4. Run for real:                    .\eternity-tally-sync.ps1 -Key efn_...
     Keep it running, checking every 5 minutes:  .\eternity-tally-sync.ps1 -Key efn_... -Every 5
  If PowerShell refuses to run the file: powershell -ExecutionPolicy Bypass -File .\eternity-tally-sync.ps1 -Key efn_...

Settings (parameters, or environment variables ETERNITY_URL, ETERNITY_KEY, TALLY_URL, TALLY_COMPANY):
  -Url           https://finance.campustwin.org
  -Key           efn_...
  -Tally         http://localhost:9000
  -Company       exact company name in Tally (optional)
  -Since         2026-04-01T00:00:00Z   first run only: start from this posting time (default: everything)
  -CreateLedgers also create any missing ledgers (masters) before each voucher
  -DryRun        read from Eternity, write the XML into .\eternity-tally-dryrun\, send nothing, remember nothing
  -Max           stop after this many vouchers in one run
  -Every         keep running, checking every N minutes
  -State / -Log  where the position and the log are kept (defaults beside this script)
#>
param(
  [string]$Url = $(if ($env:ETERNITY_URL) { $env:ETERNITY_URL } else { 'https://finance.campustwin.org' }),
  [string]$Key = $env:ETERNITY_KEY,
  [string]$Tally = $(if ($env:TALLY_URL) { $env:TALLY_URL } else { 'http://localhost:9000' }),
  [string]$Company = $env:TALLY_COMPANY,
  [string]$Since,
  [switch]$CreateLedgers,
  [switch]$DryRun,
  [int]$Max = [int]::MaxValue,
  [int]$Every = 0,
  [string]$State,
  [string]$Log
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $State) { $State = Join-Path $dir 'eternity-tally-state.json' }
if (-not $Log) { $Log = Join-Path $dir 'eternity-tally-sync.log' }
$DryDir = Join-Path $dir 'eternity-tally-dryrun'
if ($Key -notmatch '^efn_[0-9a-f]{48}$') { Write-Error 'Set -Key (or ETERNITY_KEY) to your Eternity Finance API key (starts with efn_).'; exit 2 }

function Write-Log([string]$m) {
  $line = '{0} {1}' -f (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'), $m
  Write-Host $line
  try { Add-Content -Path $Log -Value $line -Encoding UTF8 } catch { }
}

function Esc($s) {
  if ($null -eq $s) { return '' }
  $t = [regex]::Replace([string]$s, '[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD]', '')
  return $t.Replace('&', '&amp;').Replace('<', '&lt;').Replace('>', '&gt;').Replace('"', '&quot;').Replace("'", '&apos;')
}
function Money($n) { return ([math]::Round([decimal]$n, 2)).ToString('0.00', [Globalization.CultureInfo]::InvariantCulture) }
function Prop($o, $name) { if ($o.PSObject.Properties.Name -contains $name) { return $o.$name } else { return $null } }

$VchType = @{ sales_invoice = 'Sales'; purchase_bill = 'Purchase'; receipt = 'Receipt'; payment = 'Payment'; contra = 'Contra'; journal = 'Journal'; credit_note = 'Credit Note'; debit_note = 'Debit Note'; opening = 'Journal'; closing = 'Journal' }
$GroupByRoot = @{ asset = 'Current Assets'; liability = 'Current Liabilities'; income = 'Indirect Incomes'; expense = 'Indirect Expenses'; equity = 'Capital Account' }

function Ledger-Of($l) {
  $n = Prop $l 'party_name'; if (-not $n) { $n = Prop $l 'account_name' }; if (-not $n) { $n = Prop $l 'account_code' }; if (-not $n) { $n = 'Suspense' }
  $n = ([string]$n).Trim(); if ($n.Length -gt 100) { $n = $n.Substring(0, 100) }
  return $n
}
function Group-Of($l) {
  $tg = Prop $l 'tally_group'; $root = Prop $l 'root_type'
  if (Prop $l 'party_name') {
    if ($tg -and ([string]$tg).Contains('Sundry')) { return $tg }
    if ($root -eq 'liability') { return 'Sundry Creditors' } else { return 'Sundry Debtors' }
  }
  if ($tg) { return $tg }
  if ($root -and $GroupByRoot.ContainsKey($root)) { return $GroupByRoot[$root] }
  return 'Suspense A/c'
}

# The same cursor the server hands out: "<posted-at microseconds>_<voucher id>".
function Cursor-Of($v) {
  $t = Prop $v 'posted_at'; if (-not $t) { $t = $v.created_at }
  $m = [regex]::Match([string]$t, '^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d(?::?\d\d)?)?$')
  if (-not $m.Success) { throw "Unreadable time on voucher $($v.id)" }
  $tz = $m.Groups[3].Value; if (-not $tz -or $tz -eq 'Z') { $tz = '+00:00' } elseif ($tz.Length -eq 3) { $tz = $tz + ':00' } elseif (-not $tz.Contains(':')) { $tz = $tz.Substring(0, 3) + ':' + $tz.Substring(3) }
  $dt = [DateTimeOffset]::ParseExact($m.Groups[1].Value + $tz, "yyyy-MM-dd'T'HH:mm:sszzz", [Globalization.CultureInfo]::InvariantCulture)
  $secs = [decimal]$dt.ToUnixTimeSeconds()
  $frac = $m.Groups[2].Value.PadRight(6, '0')
  return ('{0}_{1}' -f (($secs * 1000000 + [decimal]$frac).ToString('0')), $v.id)
}

function Envelope($report, $msgs) {
  $sv = ''; if ($Company) { $sv = "<STATICVARIABLES><SVCURRENTCOMPANY>$(Esc $Company)</SVCURRENTCOMPANY></STATICVARIABLES>" }
  return "<?xml version=`"1.0`" encoding=`"UTF-8`"?>`n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>$report</REPORTNAME>$sv</REQUESTDESC><REQUESTDATA>$msgs</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`n"
}

function Masters-Xml($v) {
  $seen = [ordered]@{}
  foreach ($l in $v.lines) { $n = Ledger-Of $l; if (-not $seen.Contains($n)) { $seen[$n] = Group-Of $l } }
  $msgs = ''
  foreach ($n in $seen.Keys) { $msgs += "<TALLYMESSAGE xmlns:UDF=`"TallyUDF`"><LEDGER NAME=`"$(Esc $n)`" ACTION=`"Create`"><NAME>$(Esc $n)</NAME><PARENT>$(Esc $seen[$n])</PARENT></LEDGER></TALLYMESSAGE>" }
  return Envelope 'All Masters' $msgs
}

function Voucher-Xml($v) {
  $vt = $VchType[[string]$v.kind]; if (-not $vt) { $vt = 'Journal' }
  $lines = @($v.lines | Where-Object { [decimal]$_.debit -gt 0 -or [decimal]$_.credit -gt 0 })
  if ($lines.Count -lt 2) { throw "Voucher $($v.id) has fewer than two entries" }
  $merged = [ordered]@{}
  foreach ($l in $lines) {
    $dr = [decimal]$l.debit -gt 0
    $name = Ledger-Of $l
    $k = $name + '|' + $(if ($dr) { 'D' } else { 'C' })
    $amt = if ($dr) { [decimal]$l.debit } else { [decimal]$l.credit }
    if ($merged.Contains($k)) { $merged[$k].amount += $amt } else { $merged[$k] = @{ ledger = $name; debit = $dr; amount = $amt } }
  }
  $entries = ''
  foreach ($e in $merged.Values) {
    $sign = if ($e.debit) { '-' } else { '' }
    $yn = if ($e.debit) { 'Yes' } else { 'No' }
    $entries += "<ALLLEDGERENTRIES.LIST><LEDGERNAME>$(Esc $e.ledger)</LEDGERNAME><ISDEEMEDPOSITIVE>$yn</ISDEEMEDPOSITIVE><AMOUNT>$sign$(Money $e.amount)</AMOUNT></ALLLEDGERENTRIES.LIST>"
  }
  $narr = (@((Prop $v 'reference'), (Prop $v 'narration')) | Where-Object { $_ }) -join ' - '
  if ($narr.Length -gt 500) { $narr = $narr.Substring(0, 500) }
  $guid = "eternity-finance-$($v.id)"
  $date = ([string]$v.date).Substring(0, 10).Replace('-', '')
  $msg = "<TALLYMESSAGE xmlns:UDF=`"TallyUDF`"><VOUCHER REMOTEID=`"$guid`" VCHTYPE=`"$(Esc $vt)`" ACTION=`"Create`" OBJVIEW=`"Accounting Voucher View`">" +
    "<DATE>$date</DATE><GUID>$guid</GUID><VOUCHERTYPENAME>$(Esc $vt)</VOUCHERTYPENAME><VOUCHERNUMBER>$(Esc (Prop $v 'number'))</VOUCHERNUMBER>" +
    "<NARRATION>$(Esc $narr)</NARRATION><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>$entries</VOUCHER></TALLYMESSAGE>"
  return Envelope 'Vouchers' $msg
}

function Read-Answer([string]$text) {
  function Num($tag) { $m = [regex]::Match($text, "<$tag>\s*(\d+)\s*</$tag>", 'IgnoreCase'); if ($m.Success) { [int]$m.Groups[1].Value } else { 0 } }
  $errors = Num 'ERRORS'; $created = Num 'CREATED'; $altered = Num 'ALTERED'
  $le = [regex]::Match($text, '<LINEERROR>([\s\S]*?)</LINEERROR>', 'IgnoreCase')
  $msg = if ($le.Success) { $le.Groups[1].Value.Trim() } elseif ($errors -gt 0) { 'Tally reported errors' } elseif ($created + $altered -eq 0) { 'Tally created nothing' } else { '' }
  return @{ ok = ($errors -eq 0 -and ($created + $altered) -gt 0); errors = $errors; created = $created; message = $msg }
}

function Post-Tally([string]$xml) {
  try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($xml)
    $r = Invoke-WebRequest -Uri $Tally -Method Post -Body $bytes -ContentType 'text/xml; charset=utf-8' -UseBasicParsing
    return Read-Answer ([Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray()))
  } catch {
    return @{ ok = $false; errors = 1; created = 0; message = "Cannot reach TallyPrime at $Tally ($($_.Exception.Message)). Is Tally open with the company loaded and the server on?" }
  }
}

function Get-Page([string]$uri) {
  $h = @{ Authorization = "Bearer $Key"; Accept = 'application/json' }
  for ($i = 1; $i -le 4; $i++) {
    try { return Invoke-RestMethod -Uri $uri -Headers $h -Method Get }
    catch {
      $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch { }
      if ($code -eq 429) { $w = 5; try { $w = [int]$_.Exception.Response.Headers['Retry-After'] } catch { }; Write-Log "Eternity asked us to slow down; waiting ${w}s"; Start-Sleep -Seconds $w; continue }
      if ($code -eq 0 -or $code -ge 500) { Write-Log "Eternity not reachable or answered $code; retrying"; Start-Sleep -Seconds (2 * $i); continue }
      throw "Eternity refused ($code): $($_.Exception.Message)"
    }
  }
  throw 'Eternity did not answer after four tries'
}

function Run-Once {
  $st = $null
  if (Test-Path $State) { try { $st = Get-Content $State -Raw | ConvertFrom-Json } catch { $st = $null } }
  $cursor = if ($st -and $st.cursor) { [string]$st.cursor } else { $null }
  $seen = 0; $sent = 0; $failed = 0; $stop = $false
  $base = $Url.TrimEnd('/') + '/api/v1'
  while (-not $stop) {
    $q = 'status=posted&lines=1&limit=50'
    if ($cursor) { $q += '&cursor=' + [uri]::EscapeDataString($cursor) } elseif ($Since) { $q += '&posted_since=' + [uri]::EscapeDataString($Since) }
    $page = Get-Page "$base/vouchers?$q"
    foreach ($v in @($page.data)) {
      if ($seen -ge $Max) { $stop = $true; break }
      $seen++
      try {
        $xml = Voucher-Xml $v
        if ($DryRun) {
          New-Item -ItemType Directory -Force -Path $DryDir | Out-Null
          [IO.File]::WriteAllText((Join-Path $DryDir "$($v.id).xml"), $xml, (New-Object Text.UTF8Encoding($false)))
          Write-Log "DRY RUN voucher $($v.id) $($v.kind) $($v.number) $($v.date): $(@($v.lines).Count) entries, XML written"
        } else {
          if ($CreateLedgers) { $m = Post-Tally (Masters-Xml $v); if (-not $m.ok -and $m.errors) { Write-Log "ledger note for voucher $($v.id): $($m.message)" } }
          $a = Post-Tally $xml
          if (-not $a.ok) { $failed++; Write-Log "FAILED voucher $($v.id) $($v.kind) $($v.number): $($a.message). Stopping so nothing is skipped; fix it in Tally (often a missing ledger: use -CreateLedgers) and run again."; $stop = $true; break }
          $sent++
          Write-Log "sent voucher $($v.id) $($v.kind) $($v.number) $($v.date)"
        }
      } catch { $failed++; Write-Log "FAILED voucher $($v.id): $($_.Exception.Message)"; $stop = $true; break }
      $cursor = Cursor-Of $v
      if (-not $DryRun) { @{ cursor = $cursor; at = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json | Set-Content -Path $State -Encoding UTF8 }
    }
    if ($stop) { break }
    if (-not $page.next_cursor) { break }
    $cursor = [string]$page.next_cursor
    if (-not $DryRun) { @{ cursor = $cursor; at = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json | Set-Content -Path $State -Encoding UTF8 }
  }
  Write-Log "$(if ($DryRun) { 'dry run' } else { 'run' }) finished: $seen read, $sent sent, $failed failed"
  return $failed
}

while ($true) {
  $failed = 0
  try { $failed = Run-Once } catch { Write-Log "ERROR $($_.Exception.Message)"; $failed = 1 }
  if ($Every -le 0) { if ($failed) { exit 1 } else { break } }
  Start-Sleep -Seconds ($Every * 60)
}
