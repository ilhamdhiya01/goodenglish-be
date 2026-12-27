"""The contract the backend relies on, checked against a running service.
Run it on both voices (skipped without TTS_URL):

    TTS_URL=http://127.0.0.1:8200 pytest tests/test_contract.py   # Kokoro
    TTS_URL=http://127.0.0.1:8201 pytest tests/test_contract.py   # Supertonic
"""

import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest

URL = os.environ.get("TTS_URL")
pytestmark = pytest.mark.skipif(not URL, reason="needs TTS_URL")
GOOD = {"text": "Hello there.", "voice": "af_heart", "speed": 0.95}


def post(body):
    content = body if isinstance(body, str) else json.dumps(body)
    return httpx.post(f"{URL}/speak", content=content, timeout=120)


@pytest.mark.parametrize("voice", ["af_heart", "am_michael", "am_fenrir"])
@pytest.mark.parametrize("speed", [0.95, 0.8])
def test_speaks_mono_mp3(voice, speed):
    r = post(GOOD | {"voice": voice, "speed": speed})
    assert (r.status_code, r.headers["content-type"]) == (200, "audio/mpeg")
    info = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,channels", "-of", "csv=p=0", "-"],
        input=r.content, capture_output=True, check=True,
    ).stdout.decode().strip()
    assert info == "mp3,1"


@pytest.mark.parametrize(
    "body, code",
    [
        (GOOD | {"text": "  "}, "bad_text"),
        (GOOD | {"text": "a" * 501}, "bad_text"),
        (GOOD | {"voice": "nobody"}, "bad_voice"),
        (GOOD | {"speed": 0.6}, "bad_speed"),
        (GOOD | {"speed": 1.4}, "bad_speed"),
        ("{not json", "bad_json"),
        ("x" * 5000, "too_large"),
    ],
)
def test_bad_input_is_422(body, code):
    r = post(body)
    assert (r.status_code, r.json()) == (422, {"detail": {"code": code}})


def test_health_and_unknown_path():
    r = httpx.get(f"{URL}/health")
    assert (r.status_code, r.json()) == (200, {"ok": True})
    r = httpx.get(f"{URL}/nope")
    assert (r.status_code, r.json()) == (404, {"detail": {"code": "not_found"}})


def test_busy_past_one_running_and_four_waiting():
    with ThreadPoolExecutor(8) as pool:
        answers = list(pool.map(post, [GOOD] * 8))
    assert sorted(r.status_code for r in answers) == [200] * 5 + [503] * 3
    assert all(r.json() == {"detail": {"code": "busy"}} for r in answers if r.status_code == 503)
