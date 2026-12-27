import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from app import create_app

GOOD = {"text": "Hi.", "voice": "af_heart", "speed": 0.95}


class FakeSpeaker:
    def __init__(self):
        self.lines = []
        self.go = threading.Event()
        self.go.set()
        self.at_once = self.most_at_once = 0

    def speak(self, text, voice, speed):
        self.at_once += 1
        self.most_at_once = max(self.most_at_once, self.at_once)
        self.go.wait(5)
        self.at_once -= 1
        if text == "boom":
            raise RuntimeError("boom")
        self.lines.append((text, voice, speed))
        return b"ID3"


@pytest.fixture
def speaker():
    return FakeSpeaker()


@pytest.fixture
def client(speaker):
    with TestClient(create_app(speaker, queue_max=2)) as c:
        yield c


def test_speaks(client, speaker):
    r = client.post("/speak", json=GOOD)
    assert (r.status_code, r.headers["content-type"], r.content) == (200, "audio/mpeg", b"ID3")
    assert speaker.lines == [("Hi.", "af_heart", 0.95)]


@pytest.mark.parametrize(
    "send, code",
    [
        ({"json": GOOD | {"text": ""}}, "bad_text"),
        ({"json": GOOD | {"voice": "x"}}, "bad_voice"),
        ({"json": GOOD | {"speed": 2}}, "bad_speed"),
        ({"content": "{not json"}, "bad_json"),
        ({"content": "x" * 5000}, "too_large"),
        ({"content": ""}, "bad_text"),
    ],
)
def test_bad_input_is_422(client, send, code):
    r = client.post("/speak", **send)
    assert (r.status_code, r.json()) == (422, {"detail": {"code": code}})


def test_health_and_unknown_paths(client):
    assert client.get("/health").json() == {"ok": True}
    for r in (client.get("/nope"), client.get("/speak")):
        assert (r.status_code, r.json()) == (404, {"detail": {"code": "not_found"}})


def test_a_failure_is_500_and_does_not_block_the_next(client):
    assert client.post("/speak", json=GOOD | {"text": "boom"}).status_code == 500
    assert client.post("/speak", json=GOOD).status_code == 200


def test_one_at_a_time_and_busy_past_the_queue(client, speaker):
    speaker.go.clear()
    with ThreadPoolExecutor(6) as pool:
        asked = [pool.submit(client.post, "/speak", json=GOOD) for _ in range(6)]
        # One being made and two waiting; the other three are refused at once.
        while sum(f.done() for f in asked) < 3:
            pass
        speaker.go.set()
        codes = sorted(f.result().status_code for f in asked)
    assert codes == [200, 200, 200, 503, 503, 503]
    assert speaker.most_at_once == 1
