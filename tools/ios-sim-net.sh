#!/bin/bash
# Cut the iOS Simulator (and everything on this Mac) off from one host, or restore it: the offline iOS smoke
# (tools/ios-sim-smoke.mjs OFFLINE=1, specs/017-offline-play). Uses the macOS packet filter; safaridriver on
# localhost keeps working. Usage: tools/ios-sim-net.sh on|off <host>
set -euo pipefail
case "${1:-}" in
  on)
    host="${2:?host}"
    ips=$( (dig +short A "$host"; dig +short AAAA "$host") | grep -E '^[0-9a-f.:]+$' | tr '\n' ' ')
    [ -n "$ips" ] || { echo "no addresses for $host" >&2; exit 1; }
    echo "block drop out quick from any to { $ips }" > /tmp/wizwar-offline.pf
    sudo pfctl -E -f /tmp/wizwar-offline.pf 2>/dev/null
    echo "blocked $host ($ips)"
    ;;
  off)
    sudo pfctl -f /etc/pf.conf 2>/dev/null
    sudo pfctl -d 2>/dev/null || true
    echo "restored"
    ;;
  *)
    echo "usage: $0 on|off <host>" >&2
    exit 2
    ;;
esac
