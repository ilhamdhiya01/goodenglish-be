"""Supertonic 3 for GoodEnglish: request checks and everything done to a
line of audio before it is sent. Same contract as the Kokoro service (tts/),
so the backend can call either one. Plain Python and numpy: the tests need
no model."""

from __future__ import annotations

import os
import re
import subprocess

import numpy as np

from spoken import spoken

TEXT_MAX = 500
SPEED_MIN = 0.8
SPEED_MAX = 1.3
OUT_RATE = 44100  # the model's own rate
BITRATE = "160k"
NUM_STEPS = 8

# The app's two voices (goodenglish-fe lib/tts/voices.ts), a second man for the
# landing page's call between two men, and, for each, the Supertonic speaker
# plus the speed that takes as long as Kokoro does at 0.8 and at 0.95 (measured
# on 8 full sentences, without the silence around them). Other speeds go
# through the line between those two.
VOICES = {
    "af_heart": (1, ((0.8, 0.796), (0.95, 0.945))),
    "am_michael": (6, ((0.8, 0.72), (0.95, 0.864))),
    "am_fenrir": (8, ((0.8, 0.847), (0.95, 1.044))),
}

# Silence around the speech is digital silence (about -90 dB), so a low
# threshold keeps quiet s, f, h and th.
SPEECH_DB = -55.0
LEAD_SEC = 0.06
TAIL_SEC = 0.10
FADE_SEC = 0.005

# The model often runs through full stops and commas, so each sentence, and each
# longer part between commas, is made on its own and joined with this much
# silence. The voice fading out and in is already heard as a pause of about
# 0.25 s, enough for a comma.
SENTENCE_GAP_SEC = 0.15
COMMA_GAP_SEC = 0.0
COMMA_WORDS = 3  # on both sides; "Hi, Mark" and "..., please?" stay whole
SENTENCE_END = re.compile(
    r"(?:(?<=[.!?…])|(?<=[.!?…][\"”’)]))"
    r"(?<!\bMr\.)(?<!\bMrs\.)(?<!\bMs\.)(?<!\bDr\.)(?<!\bSt\.)"
    r"(?<!\ba\.m\.)(?<!\bp\.m\.)(?<!\be\.g\.)(?<!\bi\.e\.)(?<!\bvs\.)\s+"
)

# Short phrases come out 15-35% faster than Kokoro's at the speeds in VOICES.
# Up to SHORT letters they are asked this much slower, from LONG letters on not
# at all. Single words are about right already.
SHORT, LONG = 25, 55
SHORT_PACE = 0.74

# Loudness (active_db) of every line, chosen by ear: 6 dB above Kokoro's.
LOUDNESS_DB = -15.5
PEAK_MAX = 0.89  # -1 dBFS: the limiter holds peaks under it


class BadRequest(Exception):
    pass


def parse_request(body: object) -> tuple[str, str, float]:
    """(text, voice, speed), or BadRequest with the code Kokoro's service uses."""
    body = body if isinstance(body, dict) else {}
    text = body.get("text")
    text = text.strip() if isinstance(text, str) else ""
    if not text or len(text) > TEXT_MAX:
        raise BadRequest("bad_text")
    voice = body.get("voice")
    if not isinstance(voice, str) or voice not in VOICES:
        raise BadRequest("bad_voice")
    try:
        speed = float(body.get("speed"))
    except (TypeError, ValueError):
        raise BadRequest("bad_speed") from None
    if not SPEED_MIN <= speed <= SPEED_MAX:
        raise BadRequest("bad_speed")
    return text, voice, round(speed, 2)


def model_speed(voice: str, speed: float) -> float:
    (x0, y0), (x1, y1) = VOICES[voice][1]
    return round(y0 + (speed - x0) * (y1 - y0) / (x1 - x0), 3)


def pace(phrase: str) -> float:
    """What the model's speed is multiplied by for a phrase this long."""
    if " " not in phrase:
        return 1.0
    return float(np.interp(len(phrase), (SHORT, LONG), (SHORT_PACE, 1.0)))


def phrases(text: str) -> list[tuple[str, float]]:
    """The parts to make one by one, each with the silence after it."""
    out: list[tuple[str, float]] = []
    sentences = [s for s in SENTENCE_END.split(text) if re.search(r"\w", s)]
    for sentence in sentences or [text]:
        part = ""
        rest = re.split(r"(?<=,)\s+", sentence)
        for i, bit in enumerate(rest):
            part = f"{part} {bit}".strip()
            left = " ".join(rest[i + 1 :])
            if min(len(part.split()), len(left.split())) >= COMMA_WORDS:
                out.append((part, COMMA_GAP_SEC))
                part = ""
        out.append((part, SENTENCE_GAP_SEC))
    out[-1] = (out[-1][0], 0.0)
    return out


def frame_db(samples: np.ndarray, rate: int) -> np.ndarray:
    """Level of each 10 ms, in dB below full scale."""
    n = rate // 100
    k = len(samples) // n
    rms = np.sqrt((samples[: k * n].reshape(k, n) ** 2).mean(axis=1))
    return 20 * np.log10(np.maximum(rms, 1e-7))


def speech_bounds(samples: np.ndarray, rate: int) -> tuple[int, int]:
    """First and last sample of the speech."""
    db = frame_db(samples, rate)
    loud = np.flatnonzero(db > db.max() + SPEECH_DB) if len(db) else []
    if not len(loud):
        return 0, len(samples)
    n = rate // 100
    return int(loud[0]) * n, int(loud[-1] + 1) * n


def trim(
    samples: np.ndarray, rate: int, lead: float = LEAD_SEC, tail: float = TAIL_SEC
) -> np.ndarray:
    """Cuts the silence around the speech, keeping a short pause."""
    start, end = speech_bounds(samples, rate)
    start = max(0, start - int(lead * rate))
    end = min(len(samples), end + int(tail * rate))
    out = samples[start:end].copy()
    fade = min(int(FADE_SEC * rate), len(out) // 2)
    if fade:
        ramp = np.linspace(0, 1, fade, dtype=out.dtype)
        out[:fade] *= ramp
        out[-fade:] *= ramp[::-1]
    return out


def active_db(samples: np.ndarray, rate: int) -> float:
    """Loudness of the speech itself: pauses (30 dB under the loudest 10 ms)
    don't count, so a line with pauses isn't turned up."""
    db = frame_db(samples, rate)
    power = 10 ** (db[db > db.max() - 30] / 10)
    return float(10 * np.log10(power.mean()))


def level(samples: np.ndarray, rate: int) -> np.ndarray:
    """One gain for the whole line, to LOUDNESS_DB. Peaks may pass full scale
    here; encode_mp3 limits them."""
    return samples * 10 ** ((LOUDNESS_DB - active_db(samples, rate)) / 20)


def encode_mp3(samples: np.ndarray, rate: int) -> bytes:
    """Mono float samples → MP3, peaks held under PEAK_MAX, through ffmpeg."""
    done = subprocess.run(
        [
            "ffmpeg", "-loglevel", "error",
            "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0",
            "-af", f"alimiter=limit={PEAK_MAX}:attack=5:release=50:level=disabled",
            "-ar", str(OUT_RATE), "-b:a", BITRATE, "-f", "mp3", "pipe:1",
        ],
        input=samples.astype("<f4").tobytes(),
        capture_output=True,
        check=True,
    )
    return done.stdout


class Speaker:
    """Loads the model once; speak() is blocking (run it in a thread)."""

    def __init__(self) -> None:
        import sherpa_onnx as so  # heavy import, keep lazy

        d = os.environ.get("TTS_MODEL_DIR", "/model")
        self.so = so
        self.tts = so.OfflineTts(
            so.OfflineTtsConfig(
                model=so.OfflineTtsModelConfig(
                    supertonic=so.OfflineTtsSupertonicModelConfig(
                        duration_predictor=f"{d}/duration_predictor.int8.onnx",
                        text_encoder=f"{d}/text_encoder.int8.onnx",
                        vector_estimator=f"{d}/vector_estimator.int8.onnx",
                        vocoder=f"{d}/vocoder.int8.onnx",
                        tts_json=f"{d}/tts.json",
                        unicode_indexer=f"{d}/unicode_indexer.bin",
                        voice_style=f"{d}/voice.bin",
                    ),
                    num_threads=int(os.environ.get("TTS_THREADS", 1)),
                )
            )
        )

    def raw(self, text: str, sid: int, speed: float) -> tuple[np.ndarray, int]:
        """What the model says, untouched."""
        g = self.so.GenerationConfig()
        g.sid = sid
        g.speed = speed
        g.num_steps = NUM_STEPS
        g.extra = {"lang": "en"}
        audio = self.tts.generate(text, g)
        samples = np.asarray(audio.samples, dtype=np.float32)
        if not len(samples) or not np.abs(samples).max():
            raise RuntimeError("the model made no sound")
        return samples, audio.sample_rate

    def speak(self, text: str, voice: str, speed: float) -> bytes:
        asked = model_speed(voice, speed)
        parts = []
        made = phrases(spoken(text))
        for i, (phrase, gap) in enumerate(made):
            samples, rate = self.raw(phrase, VOICES[voice][0], asked * pace(phrase))
            lead = 0 if i else LEAD_SEC
            tail = TAIL_SEC if i == len(made) - 1 else 0
            parts.append(level(trim(samples, rate, lead, tail), rate))
            parts.append(np.zeros(int(gap * rate), dtype=np.float32))
        return encode_mp3(np.concatenate(parts), rate)
