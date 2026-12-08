"""Voice adapters: Windows voices and DashScope CosyVoice (speech out), Qwen ASR (speech in),
plus fakes."""

from tujie_agent.adapters.voice.dashscope import CosyVoiceTts, QwenAsr, pcm_to_wav
from tujie_agent.adapters.voice.fake import FakeAsr, FakeTts
from tujie_agent.adapters.voice.windows import WindowsTts, windows_voices_available

__all__ = [
    "CosyVoiceTts",
    "FakeAsr",
    "FakeTts",
    "QwenAsr",
    "WindowsTts",
    "pcm_to_wav",
    "windows_voices_available",
]
