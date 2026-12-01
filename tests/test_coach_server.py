"""Hosted coach server (coach/server.py) without a model, key or network."""
import asyncio
import base64
import json
import tempfile
import unittest
from http import HTTPStatus
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

try:
    import numpy as np
    from coach import server
except ImportError:  # minimal CI without numpy/jsonschema
    server = None


class FakeConnection:
    def respond(self, status, text):
        return (status, text)


def request(path, origin="http://127.0.0.1:5173"):
    return SimpleNamespace(path=path, headers={"Origin": origin} if origin else {})


class FakeSocket:
    def __init__(self):
        self.sent = []

    async def send(self, payload):
        self.sent.append(json.loads(payload))


@unittest.skipIf(server is None, "coach server dependencies not installed")
class CoachServerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data = Path(self.tmp.name)
        self.srv = server.CoachServer(origins=set(server.DEFAULT_ORIGINS),
                                      data=self.data, max_sessions=1)

    def tearDown(self):
        self.tmp.cleanup()

    def check(self, path, origin="http://127.0.0.1:5173"):
        result = self.srv.process_request(FakeConnection(), request(path, origin))
        return result[0] if result else None

    def test_gate(self):
        good = "/coach?player=p-0123456789"
        self.assertIsNone(self.check(good))
        self.assertIsNone(self.check(good, origin="https://omniriff.vercel.app"))
        self.assertIsNone(self.check(good, origin="https://omniriff.courses"))
        self.assertIsNone(self.check(good, origin="https://www.omniriff.courses"))
        self.assertEqual(self.check(good, origin="https://evil.example"), HTTPStatus.FORBIDDEN)
        self.assertEqual(self.check("/coach?player=../x"), HTTPStatus.BAD_REQUEST)
        self.assertEqual(self.check("/healthz"), HTTPStatus.OK)
        self.assertEqual(self.check("/other"), HTTPStatus.NOT_FOUND)
        self.srv.sessions.add(object())
        self.assertEqual(self.check(good), HTTPStatus.SERVICE_UNAVAILABLE)

    def test_public_handshake_needs_no_passcode_but_rejects_invalid_protocol(self):
        class HelloSocket(FakeSocket):
            def __init__(self, first):
                super().__init__()
                self.first = first
                self.closed = None
                self.request = SimpleNamespace(path="/coach?player=p-0123456789")

            async def recv(self):
                return self.first

            async def close(self, code, reason):
                self.closed = (code, reason)

            def __aiter__(self):
                return self

            async def __anext__(self):
                raise StopAsyncIteration

        async def run(first):
            sock = HelloSocket(first)
            await self.srv.handle(sock)
            return sock
        for first in (json.dumps({"type": "coach.say", "text": "hi"}), "not json"):
            sock = asyncio.run(run(first))
            self.assertEqual(sock.closed[0], 4400)
            self.assertEqual(sock.sent, [])          # no session or model before the handshake
            self.assertEqual(self.srv.sessions, set())

        session = Mock(id="test-session", feed=SimpleNamespace(frame={"type": "coach.frame"}),
                       thread=Mock(), close=Mock())
        with patch.object(server, "Session", return_value=session) as create:
            sock = asyncio.run(run(json.dumps({"type": "omniriff.hello"})))
        self.assertIsNone(sock.closed)
        self.assertEqual(sock.sent, [{"type": "coach.frame"}])
        create.assert_called_once()
        session.thread.start.assert_called_once()
        session.close.assert_called_once()
        self.assertEqual(self.srv.sessions, set())

        # Keep the race check after the handshake as well as HTTP admission.
        self.srv.sessions.add(object())
        with patch.object(server, "Session") as create:
            sock = asyncio.run(run(json.dumps({"type": "omniriff.hello"})))
        self.assertEqual(sock.closed[0], 4503)
        create.assert_not_called()

    def test_take_upload_control_and_practice(self):
        async def run():
            sock = FakeSocket()
            session = server.Session(self.srv, sock, "p-0123456789")
            sr = 16000
            t = np.arange(sr * 2) / sr
            pcm = (0.3 * np.sin(2 * np.pi * 220 * t) * 32767).astype("<i2").tobytes()
            hands = [{"timestamp_ms": 1_800_000_000_000 + i * 33, "wrist": [0.5, 0.5], "confidence": 0.9}
                     for i in range(10)] + [{"timestamp_ms": 5, "wrist": [2, 2]}]
            result = session.take({"samplerate": sr, "started_unix_ms": 1_800_000_000_000,
                                   "pcm16_b64": base64.b64encode(pcm).decode(), "hands": hands})
            self.assertEqual(result, "ok")
            sidecar = json.loads(next(session.takes.glob("*.json")).read_text())
            self.assertEqual(sidecar["samplerate"], sr)
            self.assertAlmostEqual(sidecar["seconds"], 2.0, places=2)
            lines = session.hand_log.read_text().splitlines()
            self.assertEqual(len(lines), 10)  # the out-of-range sample is dropped
            self.assertEqual(json.loads(lines[0])["strum_hand"], "Right")
            self.assertEqual(session.take({"samplerate": 3, "started_unix_ms": 1, "pcm16_b64": ""}), "bad samplerate")
            self.assertEqual(session.take({"samplerate": sr, "started_unix_ms": 1,
                                           "pcm16_b64": base64.b64encode(b"\0\0" * 100).decode()}),
                             "take length out of range")
            session.rig.send("bypass")
            session.practice()
            await asyncio.sleep(0.05)
            self.assertIn({"type": "omniriff.control", "control": "bypass", "value": None}, sock.sent)
            self.assertEqual(session.state.snapshot()["pedal"]["practice_count"], 1)
            self.assertTrue((session.workspace / "skills").is_dir())
            session.close()
        asyncio.run(run())


if __name__ == "__main__":
    unittest.main()
