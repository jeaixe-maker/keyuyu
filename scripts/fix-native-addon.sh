#!/bin/bash
# 修复 DSH 源码树缺少的原生 addon（flock 文件锁）
#
# 症状：喊刻鱼鱼看视频直接失败，报
#   Cannot find module '.../native/system/packages/linux-arm64/bin/glibc/system.node'
# 原因：从 Windows 拷来的源码树没有 linux-arm64 的预编译产物（Windows 打包不会编它）。
# 做法：按顺序找同版本的 system.node —— 本地已有 → npx 缓存 → npm pack 下载，校验能加载后落位。
#
# 用法：scripts/fix-native-addon.sh [--check]
#   不带参数：缺了就补，已存在就跳过（幂等）
#   --check ：只报告状态，返回码 0=正常 1=缺失
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NATIVE="$ROOT/deepseek-harness-master/native/system"
export PATH="/home/radxa/.nvm/versions/node/v24.22.2/bin:$PATH"

NODE=$(command -v node || true)
[ -z "$NODE" ] && { echo "✗ 找不到 node"; exit 1; }

PLAT="$($NODE -p 'process.platform + "-" + process.arch')"
case "$PLAT" in
  linux-arm64|linux-x64|darwin-arm64|darwin-x64) ;;
  *) echo "✗ 不支持的平台：$PLAT"; exit 1 ;;
esac

# glibc / musl
if ldd --version 2>&1 | grep -qi musl; then LIBC=musl; else LIBC=glibc; fi
if [ "$PLAT" != "linux-arm64" ] && [ "$PLAT" != "linux-x64" ]; then LIBC=""; fi

PKG="@deepseek-ai/node-addon-system-$PLAT"
DEST_DIR="$NATIVE/packages/$PLAT/bin${LIBC:+/$LIBC}"
DEST="$DEST_DIR/system.node"
VER=$(python3 -c "import json,sys;print(json.load(open('$NATIVE/packages/$PLAT/package.json'))['version'])" 2>/dev/null || echo "0.1.2")

say() { echo "  $*"; }

check_load() {
  "$NODE" -e "const m=require('$DEST'); if (typeof m.tryLock!=='function') process.exit(2)" 2>/dev/null
}

if [ -f "$DEST" ] && check_load; then
  echo "✓ 原生 addon 就位：$PLAT/$LIBC  ($DEST)"
  exit 0
fi

if [ "${1:-}" = "--check" ]; then
  echo "✗ 缺少可用的原生 addon：$DEST"
  exit 1
fi

echo "==> 需要修复：$PLAT/$LIBC（期望版本 $PKG@$VER）"

# 1) 本地已有的其它平台/副本
if [ -f "$NATIVE/packages/$PLAT/bin/$LIBC/system.node" ] && check_load; then
  say "已存在且可用"; exit 0
fi

# 2) npx 缓存里同版本的产物
SRC=""
for cand in "$HOME"/.npm/_npx/*/node_modules/"@deepseek-ai"/node-addon-system-"$PLAT"/bin${LIBC:+/$LIBC}/system.node; do
  [ -f "$cand" ] && { SRC="$cand"; break; }
done

# 3) 从 npm 现拉（npm pack 到临时目录再解包）
if [ -z "$SRC" ]; then
  echo "  npx 缓存里没有，尝试从 npm 下载 $PKG@$VER …"
  TMP=$(mktemp -d)
  ( cd "$TMP" && npm pack "$PKG@$VER" --silent >/dev/null 2>&1 && tar xzf ./*.tgz ) || true
  cand="$TMP/package/bin${LIBC:+/$LIBC}/system.node"
  [ -f "$cand" ] && SRC="$cand"
fi

if [ -z "$SRC" ]; then
  echo "✗ 找不到 $PLAT 的 system.node。"
  echo "  可手动安装：npm i -g $PKG@$VER 后把 bin${LIBC:+/$LIBC}/system.node 拷到 $DEST"
  exit 1
fi

mkdir -p "$DEST_DIR"
cp -f "$SRC" "$DEST"
chmod 644 "$DEST"

if check_load; then
  echo "✓ 已修复：$DEST"
  echo "  来源：$SRC"
  echo "  提示：跑过 pnpm install / 重建源码树后可能再次丢失，重跑本脚本即可。"
else
  echo "✗ 拷贝后仍无法加载，检查架构是否匹配"
  exit 1
fi
