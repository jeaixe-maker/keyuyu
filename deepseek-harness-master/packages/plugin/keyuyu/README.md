# 刻鱼鱼（@keyuyu/dsh-keyuyu）

> ⚠️ 本项目为《原神》角色「刻晴」的非官方粉丝二创，与米哈游/HoYoverse 无关；禁止商用。详见仓库根目录 `DISCLAIMER.md`。

以刻晴的视角替你看 B 站：订阅分区与 UP 主，把视频**音轨**下载下来转成文字，
再**分别**总结视频内容、弹幕、评论与重点，并把每一类合成为可播放的语音。
不分析视频画面，**识别默认在本机跑 whisper.cpp，不上传音轨到任何第三方**。

这是一个 DeepSeek Harness 插件（bundle + 浏览器半），装在
`$DSH_HOME/profiles/desktop` 里即可使用。

## 行为契约（已定稿，修改不得违反）

用户已验收当前效果。以下行为是硬约束，改代码前先对照；完整版见仓库根的
`刻鱼鱼-功能总结.md` §零。

| # | 规则 |
|---|---|
| 1 | 只读：不发评论/弹幕、不点赞投币、不上传；B 站侧全部 GET；`bili_jct` 不随请求发出 |
| 2 | 默认本地 whisper 识别，音轨不出本机；不许改回云端默认 |
| 3 | 弹幕去重（去标点空格后相同只留一条，其余完全不看）+ 刷屏压缩 + 单条 60 字截断 |
| 4 | 四类硬约束：专名加「（音）」、数字不许矛盾、引用 ≤20 字、刷屏写「（刷屏）」 |
| 5 | 重点 3~6 条、每条一句、≤400 字，以视频总结为事实基准 |
| 6 | 四类总结必须分开（各自请求、各自文本、各自音频） |
| 7 | 分区表是实测的 15 父 + 9 子，不许凭文档改 |
| 8 | 任一环节失败只降级并记告警，不许整轮失败 |
| 9 | 密钥/Cookie 只存本机、不回传、密码框留空即不修改 |

## 它做了什么

- **看**：请求 `playurl` 拿 dash 音轨 → 下载 `.m4s` → ffmpeg 转 16k 单声道 wav →
  **本地 whisper.cpp 离线识别**得到全文。设置页可以切回接口识别
  （`asrProvider = api`，走 OpenAI 兼容的 `/audio/transcriptions`）。
- **分开总结**：四类各一次模型请求，互不混在一起：
  - 视频内容：这期讲了什么、脉络、结论；
  - 弹幕：观众最集中的情绪与梗、高频句（同内容只算一条）；
  - 评论：主要观点与分歧、高赞立场；
  - 重点：3~6 条，每条一句，以视频内容为基准。
- **分开合成**：四类总结各合成一段音频，在鱼塘里就地播放；TTS 地址与端点路径都可自定义。
- **开渔**：按「每个分区几个 / 每个 UP 几个 / UP 长视频最短多少分钟」挑还没看过的视频，逐个跑完整流水线，最后再写一段本轮综述。
- **刻晴提示词**：常驻系统提示里的一个独立段落，可在设置里关掉；同时把鱼塘现状作为动态上下文注入。

## 安装

前提：桌面版 DeepSeek Harness 已经启动过一次（profile 已初始化）。

```powershell
dsh plugin --profile desktop add "link:<这个目录的绝对路径>"
```

`dsh` 在 Harness 安装目录的 `resources\runtime\cli\bin\dsh.cmd`。装完**重启桌面版**，
打开 **设置 → 刻鱼鱼**。

也可以直接用本目录的脚本：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

卸载：

```powershell
dsh plugin --profile desktop remove @keyuyu/dsh-keyuyu
```

## 第一次配置

在 **设置 → 刻鱼鱼** 里填三块：

1. **接口**：OpenAI 兼容的地址与密钥（例如 `https://api.deepseek.com/v1`）、总结用模型名。
   语音合成可以另填地址与端点路径（本地自建服务可能不叫 `/audio/speech`），留空即复用同一个网关。
   语音识别默认走本地 whisper，不用填。
2. **B 站凭据**：`SESSDATA`、`bili_jct`、`buvid3`。浏览器登录 B 站后从开发者工具的
   Cookie 里复制。三项都只报「已保存」，不会回显明文。
3. **订阅**：勾选分区芯片（15 个父分区 + 9 个实测子分区），添加 UP 主 mid。UP 主只挑长视频，
   默认 10 分钟以上。

然后点 **「准备本地识别」**：下载 ffmpeg + whisper 二进制 + 模型（约 200 MB，一次就够）。

填完点「测试接口」「测试 B 站」确认，然后「开渔一轮」，或者指定 BV 号看单个视频。

## 分区怎么取

实测结论：B 站的「分区最新」只对**父分区**有效，`newlist` 对子分区返回空列表。

- 15 个父分区：游戏 4、知识 36、科技 188、生活 160、娱乐 5、影视 181、资讯 202、
  鬼畜 119、舞蹈 129、时尚 155、动画 1、音乐 3、番剧 13、电视剧 11、国创 167。
- 9 个实测子分区靠**父分区条目的 `tname`** 过滤：17 单机游戏、171 电子竞技、172 手机游戏、
  65 网络游戏（父 4）；230 科学科普、207 财经商业（父 36）；95 数码（父 188）；
  21 日常（父 160）；201 热点（父 202）。
- 子分区在一页 50 条里可能没有投稿，会继续翻到第 3 页；仍为空就退回父分区列表并记一条日志。

数据在 `lib/host/zones.js`，每个关系都是 2026-10 用真实 Cookie 逐个探出来的。

## 接口与风控

- 请求头带浏览器 UA 与 `Referer`，`space/wbi/*` 走 wbi 签名（`nav` 取密钥 → 混淆 → MD5）。
- 默认请求间隔 1.2 秒；触发 412/429 时直接报「把间隔调大、更新 Cookie」，不静默重试。
- 弹幕走 `comment.bilibili.com/{cid}.xml`（deflate，可能没有 `content-encoding`，四种解压都试）。
  它给的是**采样集**，不是全量；有的视频官方统计就只有个位数弹幕。
- 评论走 `/x/v2/reply?type=1&oid=<aid>&sort=2`（热度序）。

## 数据放在哪

`$DSH_HOME/keyuyu/`：

- `settings.json`：设置（含 Cookie 与密钥，仅本机；固定放这里，不随数据目录搬家）
- `library.json`：鱼塘，每个视频一条记录，四类总结与告警都在里面
- `audio/<bvid>.<kind>.mp3`：合成音频
- `bin/ffmpeg.exe`、`bin/whisper/Release/whisper-cli.exe`、`models/ggml-*.bin`：本地识别三件套
- `tmp/`：下载与转码的临时文件，用完即删

## 实现结构

| 文件 | 作用 |
|---|---|
| `lib/index.js` | 插件入口：注入提示词、注册工具与路由 |
| `lib/host/host.js` | 运行时：设置、鱼塘、执行器、进度缓冲、本地资源准备 |
| `lib/host/bili.js` | B 站接口：分区、UP 投稿、详情、弹幕、评论、音轨 |
| `lib/host/zones.js` | 实测分区表与子分区解析 |
| `lib/host/media.js` | ffmpeg 查找/下载、转码、通用下载 |
| `lib/host/asr-local.js` | 本地 whisper：准备二进制与模型、跑识别 |
| `lib/host/ai.js` | 总结、接口识别、语音合成 |
| `lib/host/pipeline.js` | 开渔流水线（单视频 + 整轮） |
| `lib/host/prompt.js` | 刻晴人设与四类总结口径 |
| `lib/host/routes.js` | `/api/keyuyu/*` 路由 |
| `lib/host/tools.js` | `keyuyu_*` 模型工具 |
| `lib/client.js` | 浏览器半：设置页与鱼塘看板（手写 lazy-CJS bundle） |

## 命令行工具

```powershell
node scripts\probe.mjs                          # 全链路自检（密钥/Cookie 只报长度）
node scripts\zone-check.mjs 17 230 4            # 分区列表能不能取到
node scripts\watch-once.mjs BVxxxxxxxxxx        # 完整看一个视频（默认不合成）
node scripts\watch-once.mjs BVxxxxxxxxxx --tts  # 连语音合成一起
```

## 自测

```powershell
node --test tests/smoke.test.mjs tests/client-render.test.mjs tests/tools.test.mjs tests/routes.test.mjs tests/asr-local.test.mjs tests/read-only.test.mjs tests/contract.test.mjs
```

38 个用例：假 fetch 跑完整条流水线（含弹幕去重 4→2）、真 React 渲染设置页、
工具返回值的无损 JSON 约束、宿主装配与 9 条接口、whisper 参数与二进制优先级、
只读白名单（GET-only / csrf 不外泄），以及**行为契约**（`contract.test.mjs`：
默认识别方式、弹幕去重、三条硬约束、重点 3~6 条/≤400 字/事实基准、分区表 15+9）。
测试把 `DSH_HOME` 指到临时目录。

## 已知限制

- **语音合成待接**：本地 TTS 地址还没给。当前调用是 `POST {ttsBase}{ttsPath}`，
  body `{model, voice, input, speed, response_format}`，响应体当音频字节。
- **专名同音错误**：whisper 会把「递归」听成「地规」这类，现在会标「（音）」不假装听清；
  要更准只能换更大模型或喂专名词表。
- **角色音色**：目前用接口的音色名（`ttsVoice`）+ 可改的 `ttsPath`。本地角色音色模型是下一步。
- **长视频**：单视频转写有 `maxMinutes` 上限（默认 90），超出部分不转写；whisper 耗时与时长近似线性
  （实测 29 分钟视频、12 线程、small-q5_1：转写约 4 分钟，含四类总结共 336 秒）。
- **本地方案只有 Windows 二进制**：其他平台请把 `asrProvider` 切到 `api`。
- **只读**：不写评论、不发弹幕、不点赞、不投币。
