#!/bin/sh
# Build a static zerotier-one from upstream ZeroTierOne, client only.
# Runs inside an Alpine container (musl, fully static), one per CPU family:
#   docker run --rm --platform linux/arm64 -v "$PWD:/w" alpine:3.20 \
#     sh /w/recipes/zt-syno-net/build-zerotier.sh 1.16.2 <commit> /w/out/armv8
#
# - the source is pinned: the tag must point at the commit in upstream.json, so
#   a moved tag stops the build instead of changing what we ship;
# - ZT_STATIC=1: no dependency on the NAS's libc;
# - ZT_SSO_SUPPORTED=0: no Rust/OIDC component;
# - the controller lives in nonfree/ and is not built (MPL-2.0 code only);
# - no -march/-mtune: one x86_64 build runs on every Intel and AMD CPU
#   (AES-NI and friends are picked at run time by ZeroTier itself).
#
# The 32-bit builds (armv7, i686) need musl 1.1, that is Alpine 3.12. From 1.2
# on, 32-bit musl calls clock_gettime64 (403) first and falls back only on
# ENOSYS; the 3.10 kernel of DSM 7.1 answers EINVAL, and the node stays OFFLINE
# for ever (https://github.com/MTSistemi/SpkForge/issues/1).
set -eu

VERSION="$1"
COMMIT="$2"
OUT="$3"

case "$(uname -m)" in
    x86_64|aarch64) ;;
    *)
        # "ldd" of musl prints its version on stderr.
        if ! ldd 2>&1 | grep -q '^Version 1\.1\.'; then
            echo "32-bit builds need musl 1.1 (Alpine 3.12): newer ones do not work on DSM 7.1" >&2
            exit 1
        fi
        ;;
esac

apk add --no-cache build-base linux-headers git file >/dev/null
# refs/tags in full: upstream also has a branch named 1.16.2, and "clone
# --branch" would take that one.
git init --quiet /src
cd /src
git fetch --quiet --depth 1 https://github.com/zerotier/ZeroTierOne.git "refs/tags/${VERSION}"
git checkout --quiet --detach FETCH_HEAD
actual=$(git rev-parse HEAD)
if [ "${actual}" != "${COMMIT}" ]; then
    echo "tag ${VERSION} is at ${actual}, expected ${COMMIT}" >&2
    exit 1
fi
make -j"$(nproc)" ZT_STATIC=1 ZT_SSO_SUPPORTED=0 one
strip zerotier-one

file zerotier-one
if file zerotier-one | grep -q 'dynamically linked'; then
    echo "zerotier-one is not static" >&2
    exit 1
fi
# Armada 370 and XP (DS213j, DS214, DS414...) have neither NEON nor 32 VFP
# registers: a compiler that uses them makes a program that dies there.
if [ "$(uname -m)" = armv7l ]; then
    attributes=$(readelf -A zerotier-one)
    if ! echo "${attributes}" | grep -q 'Tag_FP_arch: VFPv3-D16$' || echo "${attributes}" | grep -q 'Tag_Advanced_SIMD_arch'; then
        echo "zerotier-one needs more than an ARMv7-A CPU with VFPv3-D16:" >&2
        echo "${attributes}" >&2
        exit 1
    fi
fi
./zerotier-one -v

mkdir -p "${OUT}"
cp zerotier-one "${OUT}/zerotier-one"
echo "${VERSION}" > "${OUT}/VERSION"
