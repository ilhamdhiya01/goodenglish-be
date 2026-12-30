"""Speech-to-text for GoodEnglish "Main peran": faster-whisper, verbatim.

Everything here is plain Python so it can be tested without the model.
The learner's own mistakes are the point of the exercise, so the output
must be exactly what was said: no auto-detected language, no fallback
temperatures, no "previous text" conditioning, and a prompt full of
ungrammatical speech so Whisper doesn't tidy the sentence up.
"""

from __future__ import annotations

import math
import os
import re
from dataclasses import dataclass
from typing import Iterable, Protocol

import numpy as np

SAMPLE_RATE = 16000
LANGUAGES = ("en", "id")
# Ngobrol Live: the learner may switch to Indonesian halfway a talk.
AUTO = "auto"

# Shows Whisper the style we want: hesitant, ungrammatical, kept as said.
INITIAL_PROMPTS = {
    "en": "Umm, I go to... uh, yesterday I am meet my friend. She is work in Jakarta.",
    "id": "Eh, aku... ya, aku kerja di Jakarta, hmm, udah dua tahun.",
}

# Ngobrol Live: from muffled or noisy speech Whisper makes up a sentence out
# of the prompt above ("I am meet my friend" to an answer about food), which
# then lands in the learner's corrections. Words it is this unsure of are
# dropped: a missing line is better than words nobody said. Measured on 36
# machine-voice clips (Dec 2026): right sentences -0.55 or higher, made-up
# ones -0.67 or lower, one at -0.50.
# shortcut: not measured on real Indonesian accents; loosen it when their
# correct sentences go missing.
SURE_MIN = -0.65

# What Whisper "hears" in silence or noise (from its subtitle training data).
# Only dropped when it is the whole result: a learner may well say "thank
# you", so short everyday phrases are deliberately NOT in this list.
HALLUCINATIONS = {
    "thank you for watching",
    "thanks for watching",
    "thank you so much for watching",
    "thank you for watching please subscribe",
    "please subscribe",
    "like and subscribe",
    "dont forget to like and subscribe",
    "see you in the next video",
    "see you next time",
    "subtitles by",
    "subtitles by the amara org community",
    "subtitled by",
    "transcribed by",
    "translated by",
    "terima kasih telah menonton",
    "terima kasih sudah menonton",
    "terima kasih telah menyaksikan",
    "jangan lupa subscribe",
    "jangan lupa like dan subscribe",
    "sampai jumpa di video berikutnya",
    "subtitle oleh",
    "diterjemahkan oleh",
    "disarikan oleh",
}

# Subtitle credits ("Subtitles by …", "Diterjemahkan oleh …") are never a
# learner's answer, whatever follows them.
HALLUCINATION_PREFIXES = (
    "subtitles by",
    "subtitled by",
    "transcribed by",
    "translated by",
    "captions by",
    "subtitle oleh",
    "diterjemahkan oleh",
    "disarikan oleh",
)

NO_SPEECH_MESSAGE = "Suaramu tidak terdengar, coba lagi ya."

NOT_ENGLISH_MESSAGE = "Kedengarannya bukan bahasa Inggris. Ucapkan dalam bahasa Inggris, ya."


class NotEnglish(Exception):
    """Checking an English phrase, but the learner spoke another language."""


def sounds_not_english(top: str, top_prob: float, probs: dict) -> bool:
    """Forced to English, Whisper translates other speech instead of failing
    ("Saya mau pesan dua kopi" → "I want to order two coffees"), so a
    learner could pass an English phrase by saying it in Indonesian. Clearly
    another language: the top guess isn't English with ≥ 0.5, and English
    itself is under 0.2. Deliberately loose so accented English still counts
    (on the sample clips English is ≥ 0.96, Indonesian sentences 0.00)."""
    return top != "en" and top_prob >= 0.5 and probs.get("en", 0.0) < 0.2


# Whisper hears Indonesian as one of these.
LIKE_INDONESIAN = ("id", "ms", "jw", "su")


def pick_language(top: str, top_prob: float, probs: dict) -> str:
    """English unless it is clearly Indonesian: short or accented English is
    easily taken for some other language."""
    foreign = top in LIKE_INDONESIAN and sounds_not_english(top, top_prob, probs)
    return "id" if foreign else "en"


# "Ucapkan": which of two words was said (ship or sheep). Writing it down
# freely isn't enough: "ship" comes back as a rude word and "three" as "3".
# So both words are scored on the same audio, and which one the learner was
# asked for is never sent. Measured on 164 dictionary recordings of single
# words by real people (Dec 2026, docs/ucapkan/RENCANA.md in goodenglish-fe).
# shortcut: not measured on single words by Indonesian speakers yet.
CLEAR_GAP = 1.0  # the two scores closer than this: can't tell
WORD_MIN = -8.5  # both scores lower than this: some other word


def heard_word(scores: dict[str, float]) -> str:
    """The word that fits best, or "" when it can't be told."""
    best, other = sorted(scores, key=scores.get, reverse=True)
    if scores[best] < WORD_MIN or scores[best] - scores[other] < CLEAR_GAP:
        return ""
    return best


# A hint is the phrase the learner is expected to say (Kosakata's "Tandai
# hafal" asks them to say an expression). It switches transcribe() to
# checking: a neutral prompt and a language check. Never fed to the model.
HINT_MAX_CHARS = 200


def env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


def env_float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    model: str = "small"
    device: str = "cpu"
    compute_type: str = "int8"
    cpu_threads: int = 2
    beam_size: int = 5
    max_bytes: int = 5_000_000
    max_sec: float = 60.0
    # A segment is dropped as "no speech" when Whisper thinks it is silence
    # (no_speech_prob above this) AND isn't confident in its words
    # (avg_logprob below LOGPROB_MIN) - Whisper's own rule.
    no_speech_max: float = 0.6
    logprob_min: float = -1.0
    concurrency: int = 1
    queue_max: int = 4
    models_dir: str = "/models"

    @staticmethod
    def from_env() -> "Settings":
        return Settings(
            model=os.environ.get("STT_MODEL", "small"),
            device=os.environ.get("STT_DEVICE", "cpu"),
            compute_type=os.environ.get("STT_COMPUTE_TYPE", "int8"),
            cpu_threads=env_int("STT_CPU_THREADS", 2),
            beam_size=env_int("STT_BEAM_SIZE", 5),
            max_bytes=env_int("STT_MAX_BYTES", 5_000_000),
            max_sec=env_float("STT_MAX_SEC", 60.0),
            no_speech_max=env_float("STT_NO_SPEECH_MAX", 0.6),
            logprob_min=env_float("STT_LOGPROB_MIN", -1.0),
            concurrency=max(1, env_int("STT_CONCURRENCY", 1)),
            queue_max=max(0, env_int("STT_QUEUE_MAX", 4)),
            models_dir=os.environ.get("STT_MODELS_DIR", "/models"),
        )


class Segment(Protocol):
    text: str
    no_speech_prob: float
    avg_logprob: float


def _words(text: str) -> str:
    """Lowercase letters/digits only, for comparing phrases."""
    text = text.lower().replace("'", "").replace("’", "")
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def keep_segment(seg: Segment, s: Settings) -> bool:
    return not (seg.no_speech_prob > s.no_speech_max and seg.avg_logprob < s.logprob_min)


def is_hallucination(text: str, language: str) -> bool:
    w = _words(text)
    if not w:
        return True
    if w in HALLUCINATIONS or w.startswith(HALLUCINATION_PREFIXES):
        return True
    # On silence Whisper sometimes just repeats its prompt back. Only most
    # of the prompt counts as an echo: the prompt is made of typical learner
    # mistakes, so a learner may well say a piece of it for real
    # ("Yesterday I am meet my friend").
    prompt = _words(INITIAL_PROMPTS.get(language, ""))
    return w in prompt and len(w) >= 0.6 * len(prompt)


def join_segments(segments: Iterable[Segment], language: str, s: Settings) -> str:
    """The transcript: kept segments joined, or "" for silence/hallucination."""
    text = " ".join(seg.text.strip() for seg in segments if keep_segment(seg, s))
    text = re.sub(r"\s+", " ", text).strip()
    return "" if is_hallucination(text, language) else text


def sure(segments: Iterable[Segment]) -> list[Segment]:
    return [seg for seg in segments if seg.avg_logprob >= SURE_MIN]


class EncodeOnce:
    """Encoding is nearly all of the work. Finding the language and writing
    the same audio again in Indonesian reuse the last one.

    shortcut: one transcription at a time (STT_CONCURRENCY=1); with more, the
    language could be read from someone else's audio."""

    def __init__(self, encode):
        self.encode = encode
        self.last = None

    def __call__(self, features):
        last = self.last
        if last is None or not np.array_equal(last[0], features):
            last = self.last = (features, self.encode(features))
        return last[1]


class Transcriber:
    """Loads the model once; transcribe() is blocking (run it in a thread)."""

    def __init__(self, s: Settings):
        from faster_whisper import WhisperModel  # heavy import, keep lazy

        self.s = s
        self.model = WhisperModel(
            s.model,
            device=s.device,
            compute_type=s.compute_type,
            cpu_threads=s.cpu_threads,
            download_root=s.models_dir,
        )
        self.model.encode = EncodeOnce(self.model.encode)

    def heard(self) -> str:
        """The language of the audio transcribed last."""
        found = self.model.model.detect_language(self.model.encode.last[1])[0]
        probs = {token[2:-2]: p for token, p in found}  # "<|en|>"
        top = max(probs, key=probs.get)
        return pick_language(top, probs[top], probs)

    def assert_english(self, audio) -> None:
        """Raises NotEnglish when the speech is clearly another language."""
        try:
            top, prob, probs = self.model.detect_language(audio, vad_filter=True)
        except Exception:
            # e.g. nothing left after VAD: transcribe() reports no speech.
            return
        if sounds_not_english(top, prob, dict(probs)):
            raise NotEnglish(top)

    def decode(self, path: str):
        """16 kHz mono float32 samples (any format ffmpeg/PyAV reads)."""
        from faster_whisper import decode_audio

        return decode_audio(path, sampling_rate=SAMPLE_RATE)

    def transcribe(self, audio, language: str, hint: str = "") -> str:
        hint = hint.strip()[:HINT_MAX_CHARS]
        if language == AUTO:
            # Unsure words are dropped last: English written from Indonesian
            # speech is always unsure.
            segments = self.write(audio, "en")
            if join_segments(segments, "en", self.s) and self.heard() == "id":
                return join_segments(sure(self.write(audio, "id")), "id", self.s)
            return join_segments(sure(segments), "en", self.s)
        if hint and language == "en":
            self.assert_english(audio)
        return join_segments(self.write(audio, language, hint), language, self.s)

    def compare(self, audio, words: list[str]) -> str | None:
        """Which of two English words was said; "" when unclear, None when
        there is no speech."""
        from faster_whisper.audio import pad_or_trim
        from faster_whisper.tokenizer import Tokenizer
        from faster_whisper.vad import get_speech_timestamps

        parts = get_speech_timestamps(audio)
        if not parts:
            return None
        # The longest piece: clicks and breaths around the word are short.
        part = max(parts, key=lambda p: p["end"] - p["start"])
        features = self.model.feature_extractor(audio[part["start"] : part["end"]])
        encoded = self.model.encode(pad_or_trim(features))
        tok = Tokenizer(self.model.hf_tokenizer, True, task="transcribe", language="en")
        start = [*tok.sot_sequence, tok.no_timestamps]
        scores = {}
        for word in words:
            tokens = tok.encode(f" {word.capitalize()}.")
            found = self.model.model.align(encoded, start, [tokens], [features.shape[-1]])
            scores[word] = sum(math.log(max(p, 1e-12)) for p in found[0].text_token_probs)
        return heard_word(scores)

    def write(self, audio, language: str, hint: str = "") -> list[Segment]:
        segments, _info = self.model.transcribe(
            audio,
            language=language,
            task="transcribe",
            beam_size=self.s.beam_size,
            temperature=0.0,
            condition_on_previous_text=False,
            # Checking a known phrase: no "broken English" style prompt (it
            # pulls short phrases towards learner mistakes). The phrase itself
            # is NOT given as hotwords: it made Whisper write what was
            # expected rather than what was said ("wok on" came back as
            # "worked on", Nov 2026).
            initial_prompt=None if hint else INITIAL_PROMPTS[language],
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500},
            without_timestamps=True,
        )
        # `segments` is lazy: iterating it is what runs the model.
        return list(segments)
