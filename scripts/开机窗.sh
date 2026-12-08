#!/bin/bash
# 登录后使用：等刻鱼鱼服务就绪，然后开一个 Konsole 窗口显示状态，并打开浏览器。
# 由 ~/.config/autostart/keyuyu-console.desktop 调用；关窗口不会停服务。
set -u
ROOT="/home/radxa/刻鱼鱼"
export XDG_RUNTIME_DIR="/run/user/1000"

# 等界面端口起来（systemd 那边最多 300 秒，这里等 180 秒）
for _ in $(seq 1 90); do
  ss -ltn 2>/dev/null | grep -q ':19487 ' && break
  sleep 2
done

URL=$(cat "$ROOT/.tools/.last-url" 2>/dev/null || true)

konsole --hold -e bash -c "
  cd '$ROOT'
  clear
  echo -e '\033[36m╔ 刻鱼鱼 · 已就绪 ╗\033[0m'
  ./启动刻鱼鱼.sh --status
  echo
  [ -n '$URL' ] && echo -e '  入口：\033[4m$URL\033[0m'
  echo
  echo '  ── 提示 ──'
  echo '  关掉本窗口不会停止服务（后台常驻）'
  echo '  要停：./启动刻鱼鱼.sh --stop      要重启：./启动刻鱼鱼.sh --restart'
  echo '  日志：tail -f .tools/svc-logs/asr.log   /  gsv-9880.log'
  echo
  exec bash
" >/dev/null 2>&1 &
disown

# 浏览器也打开（跟旧 Windows 版行为一致）
if [ -n "$URL" ]; then
  xdg-open "$URL" >/dev/null 2>&1 </dev/null & disown
fi
