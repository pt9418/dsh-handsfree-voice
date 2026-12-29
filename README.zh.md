# dsh-handsfree-voice

[English](README.md) | 中文

面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）Web 的免按键语音对话插件。

启用后直接说话：停顿后语音会自动识别并发送，助手回复完成后自动朗读；朗读时开口说话会立刻打断并开始下一句。

## 功能

- 输入框工具行中的一个按钮即可开启连续收音，再点一次停止并释放麦克风。
- 通过语音活动检测，在约 0.85 秒停顿后自动发送，不需要点停止或发送。
- 助手本轮回复完成后自动朗读。
- 朗读过程中开口说话即可打断（barge-in）。
- 插件自带语音识别和语音合成的 Host 服务，以及标准的语音输入和朗读控件，不需要另外启用官方「语音输入」或「朗读」插件。

## 需要的前提

- DSH `>=0.4.0-rc.1 <0.5.0-0`，使用 Web 界面。
- 已登录 DeepSeek 账号或配置 API Key（云端语音识别与合成需要）。
- 页面通过 HTTPS 或本机回环地址访问，浏览器才允许使用麦克风。
- 建议戴耳机，打断识别更可靠。

## 安装

通过 npm 安装（发布之后）：

```sh
dsh plugin --profile <profile> add dsh-handsfree-voice
```

或在 **插件 → 添加插件** 中输入 `dsh-handsfree-voice`。

从 GitHub 安装：

```sh
dsh plugin --profile <profile> add github:pt9418/dsh-handsfree-voice
```

也可以使用 [v0.1.0 Release](https://github.com/pt9418/dsh-handsfree-voice/releases/tag/v0.1.0) 中的压缩包安装。

从本地目录安装：

```sh
dsh plugin --profile <profile> add /绝对路径/dsh-handsfree-voice
```

如果已启用官方「语音输入」或「朗读」插件，请先停用它们。它们注册相同的 Host 服务（`speechToText`、`textToSpeech`、`readAloud`），同时启用会冲突。

## 使用

1. 打开一个 DSH Web 会话。
2. 点击输入框工具行里的「连续语音」按钮并允许麦克风权限。
3. 直接说话，停顿后会自动发送。
4. 本轮回复完成后自动朗读；朗读时开口可打断。
5. 再点一次按钮停止。

详见 [docs/DETAIL.zh.md](docs/DETAIL.zh.md)。

## 实现方式

插件的 `cordis.patch.yml` 插入语音识别提供方、语音识别 Remote、语音合成提供方、朗读 Remote，以及本包的客户端界面。浏览器端：

- 采集麦克风音频，通过 RMS 阈值与短暂校准判断说话起止；
- 把一段语音编码为 16 kHz 单声道 PCM16 WAV，调用现有 `speech` Remote；
- 通过输入框公开的 `inputActions` 写入并提交识别文字；
- 通过 `useChat` 监听已完成的助手回合，再用 Web Audio 播放 `readAloud` Remote 返回的 PCM；
- 麦克风再次检测到说话时停止播放。

没有构建步骤，`client.js` 直接通过 `window.__ModuleLoader__` 注册。

## 限制

- 语音在说完后整段识别，没有流式字幕，也没有唤醒词。
- 只有助手回复全部完成后才开始朗读。
- 页面需要保持在前台；切到后台时会暂停收音。
- 本插件不负责下载本地 SenseVoice 模型；请使用 DeepSeek 账号或 API Key 的云端识别。

## 许可证

MIT
