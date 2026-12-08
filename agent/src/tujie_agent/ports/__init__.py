"""Ports: the interfaces the core depends on. Vendors live behind these, in tujie_agent.adapters.

Swapping a vendor (Claude → Qwen, CosyVoice → system TTS, SQLite → something else) means
writing a new adapter that satisfies one of these Protocols; the core does not change.
"""

from tujie_agent.ports.models import Completion, Message, ModelClient, Role, StreamItem, Usage
from tujie_agent.ports.ocr import LayoutBlock, LayoutDetector, OcrEngine, OcrLine, RawRegion
from tujie_agent.ports.storage import AudioRepo, CacheRepo, GlossaryRepo
from tujie_agent.ports.voice import AsrEngine, SpeechClip, TtsEngine

__all__ = [
    "AsrEngine",
    "AudioRepo",
    "CacheRepo",
    "Completion",
    "GlossaryRepo",
    "LayoutBlock",
    "LayoutDetector",
    "Message",
    "ModelClient",
    "OcrEngine",
    "OcrLine",
    "RawRegion",
    "Role",
    "SpeechClip",
    "StreamItem",
    "TtsEngine",
    "Usage",
]
