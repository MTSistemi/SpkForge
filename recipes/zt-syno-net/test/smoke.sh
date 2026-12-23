#!/bin/sh
# Start a zerotier-one build and check that it answers and keeps time, without
# joining any network. Runs inside a container of the build's own platform:
#   docker run --rm --platform linux/386 -v "$PWD:/w" alpine:3.12 \
#     sh /w/recipes/zt-syno-net/test/smoke.sh /w/out/i686/zerotier-one
#
# With old-kernel.seccomp.json the container answers EINVAL to the 64-bit time
# system calls, as the 3.10 kernel of DSM 7.1 does: that is how the armv7 build
# broke there (issue 1). A build that runs under QEMU is checked with "strace"
# instead: QEMU prints the system calls, and any 64-bit time call fails the test.
set -u
ZT="$1"
MODE="${2:-}"
HOME_DIR=/tmp/zt
TRACE=/tmp/trace
mkdir -p "$HOME_DIR"

[ "$MODE" = strace ] && export QEMU_STRACE=1
"$ZT" -U -p0 "$HOME_DIR" >/tmp/out 2>"$TRACE" &
pid=$!
unset QEMU_STRACE
answer=""
i=0
while [ $i -lt 40 ]; do
    answer=$("$ZT" -q "-D$HOME_DIR" info 2>/dev/null)
    case "$answer" in "200 info "*) break ;; esac
    if ! kill -0 "$pid" 2>/dev/null; then echo "zerotier-one exited"; tail -n 20 "$TRACE" /tmp/out; exit 1; fi
    sleep 1; i=$((i + 1))
done
sleep 5
answer=$("$ZT" -q "-D$HOME_DIR" info 2>/dev/null)
kill "$pid" 2>/dev/null
echo "$answer"
case "$answer" in
    "200 info "*) ;;
    *) echo "zerotier-one does not answer"; tail -n 20 /tmp/out; exit 1 ;;
esac

if [ "$MODE" = strace ]; then
    if ! grep -q 'clock_gettime' "$TRACE"; then echo "no system call trace: not running under QEMU?"; exit 1; fi
    if grep -aoE '(clock|futex|ppoll|pselect6|recvmmsg|timerfd|utimensat)[a-z0-9_]*time64|clock_[a-z]+64' "$TRACE" | sort | uniq -c | grep .; then
        echo "64-bit time system calls: this build does not work on DSM 7.1"
        exit 1
    fi
    echo "no 64-bit time system call"
fi
