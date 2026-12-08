#!/bin/bash
# 刻鱼鱼 · 本机启动器（Radxa Orion O6 + TITAN V）
#
# 分工：
#   音频转文字  TITAN V（CUDA）—— Paraformer-large，约 200x 实时
#   语音合成    TITAN V（CUDA 12.6 / sm_70）—— GPT-SoVITS v2pro + keqing2026 权重
#   界面        源码版 Harness :19487
#
# 用法：
#   ./启动刻鱼鱼.sh              全部拉起（GPU 识别 + GPU 合成双实例）
#   ./启动刻鱼鱼.sh --restart    先停再起
#   ./启动刻鱼鱼.sh --no-browser 不开浏览器
#   ./启动刻鱼鱼.sh --asr paraformer   识别临时改用 CPU 版（快 10 倍，兜底用）
#   ./启动刻鱼鱼.sh --status     只看状态
#   ./启动刻鱼鱼.sh --check      只跑环境自检（含 NPU）
#   ./启动刻鱼鱼.sh --stop       全停
set -u

ROOT="/home/radxa/刻鱼鱼"
GSV="$ROOT/GPT-SoVITS-engine/GPT-SoVITS-v2pro-20261006"
GPUVENV="$ROOT/GPT-SoVITS-engine/venv/bin/python"
NODE_BIN="/home/radxa/.nvm/versions/node/v24.22.2/bin"
LOGDIR="$ROOT/.tools/svc-logs"
WEBLOG="$ROOT/.tools/web-src.log"
WEBERR="$ROOT/.tools/web-src.log.err"
SETTINGS="$ROOT/.dsh-src-run/keyuyu/settings.json"

TTS_PORT=9880
TTS_PORT_B=9881
WEB_PORT=19487
ASR_CPU=6017

ASR_MODE="paraformer"   # 唯一选项（识别只用它；NPU 只给桌宠视觉）
DO=start
OPEN=1

while [ $# -gt 0 ]; do
  case "$1" in
    --restart) DO=restart ;;
    --stop) DO=stop ;;
    --status) DO=status ;;
    --check) DO=check ;;
    --no-browser) OPEN=0 ;;
    --asr) shift; ASR_MODE="${1:-paraformer}"
           [ "$ASR_MODE" != "paraformer" ] && { echo "  ! 只支持 --asr paraformer（识别不用 NPU，NPU 只给桌宠视觉）"; ASR_MODE=paraformer; } ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
  esac
  shift
done

export PATH="$NODE_BIN:$PATH"
export LD_LIBRARY_PATH="/usr/share/cix/lib:${LD_LIBRARY_PATH:-}"
mkdir -p "$LOGDIR" "$ROOT/.dsh-src-run/keyuyu"

CY=$'\033[36m'; GR=$'\033[32m'; YL=$'\033[33m'; RD=$'\033[31m'; NC=$'\033[0m'
say()  { echo "  $*"; }
ok()   { echo "${GR}  ✓${NC} $*"; }
warn() { echo "${YL}  !${NC} $*"; }
die()  { echo "${RD}  ✗${NC} $*"; exit 1; }

port_open() { ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE ":$1$"; }
port_pid()  { ss -ltnp 2>/dev/null | grep -E ":$1[[:space:]]" | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2; }
stop_port() {
  local p=$1 pid; pid=$(port_pid "$p")
  if [ -n "${pid:-}" ]; then kill "$pid" 2>/dev/null && ok "已停 :$p (pid $pid)"; else warn ":$p 本来没跑"; fi
}
wait_http() {   # $1=url $2=秒 $3=名字
  local i=0
  while [ $i -lt "$2" ]; do
    curl -sf -m 2 "$1" >/dev/null 2>&1 && return 0
    sleep 2; i=$((i+2))
  done
  warn "$3 在 ${2}s 内没就绪"
  return 1
}

# ---------------------------------------------------------------- NPU 自检

# NPU 内存上限（字节 → MB）；/run/npu-region 由驱动/上电脚本写入，缺省时 npu-top 会显示 2.0 GB 默认值
npu_region_mb() {
  local b=0
  [ -r /run/npu-region ] && b=$(cat /run/npu-region 2>/dev/null || echo 0)
  if [ "${b:-0}" -gt 0 ] 2>/dev/null; then echo $((b / 1048576)); else echo 0; fi
}

npu_check() {
  # 驱动
  if lsmod 2>/dev/null | grep -q '^aipu '; then
    ok "NPU 驱动 aipu 已加载（zhouyi-v3）"
  else
    warn "NPU 驱动 aipu 未加载（桌宠视觉会回退 CPU）；sudo modprobe aipu 可恢复"
  fi

  # 设备节点
  if [ -e /dev/aipu ]; then
    if [ -r /dev/aipu ]; then ok "NPU 设备 /dev/aipu 就绪"; else warn "/dev/aipu 存在但当前用户不可读（权限）"; fi
  else
    warn "缺 /dev/aipu —— aipu 没加载或驱动异常"
  fi

  # 频率
  local df=/sys/class/devfreq/CIXH4000:00
  if [ -r "$df/cur_freq" ]; then
    local cur max
    cur=$(( $(cat "$df/cur_freq") / 1000000 ))
    max=$(( $(cat "$df/max_freq" 2>/dev/null || echo 0) / 1000000 ))
    ok "NPU 频率 ${cur} MHz（上限 ${max} MHz）"
    [ "${cur:-0}" -lt 400 ] && warn "NPU 频率偏低（${cur} MHz），大模型推理可能变慢"
  else
    warn "读不到 NPU devfreq（$df）"
  fi

  # 内存上限（就是当初把 3 GB iova 压下来的那个值）
  local mem_mb
  mem_mb=$(npu_region_mb)
  if [ "$mem_mb" -gt 0 ]; then
    ok "NPU 内存上限 ${mem_mb} MB（/run/npu-region）"
    [ "$mem_mb" -gt 2560 ] && warn "NPU 内存上限偏大（${mem_mb} MB），会白占内存（历史默认 3 GB，现压到 1~2 GB）"
  else
    warn "NPU 内存上限未知（缺 /run/npu-region；npu-top 会显示 2.0 GB 默认值）"
  fi

  # 监控
  if command -v npu-top >/dev/null 2>&1; then
    ok "npu-top 可用（npu-top --once / 桌面「NPU 监控」）"
  else
    warn "npu-top 缺失（监控不影响运行）"
  fi

  # 桌宠 NPU 视觉依赖（.cix + libnoe；项目在 ~/刻鱼鱼/live2d-pet）
  local pet="$ROOT/live2d-pet"
  if [ -d "$pet" ]; then
    if [ -x "$pet/.venv-npu/bin/python" ] && [ -e "$pet/assets/npu/lib/libaipudrv.so" ] \
       && [ -f "$pet/assets/npu/centerface.cix" ]; then
      ok "桌宠 NPU worker 依赖齐全（libnoe + centerface.cix）"
    else
      warn "桌宠 NPU worker 依赖缺失 → 视觉回退 CPU（跑 live2d-pet/tools/test_npu_vision.py 排查）"
    fi
  fi
}

# ---------------------------------------------------------------- 预检

preflight() {
  echo "${CY}── 环境自检 ──${NC}"

  ok "识别/合成引擎：GPU（Paraformer + GPT-SoVITS）；NPU 只给桌宠视觉"

  # NPU（桌宠视觉；识别/合成都不占它）
  npu_check

  # GPU
  if nvidia-smi -L >/dev/null 2>&1; then
    local name free
    name=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1)
    free=$(nvidia-smi --query-gpu=memory.free --format=csv,noheader,nounits 2>/dev/null | head -1)
    ok "GPU ${name}（空闲 ${free} MB）"
    [ "${free:-0}" -lt 3000 ] && warn "显存剩余不多，合成可能 OOM"
  else
    warn "nvidia-smi 不可用（合成会失败）；先 sudo modprobe nvidia"
  fi

  # 合成代码与权重
  [ -f "$GSV/api_v2.py" ] || die "缺 $GSV/api_v2.py"
  [ -f "$ROOT/GPT-SoVITS-engine/keqing2026/tts_infer_keqing2026.linux.yaml" ] || die "缺 keqing 合成配置"
  [ -f "$ROOT/GPT-SoVITS-engine/keqing2026/ref/keqing-ref.wav" ] || warn "缺参考音频"
  ok "GPT-SoVITS + keqing2026 权重"

  # 原生 addon（flock 文件锁）：从 Windows 拷来的源码树会缺 linux-arm64 的预编译
  if "$ROOT/scripts/fix-native-addon.sh" --check >/dev/null 2>&1; then
    ok "原生 addon（flock）就位"
  else
    warn "缺原生 addon（flock），自动补装…"
    "$ROOT/scripts/fix-native-addon.sh" | sed 's/^/      /'
  fi

  # 界面
  [ -d "$ROOT/deepseek-harness-master/node_modules" ] || die "源码树没有 node_modules，先 pnpm install"
  # 从 NTFS 拷来的凭据是 777，DSH 会拒绝启动
  [ -f "$ROOT/.dsh-src-run/.credentials.yaml" ] && chmod 600 "$ROOT/.dsh-src-run/.credentials.yaml"
  ok "源码版 Harness"
}

# ---------------------------------------------------------------- 把插件指到选定的识别服务

point_plugin() {
  local port=$1
  "$GPUVENV" - "$SETTINGS" "$port" <<'PY'
import json, sys
p, port = sys.argv[1], sys.argv[2]
s = json.load(open(p, encoding='utf-8'))
s['asrProvider'] = 'api'
s['asrBase'] = f'http://127.0.0.1:{port}/v1'
s['asrModel'] = 'paraformer'
s['apiKey'] = s.get('apiKey') or 'local'
json.dump(s, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print(f"  · 插件识别地址 → http://127.0.0.1:{port}/v1")
PY
}

# ---------------------------------------------------------------- 启动各服务

start_asr_cpu() {
  echo "${CY}── 识别：CPU 兜底 ──${NC}"
  if port_open $ASR_CPU; then ok "已在跑 :$ASR_CPU"; return 0; fi
  say "加载 Paraformer-large…"
  cd "$ROOT"
  nohup "$GPUVENV" scripts/keyuyu-asr.py $ASR_CPU >"$LOGDIR/asr.log" 2>&1 </dev/null &
  disown; cd - >/dev/null
  wait_http "http://127.0.0.1:$ASR_CPU/health" 120 "CPU 识别" && ok "就绪 :$ASR_CPU"
}

start_tts() {
  echo "${CY}── 合成：TITAN V（双实例并行）──${NC}"
  local p
  for p in $TTS_PORT $TTS_PORT_B; do
    if port_open $p; then ok "已在跑 :$p"; continue; fi
    say "加载 GPT-SoVITS + keqing2026（:$p，约 40s）…"
    cd "$GSV"
    # v5 CFM 批大小：4 = 开批量（实测 2.05x）；0 = 回到逐条。
    # 外面临时覆盖：GPT_SOVITS_V5_CFM_BATCH=0 ./启动刻鱼鱼.sh --restart
    nohup env GPT_SOVITS_V5_CFM_BATCH="${GPT_SOVITS_V5_CFM_BATCH:-4}" "$GPUVENV" api_v2.py -a 127.0.0.1 -p $p \
        -c "$ROOT/GPT-SoVITS-engine/keqing2026/tts_infer_keqing2026.linux.yaml" >"$LOGDIR/gsv-$p.log" 2>&1 </dev/null &
    disown; cd - >/dev/null
  done
  local i=0
  while [ $i -lt 240 ]; do port_open $TTS_PORT && port_open $TTS_PORT_B && break; sleep 2; i=$((i+2)); done
  if port_open $TTS_PORT && port_open $TTS_PORT_B; then
    ok "就绪 :$TTS_PORT + :$TTS_PORT_B（双实例，显存约 8 GB）"
    # 看门狗：实例偶发卡死（端口在听、GPU 0%、请求不回）时自动重启它
    if ! pgrep -f "tts-watchdog.sh" >/dev/null 2>&1; then
      nohup "$ROOT/scripts/tts-watchdog.sh" >/dev/null 2>&1 & disown
      ok "看门狗已启动（每 180s 探测合成实例）"
    fi
  else
    warn "有一个合成实例没起来，看 $LOGDIR/gsv-988*.log"
  fi
}

start_web() {
  echo "${CY}── 界面 ──${NC}"
  if port_open $WEB_PORT; then ok "已在跑 :$WEB_PORT"; return 0; fi
  say "启动源码版 Harness…"
  cd "$ROOT/deepseek-harness-master"
  DSH_HOME="$ROOT/.dsh-src-run" nohup node --import tsx/esm apps/cli/src/bin.ts web \
      --no-open --port $WEB_PORT >"$WEBLOG" 2>"$WEBERR" </dev/null &
  disown; cd - >/dev/null
  local i=0
  while [ $i -lt 240 ]; do port_open $WEB_PORT && break; sleep 2; i=$((i+2)); done
  if port_open $WEB_PORT; then ok "就绪 :$WEB_PORT"; else
    warn "界面没起来，最后几行错误："; tail -5 "$WEBERR" | sed 's/^/      /'
  fi
}

show_status() {
  echo "${CY}── 状态 ──${NC}"
  local s
  for pair in "识别·GPU:$ASR_CPU" "合成·A:$TTS_PORT" "合成·B:$TTS_PORT_B" "界面:$WEB_PORT"; do
    local n=${pair%:*} p=${pair##*:}
    if port_open "$p"; then s="${GR}OK${NC}"; else s="${YL}--${NC}"; fi
    printf "  %-10s %b  :%s\n" "$n" "$s" "$p"
  done
  # NPU 摘要
  local npu_s="${YL}--${NC}"
  if [ -e /dev/aipu ] && lsmod 2>/dev/null | grep -q '^aipu '; then
    local nf
    nf=$(awk '{printf "%.0f", $1/1000000}' /sys/class/devfreq/CIXH4000:00/cur_freq 2>/dev/null)
    npu_s="${GR}OK${NC}  ${nf:-?} MHz"
  fi
  printf "  %-10s %b  /dev/aipu\n" "NPU" "$npu_s"

  local url
  url=$(grep -aoE "http://127\.0\.0\.1:$WEB_PORT/\?token=[A-Za-z0-9._-]+" "$WEBLOG" 2>/dev/null | tail -1)
  echo
  if [ -n "$url" ]; then echo "  入口：${CY}$url${NC}"; echo "$url" > "$ROOT/.tools/.last-url"; fi
}

# ---------------------------------------------------------------- 主流程

case "$DO" in
  stop)
    echo "${CY}╔ 刻鱼鱼 · 停止 ╗${NC}"
    pkill -f "tts-watchdog.sh" 2>/dev/null && ok "已停看门狗"
    stop_port $ASR_CPU; stop_port $TTS_PORT; stop_port $TTS_PORT_B; stop_port $WEB_PORT
    ;;
  status)
    echo "${CY}╔ 刻鱼鱼 · 状态 ╗${NC}"
    show_status
    ;;
  check)
    echo "${CY}╔ 刻鱼鱼 · 环境自检 ╗${NC}"
    preflight
    echo
    ok "自检完成（未启动/未修改任何服务）"
    ;;
  start|restart)
    echo "${CY}╔ 刻鱼鱼 · 启动 ╗${NC}"
    echo "  机器：Radxa Orion O6 + TITAN V"
    echo "  分工：GPU 转写 + GPU 合成（双实例）${NC}"
    echo
    if [ "$DO" = restart ]; then
      echo "${CY}── 先停旧的 ──${NC}"
      pkill -f "tts-watchdog.sh" 2>/dev/null && ok "已停看门狗"
    stop_port $ASR_CPU; stop_port $TTS_PORT; stop_port $TTS_PORT_B; stop_port $WEB_PORT
      echo
    fi
    preflight
    echo
    point_plugin $ASR_CPU     # 必须在起界面之前：插件启动时会把 settings.json 读进内存
    start_asr_cpu
    start_tts
    start_web
    echo
    show_status
    echo
    if [ "$OPEN" = 1 ] && [ -f "$ROOT/.tools/.last-url" ]; then
      xdg-open "$(cat "$ROOT/.tools/.last-url")" >/dev/null 2>&1 </dev/null & disown
      echo "  已用浏览器打开。"
    fi
    echo "  停止：./启动刻鱼鱼.sh --stop"
    ;;
esac
