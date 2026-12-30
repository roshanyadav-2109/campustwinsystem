# Voice server

Hears and speaks for the voice call in CampusTwin (migration 1175). Runs on our own server as its own compose project.

- `live.js` takes signed requests from the CampusTwin Worker (`VOICE_URL`, `VOICE_SECRET`), `hear.js` turns speech into words, `voice.py` speaks.
- Nothing of a call is kept: no sound, no words.
- The switch for each institution is in the console, account page, AI features, Voice call. The key that thinks is in Console, AI keys.
- `read.py` reads a teacher's PDF, Word or PowerPoint file into pieces that know their page; the file is deleted at once.
- `/ask` (`brain.js`) is the owner's own test brain. It opens only for the sign-in emails in `TEST_EMAILS` (`.env`) and only for our test institutions. Delete it once a key is chosen.

Models, kept in `models/` on the server and not in the repo:

| Folder | From | Licence |
| --- | --- | --- |
| `hi/`, `voice.wav` | huggingface.co/saryps-labs/pocket-tts-hindi | CC BY 4.0 |
| `en/` | huggingface.co/KevinAHM/pocket-tts-onnx, english_2026-04 (Kyutai Pocket TTS) | CC BY 4.0 |
| `listen/` | huggingface.co/TelegramMessenger/TinyASR and github.com/dkaraush/tinyasr | Apache 2.0 |
