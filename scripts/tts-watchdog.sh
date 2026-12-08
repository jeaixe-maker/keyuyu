#!/bin/bash
# 合成实例看门狗：定时发一个极短请求，连续失败就重启那个实例。
# 起因：2026-11-07 实测 9881 会偶发卡死（端口在听、GPU 0%、请求永远不回），
# 不重启就会让整条流水线挂住并撞上 300 秒 headersTimeout。
set -u
ROOT="/home/radxa/刻鱼鱼"
GSV="$ROOT/GPT-SoVITS-engine/GPT-SoVITS-v2pro-20261006"
VENV="$ROOT/GPT-SoVITS-engine/venv/bin/python"
CFG="$ROOT/GPT-SoVITS-engine/keqing2026/tts_infer_keqing2026.linux.yaml"
REF="$ROOT/GPT-SoVITS-engine/keqing2026/ref/keqing-ref.wav"
PROMPT="——说出你想要的报酬吧，因为那是你应当收取的。"
LOGDIR="$ROOT/.tools/svc-logs"
INTERVAL=${INTERVAL:-180}   # 每 180 秒探一次
FAIL_LIMIT=${FAIL_LIMIT:-2} # 连续失败 2 次就重启
mkdir -p "$LOGDIR"

healthy() {
  local port=$1
  curl -s -m 60 -o /dev/null -X POST "http://127.0.0.1:$port/tts" \
    -H 'content-type: application/json' \
    -d "{\"text\":\"好。\",\"text_lang\":\"zh\",\"ref_audio_path\":\"$REF\",\"prompt_text\":\"$PROMPT\",\"prompt_lang\":\"zh\",\"sample_steps\":16}" \
    && return 0 || return 1
}

restart_instance() {
  local port=$1
  echo "$(date '+%F %T') 实例 :$port 无响应，重启" >> "$LOGDIR/tts-watchdog.log"
  local pid
  pid=$(ss -ltnp 2>/dev/null | grep ":$port " | grep -o 'pid=[0-9]*' | cut -d= -f2 | head -1)
  [ -n "$pid" ] && kill "$pid" 2>/dev/null
  sleep 3
  cd "$GSV" || return 1
  nohup "$VENV" api_v2.py -a 127.0.0.1 -p "$port" -c "$CFG" >> "$LOGDIR/gsv-$port.log" 2>&1 </dev/null &
  disown
  cd - >/dev/null || true
}

declare -A fails=([9880]=0 [9881]=0)
echo "$(date '+%F %T') 看门狗启动（每 ${INTERVAL}s 探测）" >> "$LOGDIR/tts-watchdog.log"
while true; do
  for port in "${!fails[@]}"; do
    if healthy "$port"; then
      fails[$port]=0
    else
      fails[$port]=$(( ${fails[$port]} + 1 ))
      echo "$(date '+%F %T') :$port 探测失败（第 ${fails[$port]} 次）" >> "$LOGDIR/tts-watchdog.log"
      if [ "${fails[$port]}" -ge "$FAIL_LIMIT" ]; then
        restart_instance "$port"
        fails[$port]=0
      fi
    fi
  done
  sleep "$INTERVAL"
done
