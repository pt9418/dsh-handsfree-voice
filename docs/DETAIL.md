# Hands-free voice

A standalone voice plugin app for the DSH Web interface: enable it once, speak, and your words are sent automatically. Completed assistant replies are read aloud, and speaking during playback interrupts it.

## Usage

1. Find the **Continuous voice** button in the composer tool row (beside the permission and plan controls).
2. Click it once and allow microphone access. The browser requires HTTPS or a loopback address for microphone capture.
3. Speak normally. After about 0.85 seconds of silence the recording is transcribed and submitted to the current session.
4. When the assistant turn finishes, its final reply is read aloud. Speaking while it is being read stops playback immediately and starts the next utterance.
5. Click the button again to stop listening and release the microphone.

The status line below the composer shows listening, transcribing and reading states, plus any error reason.

## Included services

The plugin package contains the host services and client UI needed for speech recognition and read-aloud, including the standard manual voice input and read-aloud controls, so the official **Voice input** and **Read aloud** plugins are not required. If you already enabled those two official plugins, disable them first: they register the same speech services and would conflict.

- Speech recognition: automatic order DeepSeek cloud recognition, then local SenseVoice.
- Read aloud: DeepSeek speech synthesis.
- Cloud recognition and synthesis require a DeepSeek account sign-in or a configured API key.

## Limitations

- Recognition happens after an utterance ends; there are no streaming captions and no always-on wake word.
- Reading starts only after the assistant turn is complete, so expect a few seconds between the end of your speech and the first spoken word.
- Keep the page open and visible. Switching tabs pauses microphone capture; returning to the page resumes it.
- Echo cancellation is requested from the browser, but headphones strongly improve barge-in reliability.
- The plugin does not change the model or add tools; it inserts transcribed text into the composer and submits it.
