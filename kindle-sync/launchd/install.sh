#!/bin/zsh
# Install / refresh the daily Kindle → Notion sync (21:30 every day).
# Usage: ./launchd/install.sh          (apply mode)
#        ./launchd/install.sh --uninstall
set -euo pipefail
LABEL=dev.book-tracker.kindle-sync
PLIST=~/Library/LaunchAgents/$LABEL.plist
DIR=${0:A:h:h}
NODE=$(command -v node)
if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout gui/$(id -u)/$LABEL 2>/dev/null || true
  mv -f "$PLIST" "$PLIST.disabled" 2>/dev/null || true
  echo "uninstalled ($PLIST.disabled kept)"; exit 0
fi
mkdir -p ~/Library/Logs/book-tracker
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>$NODE</string><string>--no-warnings</string>
    <string>$DIR/sync.mjs</string><string>--apply</string>
  </array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>21</integer><key>Minute</key><integer>30</integer></dict>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/book-tracker/launchd.out</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/book-tracker/launchd.err</string>
</dict></plist>
PL
launchctl bootout gui/$(id -u)/$LABEL 2>/dev/null || true
launchctl bootstrap gui/$(id -u) "$PLIST"
echo "installed: $PLIST (daily 21:30, log ~/Library/Logs/book-tracker/kindle-sync.log)"
