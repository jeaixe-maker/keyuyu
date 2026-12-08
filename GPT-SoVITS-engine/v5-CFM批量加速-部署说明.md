# v5 CFM 批量加速 · 本机部署说明

部署日期：2026-11-19
适用引擎：`GPT-SoVITS-v2pro-20261006`（v5dev keqing 微调）
实测收益：单请求 **2.05x**（同请求 29.99s → 14.65s）；105 字单条 2.44x；端到端 8m17s → 6m19s

## 一、当前状态

| 项 | 状态 |
|---|---|
| 补丁文件 | `GPT_SoVITS/module/models_v5.py`、`GPT_SoVITS/TTS_infer_pack/TTS.py` |
| 备份 | 同目录 `*.before-cfm-batch`（打补丁前的原文件） |
| 自检 | `no cross-talk OK` / `batch(1)==batch(3)[0] OK` |
| 启动开关 | `启动刻鱼鱼.sh` 启 TTS 时带 `GPT_SOVITS_V5_CFM_BATCH=${…:-4}`，**默认开批量** |
| 验证方法 | `tr '\0' '\n' < /proc/$(ss -ltnp \| grep :9880 \| grep -o 'pid=[0-9]*' \| cut -d= -f2)/environ \| grep CFM` |

## 二、原理（一句话）

v5 的 SoVITS 阶段（CFM/DiT）原本逐条推理；补丁把同一参考下的多条目标并成一个 batch：
按长度排序 → 组内补齐 → `CFM.inference` 一次算完 → 按真实帧数切回。CFM 占比越高收益越大。

## 三、开关与回退

| 目的 | 操作 |
|---|---|
| 临时关闭（代码保留） | `GPT_SOVITS_V5_CFM_BATCH=0 ./启动刻鱼鱼.sh --restart` |
| 恢复开启 | `./启动刻鱼鱼.sh --restart`（默认 4） |
| 彻底回退 | `cp *.before-cfm-batch` 覆盖回两个文件，再重启 |
| 只影响 v5 | v2Pro / v3 / v4 走原路径，不受影响 |

## 四、引擎升级后要重打

补丁改在源码里，**引擎目录被覆盖/重装后会丢**。重打步骤：

1. `chmod u+w GPT_SoVITS/module/models_v5.py GPT_SoVITS/TTS_infer_pack/TTS.py`
   （整合包给的权限是 `-r---w--w-`，属主无写权限）
2. 按 `v5_cfm_batch_patch.md` 第 3 节改两个文件；
3. `venv/bin/python -m py_compile` 两个文件；
4. 跑附录 A 的逻辑自检（注意要先 `sys.path.insert(0,'.')` 再 `sys.path.insert(0,'GPT_SoVITS')`）；
5. 重启服务，确认 `GPT_SOVITS_V5_CFM_BATCH=4` 在进程环境里。

## 五、注意

- 输出不是逐位一致（CFM 采样噪声流随批大小变化）；实测 RMS 0.1335 vs 0.1336、峰值 0.930 vs 0.923。
- 批量 8 在生产参数（`speed_factor=0.88` 关闭分桶）下与 4 等价，不必调大。
- 本机是 TITAN V（HBM2 652 GB/s）正收益；Jetson Xavier 那类共享带宽小卡上批量会变慢，别照搬。
- 完整实测数据：`/media/radxa/Ventoy/GPT-SoVITS-v5加速测试/v5-CFM批量加速-100字测试.md` 第八节。
