# GPT-SoVITS v2Pro 改动记录（keqing 默认音色）

- 日期：2026-11-02
- 目录：`/home/radxa/GPT-SoVITS-v5-20261005/GPT-SoVITS-v2pro-20261006`
- 目的：把默认推理模型切换成最新的 keqing（刻晴）v5dev 权重，并生成一段测试音频。

---

## 1. 一句话结果

默认推理模型已从 `v2ProPlus + 官方底模` 换成 **keqing v5dev：GPT e15 + SoVITS e8**；
参考音频、示例脚本、API 配置、WebUI 默认值都已同步；测试音频为
`output/keqing_demo.wav`（6.08 秒，48 kHz）。

## 2. 默认模型

| 项目 | 路径 | 说明 |
|---|---|---|
| GPT | `GPT_weights_v5dev/keqing-e15.ckpt` | epoch 15，目录里最新的 GPT |
| SoVITS | `SoVITS_weights_v5dev/keqing_e8_s816_l32.pth` | epoch 8 / step 816，最新的 SoVITS |
| 版本 | `v5dev` | 训练时使用的架构 |
| 参考音频 | `refs/keqing_ref.wav` | 3.99 秒，48 kHz |
| 参考文本 | `refs/keqing_ref.txt` | `在其位，谋其政，这些只是我的分内事而已。` |

> 权重文件本身没有改动，只改了“默认选哪个”。

## 3. 改动文件清单

| 文件 | 改动前 | 改动后 |
|---|---|---|
| `/home/radxa/GPT-SoVITS-v5-20261005/tts_test.py` | `v2ProPlus` + 官方底模 + ASR 示例参考 | 默认 keqing e15/e8、`refs/keqing_ref.wav`、`device=cuda`、fp16 |
| `GPT_SoVITS/configs/tts_infer.yaml` | `custom` 段为 `v2ProPlus` + `s1v3.ckpt` + `s2Gv2ProPlus.pth` | `custom` 段为 `v5dev` + keqing e15 + keqing e8 |
| `weight.json` | `{"GPT":{"v2":"...s1v3.ckpt"},"SoVITS":{}}` | 新增 `v5dev` 两项，指向 keqing e15 / e8 |
| `webui.py` 第 4 行 | `version = "v2Pro"` | `version = "v5dev"` |
| `GPT_SoVITS/inference_webui.py` 第 49 行 | `os.environ.get("version", "v2")` | `os.environ.get("version", "v5dev")` |
| `refs/keqing_ref.wav` / `.txt` | 不存在 | 新增（参考音频 + 逐字文本） |
| `output/keqing_demo.wav` | 不存在 | 新增（测试音频） |
| `/home/radxa/GPT-SoVITS-v5-20261005/使用说明.md` | 旧版（默认 v2ProPlus） | 已按 keqing 默认重写 |
| venv | 无 `resampy` | 安装 `resampy 0.4.3`（48 kHz 参考音频重采样需要） |
| `/home/radxa/GPT-SoVITS-v5-20261005/tts_test.py.bak` | — | 改动前的脚本备份 |

### 3.1 `tts_test.py` 新默认值

```python
--text         "你好，我是刻晴，璃月七星中的玉衡星。很高兴见到你，今天也一起加油吧。"
--ref          refs/keqing_ref.wav
--prompt-text  "在其位，谋其政，这些只是我的分内事而已。"
--version      v5dev
--gpt          GPT_weights_v5dev/keqing-e15.ckpt
--sovits       SoVITS_weights_v5dev/keqing_e8_s816_l32.pth
--device       cuda
--half         默认开启（`--no-half` 可关）
--steps        32
```

### 3.2 `tts_infer.yaml` 新 `custom` 段

```yaml
custom:
  bert_base_path: GPT_SoVITS/pretrained_models/chinese-roberta-wwm-ext-large
  cnhuhbert_base_path: GPT_SoVITS/pretrained_models/chinese-hubert-base
  device: cuda
  is_half: true
  t2s_weights_path: GPT_weights_v5dev/keqing-e15.ckpt
  version: v5dev
  vits_weights_path: SoVITS_weights_v5dev/keqing_e8_s816_l32.pth
```

> 小提示：`webui.py`、`inference_webui.py` 的权限是 `-r---w--w-`（owner 只读）。
> 手动改如果提示只读，先 `chmod u+w webui.py GPT_SoVITS/inference_webui.py`。

## 4. 参考音频来源

机器上原本没有刻晴参考音频（只有权重），而 GPT-SoVITS 微调模型推理**必须**有参考音频，所以取了一条公开数据集里的台词：

- 数据集：Genshin-Voice（[HuggingFace](https://huggingface.co/datasets/simon3000/genshin-voice) / [ModelScope 镜像](https://modelscope.cn/datasets/simono/genshin-voice)）
- 文件：`speaker-archives/Chinese/11-500/Keqing.zip`
- 条目：`1611807ddf8fe4fb.wav`（游戏内 `Chinese\VO_EQ\VO_keqing\vo_EQHDJ501_6_keqing_18.wem`）
- 时长 3.99 s / 48 kHz，逐字文本见 `refs/keqing_ref.txt`

> 这条参考音频仅用于本地测试，**不要商用或公开传播**。如果你有自己的刻晴素材，
> 直接替换 `refs/keqing_ref.wav` 和 `refs/keqing_ref.txt` 即可，效果可能更贴近训练集。

## 5. 生成与验证

生成命令：

```bash
cd /home/radxa/GPT-SoVITS-v5-20261005
./venv/bin/python tts_test.py --out output/keqing_demo.wav
```

实测（TITAN V，fp16，v5dev，32 steps）：

| 指标 | 结果 |
|---|---|
| 模型加载 | 约 6 秒 |
| 推理 | 21.9 秒（两段并行合成） |
| 输出 | 48 kHz / 6.08 秒 / 峰值 0.819 |
| 基频中位数 | 252.8 Hz（参考音频 245.8 Hz） |
| 说话人相似度（SV embedding） | 0.853（与刻晴参考音频） |
| ASR 回读 | `你好我是克勤璃月七心中的玉恒星很高兴见到你今天也一起加油吧`（同音误识，内容正确） |

## 6. 关键结论：微调模型仍然需要参考音频

同一套 keqing 权重配之前的达摩院男声参考，出来的是男声（F0 中位数 147 Hz，和男声参考相似度 0.81）；
换成刻晴参考后才是 253 Hz 的女声（相似度 0.85）。

**权重决定“说话方式/口音”，参考音频决定“音色”。** 想换音色就换 `--ref`，不要换权重。
`--prompt-text` 必须和参考音频里说的话逐字一致。

## 7. 怎么运行

```bash
cd /home/radxa/GPT-SoVITS-v5-20261005

# 默认就是 keqing
./venv/bin/python tts_test.py --out output/keqing_demo.wav

# 换文字
./venv/bin/python tts_test.py --text "今天也要加油。" --out output/test.wav

# 没显卡时用 CPU（很慢）
./venv/bin/python tts_test.py --device cpu --no-half --text "测试" --out output/cpu.wav
```

当前 venv 没装 `gradio` / `fastapi`，所以 `webui.py` 和 `api_v2.py` 在这台机器上跑不起来；
日常用 `tts_test.py` 即可。配置里的 `device: cuda / is_half: true` 在没有 CUDA 的环境会自动回退到 CPU/fp32。

## 8. 回滚方法

没有 git 仓库，按下面手动回滚：

1. 恢复示例脚本：

```bash
cd /home/radxa/GPT-SoVITS-v5-20261005
cp tts_test.py.bak tts_test.py
```

2. `GPT_SoVITS/configs/tts_infer.yaml` 的 `custom:` 改回：

```yaml
  device: cuda
  is_half: true
  t2s_weights_path: GPT_SoVITS/pretrained_models/s1v3.ckpt
  version: v2ProPlus
  vits_weights_path: GPT_SoVITS/pretrained_models/v2Pro/s2Gv2ProPlus.pth
```

3. `weight.json` 改回：

```json
{"GPT": {"v2": "GPT_SoVITS/pretrained_models/s1v3.ckpt"}, "SoVITS": {}}
```

4. `webui.py` 第 4 行改回 `"v2Pro"`；`GPT_SoVITS/inference_webui.py` 第 49 行改回 `"v2"`。

5. 可选：删掉 `refs/`、`output/keqing_demo.wav`；`resampy` 不卸载也不影响其他功能。

## 9. 备注

- 只改了配置和默认值，`GPT_weights_v5dev/`、`SoVITS_weights_v5dev/` 里的权重文件没动。
- WebUI 默认版本改成 `v5dev` 后，训练页默认版本也会跟着变；要训练旧版在顶部下拉框切回 `v2Pro`。
- `tts_infer.yaml` 是 `TTS_Config` 在推理时自动回写的，改完会被保存；手改也有效。
- 临时文件（`TEMP/keqing_ref/Keqing.zip`、gdb 日志等）已清理。
