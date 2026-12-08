#!/bin/bash
# 停掉刻鱼鱼全部服务（等价于 ./启动刻鱼鱼.sh --stop）
exec "$(dirname "$0")/启动刻鱼鱼.sh" --stop
