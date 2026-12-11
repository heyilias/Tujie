"""Voice adapters: Edge neural voices, Qwen over OpenDev, Windows voices and DashScope
CosyVoice (speech out), the voice fallback chain, Qwen ASR (speech in), plus fakes."""

from tujie_agent.adapters.voice.chain import TtsChain
from tujie_agent.adapters.voice.dashscope import CosyVoiceTts, QwenAsr, pcm_to_wav
from tujie_agent.adapters.voice.edge import EdgeTts, edge_available
from tujie_agent.adapters.voice.fake import FakeAsr, FakeTts
from tujie_agent.adapters.voice.kokoro import KokoroTts, kokoro_available
from tujie_agent.adapters.voice.speech_api import SpeechApiTts
from tujie_agent.adapters.voice.transcribe import OpenAiTranscribe
from tujie_agent.adapters.voice.windows import WindowsTts, windows_voices_available

__all__ = [
    "CosyVoiceTts",
    "EdgeTts",
    "FakeAsr",
    "FakeTts",
    "KokoroTts",
    "OpenAiTranscribe",
    "QwenAsr",
    "SpeechApiTts",
    "TtsChain",
    "WindowsTts",
    "edge_available",
    "kokoro_available",
    "pcm_to_wav",
    "windows_voices_available",
]
