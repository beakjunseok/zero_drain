# ESP32 실험 기록기와 통신한다. cmd.txt의 명령을 보내고 받은 줄을 log.txt에 시각과 함께 남긴다.
# "auto N": N번 측정. 저항을 대고 떼는 순간을 소리로 알린다.
$dir = $PSScriptRoot; $log = "$dir\log.txt"; $cmdFile = "$dir\cmd.txt"
$utf8 = New-Object Text.UTF8Encoding $false
function Log($s) { [IO.File]::AppendAllText($log, "$(Get-Date -Format 'HH:mm:ss') $s`n", $utf8) }
$voice = $null
try { Add-Type -AssemblyName System.Speech; $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $ko = $voice.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq 'ko-KR' } | Select-Object -First 1
  if ($ko) { $voice.SelectVoice($ko.VoiceInfo.Name); Log "VOICE $($ko.VoiceInfo.Name)" } else { $voice = $null; Log 'VOICE none, beep only' } } catch { $voice = $null; Log 'VOICE error, beep only' }
function Say($s) { if ($voice) { $voice.SpeakAsyncCancelAll(); [void]$voice.SpeakAsync($s) } }
$p = New-Object System.IO.Ports.SerialPort 'COM8',115200
$p.Encoding = [Text.Encoding]::UTF8; $p.DtrEnable = $false; $p.RtsEnable = $false
try { $p.Open() } catch { Log "PORT_ERROR $($_.Exception.Message)"; exit 1 }
Log 'BRIDGE_READY'
$alarmAt = [datetime]::MinValue; $buffer = ''; $left = 0; $tries = 0; $sendAt = $null; $touchAt = $null
try { while ($true) {
  if (Test-Path $cmdFile) {
    $c = [IO.File]::ReadAllText($cmdFile).Trim(); Remove-Item $cmdFile
    if ($c -eq 'quit') { break }
    elseif ($c -match '^auto (\d+)$') { $left = [int]$Matches[1]; $tries = $left + 3; Say '측정을 시작합니다. 저항 선을 잡고 준비하세요.'; $sendAt = (Get-Date).AddSeconds(7) }
    elseif ($c -match '^say (.+)$') { [console]::Beep(1000,300); Say $Matches[1] }
    else { if ($c -eq 'x') { $left = 0; $sendAt = $null; $touchAt = $null }; $p.Write("$c`n"); Log "SENT $c" }
  }
  if ($sendAt -and (Get-Date) -ge $sendAt) { $sendAt = $null; $tries--; $p.Write("m`n"); Log 'SENT m' }
  if ($touchAt -and (Get-Date) -ge $touchAt) { $touchAt = $null; [console]::Beep(1000,300); Say '지금 대세요' }
  $buffer += $p.ReadExisting()
  while (($i = $buffer.IndexOf("`n")) -ge 0) {
    $line = $buffer.Substring(0,$i).Trim(); $buffer = $buffer.Substring($i+1)
    if (-not $line) { continue }
    Log $line
    if ($line -match '2초쯤 기다렸다가') { $touchAt = (Get-Date).AddSeconds(2.5) }
    elseif ($line -match '지금 떼세요') { 1..3 | ForEach-Object { [console]::Beep(2200,120) }; Say '떼세요'; $alarmAt = Get-Date }
    elseif ($line -match '바로 떼세요|저항을 떼세요!') { [console]::Beep(2200,120); if (((Get-Date) - $alarmAt).TotalSeconds -ge 4) { Say '바로 떼세요'; $alarmAt = Get-Date } }
    elseif ($line -match '^저장:') { $left--; if ($left -gt 0) { Say '저장했습니다. 일 분 쉽니다.' } else { Say '저장했습니다. 측정이 끝났습니다.' } }
    elseif ($line -match '이번 값은 버립니다') { $touchAt = $null; Say '실패했습니다. 저항을 떼세요. 일 분 뒤 다시 합니다.' }
    elseif ($line -match '^1분 쉬었습니다' -and $left -gt 0) { if ($tries -gt 0) { Say '곧 다시 측정합니다. 준비하세요.'; $sendAt = (Get-Date).AddSeconds(5) } else { $left = 0; Log 'AUTO_GAVE_UP' } }
    elseif ($line -match '★.*(측정할 수 없|이미 전류|전압이)') { $left = 0; $touchAt = $null; Log 'AUTO_STOPPED' }
  }
  Start-Sleep -Milliseconds 50
} } catch { Log "BRIDGE_ERROR $($_.Exception.Message)" } finally { if ($p.IsOpen) { $p.Close() }; Log 'BRIDGE_CLOSED' }
