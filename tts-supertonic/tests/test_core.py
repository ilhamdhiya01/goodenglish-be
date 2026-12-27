import subprocess

import numpy as np
import pytest

import core
from core import BadRequest, active_db, encode_mp3, level, model_speed, parse_request, trim

RATE = 44100


def tone(sec, amp, hz=300):
    return (amp * np.sin(2 * np.pi * hz * np.arange(int(sec * RATE)) / RATE)).astype(np.float32)


def silence(sec):
    return np.zeros(int(sec * RATE), dtype=np.float32)


def test_keeps_a_good_request_trimmed_and_rounded():
    body = {"text": "  Hi there.  ", "voice": "af_heart", "speed": 0.951}
    assert parse_request(body) == ("Hi there.", "af_heart", 0.95)


@pytest.mark.parametrize(
    "change, code",
    [
        ({"text": "   "}, "bad_text"),
        ({"text": 5}, "bad_text"),
        ({"text": "a" * 501}, "bad_text"),
        ({"voice": "zz_nobody"}, "bad_voice"),
        ({"voice": ["af_heart"]}, "bad_voice"),
        ({"speed": 0.6}, "bad_speed"),
        ({"speed": "fast"}, "bad_speed"),
        ({"speed": None}, "bad_speed"),
        ({"speed": float("nan")}, "bad_speed"),
    ],
)
def test_refuses_a_bad_request(change, code):
    with pytest.raises(BadRequest, match=code):
        parse_request({"text": "Hi", "voice": "af_heart", "speed": 0.95} | change)


def test_refuses_what_is_not_an_object():
    for body in (None, [], "Hi"):
        with pytest.raises(BadRequest, match="bad_text"):
            parse_request(body)


def test_speed_goes_through_the_measured_points():
    for voice, (_, points) in core.VOICES.items():
        for asked, made in points:
            assert model_speed(voice, asked) == made


def test_trim_leaves_a_short_pause():
    out = trim(np.concatenate([silence(0.5), tone(1, 0.3), silence(0.5)]), RATE)
    assert len(out) / RATE == pytest.approx(1 + core.LEAD_SEC + core.TAIL_SEC, abs=0.02)


def test_trim_keeps_a_quiet_first_and_last_sound():
    # An f or th can be 40 dB under the vowel.
    x = np.concatenate([silence(0.5), tone(0.1, 0.003), tone(0.5, 0.3), tone(0.1, 0.003), silence(0.5)])
    assert len(trim(x, RATE)) / RATE >= 0.7 + core.LEAD_SEC + core.TAIL_SEC - 0.02


def test_level_brings_quiet_and_loud_lines_together():
    for amp in (0.02, 0.5):
        assert active_db(level(tone(1, amp), RATE), RATE) == pytest.approx(core.LOUDNESS_DB, abs=0.1)


def test_level_does_not_count_pauses():
    x = level(np.concatenate([tone(1, 0.1), silence(2), tone(1, 0.1)]), RATE)
    assert np.abs(x).max() == pytest.approx(np.abs(level(tone(1, 0.1), RATE)).max(), rel=0.02)


def decode(mp3):
    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", "pipe:0", "-f", "f32le", "pipe:1"],
        input=mp3, capture_output=True, check=True,
    ).stdout
    return np.frombuffer(raw, "<f4")


def test_mp3_holds_peaks_down_and_keeps_the_rest():
    # Quiet speech with one loud burst that would be at three times full scale.
    x = tone(1, 0.2)
    x[20000:20400] *= 15
    out = decode(encode_mp3(x, RATE))
    assert np.abs(out).max() < 1
    assert np.abs(out[4000:15000]).max() == pytest.approx(0.2, abs=0.02)


def test_mp3_is_mono_44_khz_160_kbps():
    info = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels,bit_rate",
         "-of", "csv=p=0", "-"],
        input=encode_mp3(tone(1, 0.3), RATE), capture_output=True, check=True,
    ).stdout.decode().strip()
    assert info == "mp3,44100,1,160000"
