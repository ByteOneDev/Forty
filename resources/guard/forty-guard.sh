#!/bin/sh
# Forty's guard: the only part of Forty that runs as root.
#
#   block              put the AI sites of the installed list in /etc/hosts
#   unblock            take them out again (refused during an exam)
#   exam-start S PID   cut internet for S seconds (10-28800), or until process PID ends
#   exam-stop          give internet back
#
# It reads no environment variable and only trusts its root-owned list,
# checking every line. Installed by Forty in /Library/PrivilegedHelperTools.
set -eu
umask 022

HOSTS=/etc/hosts
LIST=/Library/PrivilegedHelperTools/forty-guard.hosts
STATE=/var/run/forty-guard
REQUIRE_ROOT=1
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
ANCHOR=com.apple/forty
TICK=1
HOST_PATTERN='^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
BEGIN='# >>> Forty: AI block >>>'
END='# <<< Forty: AI block <<<'

die() {
  code=$1
  shift
  printf '%s\n' "$*" >&2
  exit "$code"
}

if [ "$REQUIRE_ROOT" = 1 ] && [ "$(id -u)" != 0 ]; then
  die 1 "Il faut être administrateur."
fi

# Digits only, no leading zero (sh arithmetic would read 010 as octal).
is_number() {
  case "$1" in
    '' | *[!0-9]* | 0?*) return 1 ;;
    *) return 0 ;;
  esac
}

# Exactly zero blocks, or one BEGIN followed by one END. Anything else: touch nothing.
check_hosts() {
  awk -v b="$BEGIN" -v e="$END" '
    $0 == b { nb++; if (ne != nb - 1) bad = 1 }
    $0 == e { ne++; if (ne != nb) bad = 1 }
    END { if (bad || nb != ne || nb > 1) exit 1 }
  ' "$HOSTS" || die 4 "Le fichier /etc/hosts a un bloc Forty abîmé. Enlève les lignes Forty à la main."
}

without_block() {
  awk -v b="$BEGIN" -v e="$END" '$0 == b { skip = 1; next } $0 == e { skip = 0; next } !skip' "$HOSTS"
}

install_hosts() {
  chmod 644 "$1"
  if [ "$(id -u)" = 0 ]; then chown root:wheel "$1"; fi
  mv -f "$1" "$HOSTS"
}

flush_dns() {
  dscacheutil -flushcache >/dev/null 2>&1 || true
  killall -HUP mDNSResponder >/dev/null 2>&1 || true
}

do_block() {
  [ -s "$LIST" ] || die 6 "La liste des sites est abîmée."
  set +e
  grep -Evq "$HOST_PATTERN" "$LIST"
  rc=$?
  set -e
  [ "$rc" = 1 ] || die 6 "La liste des sites est abîmée."
  check_hosts
  tmp="$HOSTS.forty-tmp"
  without_block >"$tmp"
  {
    printf '%s\n' "$BEGIN" "# Added by Forty. To remove it: Forty > Reglages > Sites d'IA."
    while IFS= read -r h || [ -n "$h" ]; do
      printf '0.0.0.0 %s\n:: %s\n' "$h" "$h"
    done <"$LIST"
    printf '%s\n' "$END"
  } >>"$tmp"
  install_hosts "$tmp"
  flush_dns
}

do_unblock() {
  check_hosts
  if grep -qxF "$BEGIN" "$HOSTS"; then
    tmp="$HOSTS.forty-tmp"
    without_block >"$tmp"
    install_hosts "$tmp"
  fi
  flush_dns
}

stop_exam() {
  pfctl -a "$ANCHOR" -F all >/dev/null 2>&1 || true
  if [ -f "$STATE/token" ]; then
    token=$(cat "$STATE/token")
    if is_number "$token"; then pfctl -X "$token" >/dev/null 2>&1 || true; fi
  fi
  rm -f "$STATE/token" "$STATE/until" "$STATE/pf.rules" "$STATE/watchdog"
}

save_token() {
  token=$(printf '%s\n' "$1" | sed -n 's/^Token : \([0-9][0-9]*\).*/\1/p' | head -n 1)
  if [ -n "$token" ]; then printf '%s\n' "$token" >"$STATE/token"; fi
}

pf_failed() {
  stop_exam
  die 5 "Le pare-feu n'a pas démarré."
}

do_exam_start() {
  if [ $# -ne 2 ] || ! is_number "$1" || ! is_number "$2" || [ ${#1} -gt 5 ] || [ ${#2} -gt 10 ]; then
    die 2 "Durée ou numéro invalide."
  fi
  secs=$1
  pid=$2
  if [ "$secs" -lt 10 ] || [ "$secs" -gt 28800 ] || [ "$pid" -lt 2 ]; then
    die 2 "Durée ou numéro invalide."
  fi
  stop_exam
  mkdir -p "$STATE"
  chmod 755 "$STATE"
  out=''
  # Killed half-way (e.g. a timeout): undo everything, internet stays on.
  trap '[ -n "$out" ] && save_token "$out"; stop_exam; exit 1' INT TERM HUP

  # Record the exam and start the watchdog BEFORE touching pf, so a cut never exists without them.
  id="$(($(date +%s) + secs)) $pid"
  printf '%s\n' "$id" >"$STATE/until"
  # No inherited input or output: whoever called us does not wait for the watchdog.
  /bin/sh "$0" watchdog "$id" </dev/null >/dev/null 2>&1 &
  i=0
  while [ "$(cat "$STATE/watchdog" 2>/dev/null || true)" != "$id" ]; do
    i=$((i + 1))
    if [ "$i" -gt 50 ]; then
      stop_exam
      die 5 "La sécurité de l'examen n'a pas démarré."
    fi
    sleep 0.1
  done

  printf '%s\n' \
    'pass out quick on lo0 all' \
    'pass out quick inet proto udp from any port 68 to any port 67' \
    'block drop out quick all' >"$STATE/pf.rules"
  pfctl -a "$ANCHOR" -f "$STATE/pf.rules" >/dev/null 2>&1 || pf_failed
  out=$(pfctl -E 2>&1 || true)
  save_token "$out"
  rules=$(pfctl -a "$ANCHOR" -sr 2>/dev/null || true)
  main=$(pfctl -sr 2>/dev/null || true)
  info=$(pfctl -si 2>/dev/null || true)
  case "$rules" in *'block drop out quick all'*) ;; *) pf_failed ;; esac
  # Our anchor only counts if the main ruleset calls com.apple/* (macOS's /etc/pf.conf does).
  printf '%s\n' "$main" | grep -Eq '^anchor "com\.apple/\*"' || pf_failed
  case "$info" in *'Status: Enabled'*) ;; *) pf_failed ;; esac
  trap - INT TERM HUP
}

# Gives internet back at the deadline, or as soon as Forty's process is gone.
# Leaves quietly when the exam was stopped or replaced.
do_watchdog() {
  [ $# -eq 1 ] || exit 2
  id=$1
  end=${id% *}
  pid=${id#* }
  is_number "$end" && is_number "$pid" || exit 2
  # Forty's session may end (logout, terminal closed): keep watching.
  trap '' HUP
  [ "$(cat "$STATE/until" 2>/dev/null || true)" = "$id" ] || exit 0
  printf '%s\n' "$id" >"$STATE/watchdog"
  while :; do
    [ "$(cat "$STATE/until" 2>/dev/null || true)" = "$id" ] || exit 0
    if [ "$(date +%s)" -ge "$end" ] || ! kill -0 "$pid" 2>/dev/null; then
      stop_exam
      exit 0
    fi
    sleep "$TICK"
  done
}

verb=${1:-}
if [ $# -gt 0 ]; then shift; fi
case "$verb" in
  block)
    [ $# -eq 0 ] || die 2 "Commande inconnue."
    do_block
    ;;
  unblock)
    [ $# -eq 0 ] || die 2 "Commande inconnue."
    if [ -f "$STATE/until" ]; then die 3 "Pas pendant un examen."; fi
    do_unblock
    ;;
  exam-start) do_exam_start "$@" ;;
  exam-stop)
    [ $# -eq 0 ] || die 2 "Commande inconnue."
    stop_exam
    ;;
  watchdog) do_watchdog "$@" ;;
  *) die 2 "Commande inconnue." ;;
esac
