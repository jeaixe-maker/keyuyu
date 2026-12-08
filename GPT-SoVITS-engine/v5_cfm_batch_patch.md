# GPT-SoVITS v5 推理加速：CFM 批量（batching）补丁

适用：`GPT-SoVITS` v2Pro 整合包（含 `v5dev` / `v5turbo`），Windows + NVIDIA。
实测环境：RTX 3080 20G 单卡，v5dev 底模，32 步 Euler + CFG 1.30。

---

## 1. 补丁解决什么问题

v5 系列的 SoVITS 阶段（CFM / DiT）在勾选「启用并行推理版本」后**依然是逐条串行**的：

```python
# GPT_SoVITS/TTS_infer_pack/TTS.py 原代码
if self.configs.version in V5_VERSIONS:
    return [
        self.using_vocoder_synthesis(...)          # 一条一条跑
        for i, idx in enumerate(idx_list)
    ]
```

只有 v3/v4 走的是真正的批量路径（把各条 feats 拼起来、一次 `cfm.inference`）。

后果：v5 开并行几乎不提速。实测同一句话，并行 vs 串行 = **0.99x**（等于没开），
因为 v5 的开销大头在 CFM（32 步 × CFG 两次前向 = 64 次 DiT），而它一直是一条一条算的。

本补丁让 v5 的 CFM 也按批跑，单卡实测 **1.65x**（长文）/ **2.6x**（短句）。

---

## 2. 原理

1. 同一次请求里所有句子**共用同一个参考音频**，所以 CFM 的分段调度（`chunk_frames` 由参考帧数决定）对每条完全一致，可以锁步推进。
2. `CFMV5.inference` 本身支持 batch>1：静态条件缓存用 `sequence_mask(x_lens)` 构造，形状是 `[batch, seq, dim]`，只要批内长度一致就能一次算完。
3. 每个样本的滚动上下文（上一段的尾部）在 batch 维上互相独立，不会串。
4. 唯一的约束：**批内所有目标必须补齐到同一帧数**。所以按长度排序、同组补齐、生成后按真实长度切回。

精度影响：CFM 每步带采样噪声（`V5_TEMPERATURE`），批大小不同噪声流不同，所以输出**不是逐位一致**；
但同一句、同一语义 token，实测能量包络相关系数 **0.998**，时长完全一致，RMS/峰值接近。

---

## 3. 改动清单（2 个文件）

### 3.1 `GPT_SoVITS/module/models_v5.py`

在文件**末尾**（`synthesize_v5_mel` 之后）追加：

```python
@torch.inference_mode()
def synthesize_v5_mel_batched(model, reference_features, target_features, reference_mel,
                              sample_steps=None, cfg_rate=None):
    """Same as synthesize_v5_mel, but runs a batch of targets in lockstep.

    Every target in ``target_features`` must already be padded to the same
    frame count (the caller slices each item back to its real length).
    All items share one reference, so the chunk schedule is identical and the
    per-item rolling context stays independent inside the batch dimension.
    """
    steps = (4 if model.version == "v5turbo" else 32) if sample_steps is None else int(sample_steps)
    cfg = (1.30 if model.version == "v5dev" else 0.0) if cfg_rate is None else float(cfg_rate)
    batch = target_features.shape[0]
    reference_frames = min(reference_mel.shape[-1], reference_features.shape[-1])
    if reference_frames < 1:
        raise ValueError("V5 requires nonempty reference mel and semantic features")
    reference_mel = reference_mel[..., :reference_frames][..., -V5_REFERENCE_FRAMES:]
    reference_features = reference_features[..., :reference_frames][..., -V5_REFERENCE_FRAMES:]
    reference_frames = reference_mel.shape[-1]
    chunk_frames = min(V5_TOTAL_CHUNK_FRAMES - reference_frames, V5_MAX_TARGET_CHUNK_FRAMES)
    if chunk_frames < 1:
        raise ValueError("V5 reference is too long for a single chunk")
    original_mel = reference_mel.repeat(batch, 1, 1)
    original_features = reference_features.repeat(batch, 1, 1)
    rolling_mel = original_mel
    rolling_features = original_features
    results = []
    for index, start in enumerate(range(0, target_features.shape[-1], chunk_frames)):
        target = target_features[..., start:start + chunk_frames]
        if target.shape[-1] < chunk_frames:
            target = torch.nn.functional.pad(
                target, (0, chunk_frames - target.shape[-1]), mode="replicate"
            )
        if index == 0:
            prompt = original_mel
            features = original_features
        else:
            tail = min(V5_ROLLING_TAIL_FRAMES, reference_frames,
                       rolling_mel.shape[-1], rolling_features.shape[-1])
            if tail <= 0:
                # 退化情况：上一段没有可用的滚动上下文，退回纯参考
                prompt = original_mel
                features = original_features
            else:
                prefix = reference_frames - tail
                prompt = torch.cat((original_mel[..., :prefix], rolling_mel[..., -tail:]), dim=-1)
                features = torch.cat((original_features[..., :prefix], rolling_features[..., -tail:]), dim=-1)
        mu = torch.cat((features, target), dim=-1).transpose(2, 1)
        lengths = torch.full((mu.shape[0],), mu.shape[1], dtype=torch.long, device=mu.device)
        generated = model.cfm.inference(
            mu, lengths, prompt, steps, inference_cfg_rate=cfg,
        )[..., prompt.shape[-1]:]
        results.append(generated)
        rolling_mel = generated[..., -reference_frames:].to(reference_mel.dtype)
        rolling_features = target[..., -reference_frames:]
    return torch.cat(results, dim=-1)
```

### 3.2 `GPT_SoVITS/TTS_infer_pack/TTS.py`

**改动 1** — 导入行（约第 34 行）：

```python
# 改前
from module.models_v5 import synthesize_v5_mel, V5_VERSIONS
# 改后
from module.models_v5 import synthesize_v5_mel, synthesize_v5_mel_batched, V5_VERSIONS
```

**改动 2** — 在 `def using_vocoder_synthesis_batched_infer(` **之前**插入新方法：

```python
    def _v5_batched_synthesis(
        self,
        idx_list: List[int],
        semantic_tokens_list: List[torch.Tensor],
        batch_phones: List[torch.Tensor],
        speed: float = 1.0,
        sample_steps: int = None,
        cfg_rate: float = None,
    ) -> List[torch.Tensor]:
        """v5 CFM 批量推理：同一参考下把多条目标并到一个 batch 里跑。

        批内各条按长度排序后分组，短句用尾帧补齐到组内最长，
        生成后按真实帧数切回，保证输出顺序与逐条推理一致。
        """
        prompt_semantic_tokens = self.prompt_cache["prompt_semantic"].unsqueeze(0).unsqueeze(0).to(self.configs.device)
        prompt_phones = torch.LongTensor(self.prompt_cache["phones"]).unsqueeze(0).to(self.configs.device)
        raw_entry = self.prompt_cache["refer_spec"][0]
        if isinstance(raw_entry, tuple):
            raw_entry = raw_entry[0]
        refer_audio_spec = raw_entry.to(dtype=self.precision, device=self.configs.device)

        fea_ref, ge = self.vits_model.decode_encp(prompt_semantic_tokens, prompt_phones, refer_audio_spec)
        ref_audio: torch.Tensor = self.prompt_cache["raw_audio"]
        ref_sr = self.prompt_cache["raw_sr"]
        ref_audio = ref_audio.to(self.configs.device).float()
        if ref_audio.shape[0] == 2:
            ref_audio = ref_audio.mean(0).unsqueeze(0)
        if ref_sr != 32000:
            ref_audio = resample(ref_audio, ref_sr, 32000, self.configs.device)
        mel2 = norm_spec(mel_fn_v4(ref_audio)).to(self.precision)

        feats, lengths = [], []
        for i, idx in enumerate(idx_list):
            semantic = semantic_tokens_list[i][-idx:].unsqueeze(0).unsqueeze(0)
            phones = batch_phones[i].unsqueeze(0).to(self.configs.device)
            fea, _ = self.vits_model.decode_encp(semantic, phones, refer_audio_spec, ge, speed)
            feats.append(fea)
            lengths.append(fea.shape[-1])

        group = max(1, int(os.environ.get("GPT_SOVITS_V5_CFM_BATCH", "4")))
        order = sorted(range(len(feats)), key=lambda i: lengths[i])
        outputs: List[torch.Tensor] = [None] * len(feats)
        for start in range(0, len(order), group):
            ids = order[start:start + group]
            if len(ids) == 1:
                i = ids[0]
                outputs[i] = self.using_vocoder_synthesis(
                    semantic_tokens_list[i][-idx_list[i]:].unsqueeze(0).unsqueeze(0),
                    batch_phones[i].unsqueeze(0).to(self.configs.device),
                    speed=speed, sample_steps=sample_steps, cfg_rate=cfg_rate,
                )
                continue
            max_len = max(lengths[i] for i in ids)
            padded = torch.cat(
                [F.pad(feats[i], (0, max_len - lengths[i]), mode="replicate") for i in ids], dim=0
            )
            mel = synthesize_v5_mel_batched(
                self.vits_model, fea_ref, padded, mel2, sample_steps, cfg_rate,
            )
            for k, i in enumerate(ids):
                piece = mel[k:k + 1, :, :lengths[i]]
                with torch.inference_mode():
                    outputs[i] = self.vocoder(denorm_spec(piece).to(self.precision))[0, 0]
            del mel, padded
        return outputs
```

**改动 3** — 替换 `using_vocoder_synthesis_batched_infer` 里的 v5 分支：

```python
# 改前
        if self.configs.version in V5_VERSIONS:
            return [
                self.using_vocoder_synthesis(
                    semantic_tokens_list[i][-idx:].unsqueeze(0).unsqueeze(0),
                    batch_phones[i].unsqueeze(0).to(self.configs.device),
                    speed=speed, sample_steps=sample_steps, cfg_rate=cfg_rate,
                )
                for i, idx in enumerate(idx_list)
            ]
```

```python
# 改后
        if self.configs.version in V5_VERSIONS:
            if len(idx_list) > 1 and os.environ.get("GPT_SOVITS_V5_CFM_BATCH", "4") != "0":
                try:
                    return self._v5_batched_synthesis(
                        idx_list, semantic_tokens_list, batch_phones,
                        speed=speed, sample_steps=sample_steps, cfg_rate=cfg_rate,
                    )
                except Exception:
                    print(i18n("v5 CFM 批量推理失败，回退为逐条推理"))
                    traceback.print_exc()
                    self.empty_cache()
            return [
                self.using_vocoder_synthesis(
                    semantic_tokens_list[i][-idx:].unsqueeze(0).unsqueeze(0),
                    batch_phones[i].unsqueeze(0).to(self.configs.device),
                    speed=speed, sample_steps=sample_steps, cfg_rate=cfg_rate,
                )
                for i, idx in enumerate(idx_list)
            ]
```

---

## 4. 部署步骤（另一台机器）

1. 先备份这两个文件：

   ```powershell
   Copy-Item GPT_SoVITS\module\models_v5.py      GPT_SoVITS\module\models_v5.py.bak
   Copy-Item GPT_SoVITS\TTS_infer_pack\TTS.py    GPT_SoVITS\TTS_infer_pack\TTS.py.bak
   ```

2. 按第 3 节改。**注意用 UTF-8 无 BOM 保存**（用 VS Code / Notepad++，别用记事本另存为 ANSI）。
   `TTS.py` 里新方法含中文注释，编码错了会直接 SyntaxError。

3. 语法自检（不加载模型，几秒）：

   ```powershell
   runtime\python.exe -m py_compile GPT_SoVITS\TTS_infer_pack\TTS.py GPT_SoVITS\module\models_v5.py
   ```

4. 导入自检（会加载 torch，约十秒）：

   ```powershell
   runtime\python.exe -c "import sys; sys.path.insert(0,'GPT_SoVITS'); sys.path.insert(0,'.'); from module.models_v5 import synthesize_v5_mel, synthesize_v5_mel_batched; print('IMPORT_OK')"
   ```

5. 逻辑自检（纯 CPU、不用模型，约两秒）—— 见附录 A。

---

## 5. 使用方法

1. 主 WebUI（`webui.py`）在「1C-推理」页勾选 **「启用并行推理版本」**，再点开启。
2. `batch_size` 滑块设 **4**（这个控制 GPT 那一段的批）。
3. CFM 的批大小用环境变量控制，**默认 4**，一般不用设；要改就在启动前：

   ```powershell
   $env:GPT_SOVITS_V5_CFM_BATCH = "4"   # 设 0 = 完全回到旧行为（逐条）
   ```

4. 长文直接用「怎么切」里的「按中文句号切」或「凑四句一切」，一次提交整篇。

> 两个旋钮相互独立：滑块管 AR（GPT）解码，环境变量管 CFM。实测长文下 4 是最优点，8 反而更慢。

---

## 6. 实测数据（RTX 3080 20G 单卡 / v5dev 底模 / 32 步）

**长文**：33 句、合并后 16 条、约 700 字，产出 82 秒音频。

| 配置 | 耗时 | RTF | 相对逐条 |
|---|---|---|---|
| 逐条（`parallel_infer=False`） | 67.0s | 0.815 | 1.00x |
| 批量 2 | 44.8s | 0.546 | 1.50x |
| **批量 4** | **40.5s** | **0.489** | **1.65x** |
| 批量 8 | 43.9s | 0.533 | 1.53x |

批量 4 的耗时拆解：CFM 25.9s（64%）、AR + 文本前端 14.6s（36%）。

**短句**（3 句、5.3 秒音频、16 步）：逐条 7.56s → 批量 4 为 2.92s，**2.57x**。

**为什么长文只有 1.65x、短句能到 2.6x**：
长句的 DiT 注意力是 O(T²)，批内长度差异大、补齐有浪费；短句几乎不用补齐，批得越整齐越划算。
批量 8 在长文上 CFM 反而从 25.9s 涨到 32.5s，所以别贪大。

---

## 7. 注意事项

- **输出不是逐位一致**。CFM 带采样噪声，批大小不同噪声流不同。实测同句能量包络相关 0.998、时长一致、RMS 0.137 vs 0.132 —— 内容一致，细微质感需要自己 A/B 听。
- **短句会被补齐**用到组内最长的长度，多出来的帧算完丢弃。同组长度接近时浪费很小（代码已按长度排序）。
- **任何异常都会自动回退**成逐条，控制台会打印 `v5 CFM 批量推理失败，回退为逐条推理` + traceback，不会把整个推理进程搞挂。
- 只对 `v5` / `v5dev` / `v5turbo` 生效；v2Pro / v3 / v4 走原来的路径，不受影响。
- 两张卡的正确用法：`CUDA_VISIBLE_DEVICES=0` 和 `=1` 各开一个实例，每个实例 batch 4 —— 比同一张卡上多开省显存。

---

## 8. 回退

- 快速方式：`GPT_SOVITS_V5_CFM_BATCH=0`，代码留着但不生效。
- 彻底方式：用第 4 节的 `.bak` 覆盖回去，或按第 3 节的「改前」代码手动还原。

---

## 附录 A：逻辑自检脚本（纯 CPU）

保存为 `check_v5_patch.py` 放在项目根目录，然后 `runtime\python.exe check_v5_patch.py`。
不需要模型权重，验证的是批内不串样本、输出顺序正确、切片正确。

```python
import sys, torch
sys.path.insert(0, "GPT_SoVITS")
import module.models_v5 as m5

m5.V5_MAX_TARGET_CHUNK_FRAMES = 8
m5.V5_TOTAL_CHUNK_FRAMES = 100
m5.V5_REFERENCE_FRAMES = 10


class DummyCFM:
    def inference(self, mu, lengths, prompt, steps, inference_cfg_rate=0.0):
        b, n, c = mu.shape
        tag = torch.arange(b, dtype=mu.dtype).view(b, 1, 1)
        return tag.expand(b, c, n).clone()


class DummyModel:
    version = "v5dev"
    def __init__(self):
        self.cfm = DummyCFM()


ref_feat = torch.zeros(1, 4, 10)
ref_mel = torch.zeros(1, 4, 10)
targets = torch.stack([torch.zeros(4, 20), torch.zeros(4, 20), torch.zeros(4, 20)])

out = m5.synthesize_v5_mel_batched(DummyModel(), ref_feat, targets, ref_mel, 8, 1.3)
print("out:", tuple(out.shape))
assert out.shape[0] == 3 and out.shape[1] == 4 and out.shape[2] >= 20
for i in range(3):
    assert out[i:i + 1, :, :20].unique().tolist() == [float(i)], f"sample {i} 串了"
print("no cross-talk OK")

single = m5.synthesize_v5_mel_batched(DummyModel(), ref_feat, targets[:1], ref_mel, 8, 1.3)
assert torch.allclose(out[0:1, :, : single.shape[-1]], single)
print("batch(1) == batch(3)[0] OK")
print("ALL_OK")
```

预期输出：

```
out: (3, 4, 24)
no cross-talk OK
batch(1) == batch(3)[0] OK
ALL_OK
```
