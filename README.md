# dsh-handsfree-voice

English | [中文](README.zh.md)

Hands-free voice conversation for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) Web.

Enable it once and talk: after you pause, your speech is transcribed and sent automatically. Completed assistant replies are read aloud, and speaking while a reply is being read stops the audio and starts your next utterance.

## Features

- One composer button starts continuous listening; a second click stops it and releases the microphone.
- Voice-activity detection sends an utterance after about 0.85 seconds of silence — no stop button and no send click.
- Completed assistant turns are read aloud through the same speech services DSH already uses.
- Speaking during playback interrupts it (barge-in).
- The bundle includes its own speech-to-text and text-to-speech host services plus the standard voice input and read-aloud controls, so it works without enabling the official Voice input or Read aloud plugins.

## Requirements

- DSH `>=0.4.0-rc.1 <0.5.0-0` with the Web GUI.
- A DeepSeek account sign-in or API key for cloud speech recognition and speech synthesis.
- HTTPS or a loopback address so the browser allows microphone access.
- Headphones are strongly recommended for reliable barge-in.

## Install

From the npm registry (after publishing):

```sh
dsh plugin --profile <profile> add dsh-handsfree-voice
```

Or open **Plugins → Add plugin** and enter `dsh-handsfree-voice`.

From GitHub:

```sh
dsh plugin --profile <profile> add github:pt9418/dsh-handsfree-voice
```

Or install the release tarball attached to [v0.1.0](https://github.com/pt9418/dsh-handsfree-voice/releases/tag/v0.1.0).

For a local checkout:

```sh
dsh plugin --profile <profile> add /absolute/path/to/dsh-handsfree-voice
```

If the official **Voice input** or **Read aloud** plugins are enabled, disable them first. They register the same host services (`speechToText`, `textToSpeech`, `readAloud`) and would conflict.

## Usage

1. Open a DSH Web session.
2. Click **Continuous voice** in the composer tool row and allow microphone access.
3. Speak. After a short pause the transcript is sent automatically.
4. The reply is read aloud when the turn completes. Speak while it is playing to interrupt.
5. Click the button again to stop.

See [docs/DETAIL.md](docs/DETAIL.md) for details and limitations.

## How it works

The bundle's `cordis.patch.yml` inserts the speech-to-text providers, the speech Remote, the text-to-speech provider, the read-aloud Remote and this package's client UI. The browser client:

- captures microphone audio and detects speech boundaries with an RMS threshold and a short calibration;
- encodes the utterance as 16 kHz mono PCM16 WAV and calls the existing `speech` Remote;
- inserts the transcript through the composer's public `inputActions` and submits it;
- watches finalized assistant turns through `useChat`, then plays the `readAloud` Remote's PCM through Web Audio;
- stops playback when the microphone detects speech again.

There is no build step; `client.js` is browser-ready and is registered through `window.__ModuleLoader__`.

## Limitations

- Recognition runs after an utterance ends; there are no streaming captions and no wake word.
- Reading starts only after the assistant turn is complete.
- Keep the tab in the foreground; microphone capture pauses while the document is hidden.
- This plugin does not prepare the local SenseVoice model; use a DeepSeek account or API key for cloud recognition.

## License

MIT
