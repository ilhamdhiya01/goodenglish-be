from dataclasses import dataclass

import numpy as np

from core import (
    EncodeOnce,
    Settings,
    Transcriber,
    heard_word,
    is_hallucination,
    join_segments,
    keep_segment,
    pick_language,
    sounds_not_english,
)

S = Settings()


@dataclass
class Seg:
    text: str
    no_speech_prob: float = 0.05
    avg_logprob: float = -0.3


def test_keeps_grammar_mistakes_exactly():
    segs = [Seg(" I go to event yesterday."), Seg(" She is work in Jakarta.")]
    assert join_segments(segs, "en", S) == "I go to event yesterday. She is work in Jakarta."


def test_drops_segments_whisper_thinks_are_silence():
    assert not keep_segment(Seg(" you", no_speech_prob=0.9, avg_logprob=-1.4), S)
    # Confident words are kept even when no_speech_prob is high.
    assert keep_segment(Seg(" Yes.", no_speech_prob=0.7, avg_logprob=-0.2), S)
    # Unsure words in clear speech are kept.
    assert keep_segment(Seg(" Hmm okay", no_speech_prob=0.1, avg_logprob=-1.5), S)


def test_whole_result_hallucinations_become_empty():
    assert join_segments([Seg(" Thank you for watching!")], "en", S) == ""
    assert join_segments([Seg(" Terima kasih telah menonton.")], "id", S) == ""
    assert join_segments([Seg(" Subtitles by the Amara.org community")], "en", S) == ""


def test_short_real_answers_are_not_hallucinations():
    assert join_segments([Seg(" Thank you.")], "en", S) == "Thank you."
    assert join_segments([Seg(" Bye!")], "en", S) == "Bye!"
    assert not is_hallucination("Thank you for the coffee", "en")


def test_prompt_echo_on_silence_is_dropped():
    assert is_hallucination(
        "Umm, I go to... uh, yesterday I am meet my friend. She is work in Jakarta.", "en"
    )
    assert is_hallucination("I go to, uh, yesterday I am meet my friend. She is work in Jakarta", "en")
    assert is_hallucination("Eh, aku... ya, aku kerja di Jakarta, hmm, udah dua tahun.", "id")


def test_a_real_answer_that_overlaps_the_prompt_is_kept():
    # The prompt is built from typical mistakes; learners really say these.
    assert not is_hallucination("Yesterday I am meet my friend.", "en")
    assert not is_hallucination("She is work in Jakarta.", "en")
    assert not is_hallucination("Aku kerja di Jakarta.", "id")
    assert join_segments([Seg(" Yesterday I am meet my friend.")], "en", S) == (
        "Yesterday I am meet my friend."
    )


def test_empty_is_empty():
    assert join_segments([], "en", S) == ""
    assert join_segments([Seg("  ")], "en", S) == ""


def test_clearly_another_language_is_not_english():
    # Measured on the sample clips (Indonesian sentences vs English ones).
    assert sounds_not_english("id", 0.85, {"id": 0.85, "ms": 0.13, "en": 0.0})
    assert not sounds_not_english("en", 0.96, {"en": 0.96})
    # Accented or very short English: unsure, so it is let through.
    assert not sounds_not_english("en", 0.26, {"en": 0.26, "id": 0.01})
    assert not sounds_not_english("ms", 0.55, {"ms": 0.55, "en": 0.3})
    assert not sounds_not_english("id", 0.4, {"id": 0.4, "en": 0.1})


def test_auto_is_english_unless_clearly_indonesian():
    assert pick_language("id", 0.9, {"id": 0.9, "en": 0.05}) == "id"
    assert pick_language("ms", 0.6, {"ms": 0.6, "id": 0.3, "en": 0.05}) == "id"
    assert pick_language("id", 0.5, {"id": 0.5, "en": 0.4}) == "en"  # accented
    assert pick_language("cy", 0.9, {"cy": 0.9, "en": 0.01}) == "en"
    assert pick_language("en", 0.9, {"en": 0.9}) == "en"


def test_the_same_audio_is_encoded_once():
    calls = []
    encode = EncodeOnce(lambda x: calls.append(1) or x.sum())
    a = np.ones(3)
    assert encode(a) == 3 and encode(a.copy()) == 3 and len(calls) == 1
    assert encode(a * 2) == 6 and len(calls) == 2


def auto(heard, **written):
    """`auto` with what Whisper would write per language."""
    t = Transcriber.__new__(Transcriber)
    t.s = S
    t.write = lambda audio, language, hint="": written[language]
    t.heard = lambda: heard
    return t.transcribe(None, "auto")


def test_auto_drops_words_whisper_made_up():
    # From muffled speech: out of the prompt, and unsure.
    assert auto("en", en=[Seg(" She is my friend.", avg_logprob=-0.91)]) == ""
    assert auto("en", en=[Seg(" I go to event yesterday.", avg_logprob=-0.1)]) == "I go to event yesterday."


def test_auto_writes_indonesian_however_unsure_the_english_was():
    en = [Seg(" This is my favorite food.", avg_logprob=-1.01)]
    assert auto("id", en=en, id=[Seg(" Makanan favorit aku.", avg_logprob=-0.1)]) == "Makanan favorit aku."
    assert auto("id", en=en, id=[Seg(" Terima kasih.", avg_logprob=-1.16)]) == ""


def test_heard_word_takes_the_clear_winner_only():
    assert heard_word({"ship": -0.4, "sheep": -5.0}) == "ship"
    assert heard_word({"ship": -5.0, "sheep": -0.4}) == "sheep"
    # Too close to call.
    assert heard_word({"ship": -1.2, "sheep": -1.9}) == ""
    # Some other word: both fit badly, however far apart they are.
    assert heard_word({"ship": -9.0, "sheep": -14.0}) == ""
