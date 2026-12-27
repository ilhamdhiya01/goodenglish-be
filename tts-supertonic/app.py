"""HTTP API of the Supertonic voice service. Internal only: just the backend
calls it. Same contract as the Kokoro service (tts/app.mjs):
POST /speak {text, voice, speed} → audio/mpeg, GET /health."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response
from starlette.exceptions import HTTPException

from core import BadRequest, Speaker, parse_request

log = logging.getLogger("uvicorn.error")
BODY_MAX = 4096


def error(status: int, code: str) -> JSONResponse:
    return JSONResponse({"detail": {"code": code}}, status)


def create_app(speaker: object | None = None, queue_max: int | None = None) -> FastAPI:
    limit = int(os.environ.get("TTS_QUEUE_MAX", 4)) if queue_max is None else queue_max
    state = {"speaker": speaker, "waiting": 0}
    one_at_a_time = asyncio.Lock()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if state["speaker"] is None:
            t0 = time.perf_counter()
            state["speaker"] = Speaker()
            log.info("model ready in %.1fs", time.perf_counter() - t0)
        yield

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(HTTPException)
    async def not_found(_req: Request, _err: HTTPException):
        return error(404, "not_found")

    @app.get("/health")
    async def health():
        ok = state["speaker"] is not None
        return JSONResponse({"ok": ok}, 200 if ok else 503)

    @app.post("/speak")
    async def speak(req: Request):
        try:
            body = b""
            async for chunk in req.stream():
                body += chunk
                if len(body) > BODY_MAX:
                    raise BadRequest("too_large")
            try:
                data = json.loads(body or b"{}")
            except ValueError:
                raise BadRequest("bad_json") from None
            line = parse_request(data)
        except BadRequest as err:
            return error(422, str(err))
        # More than `limit` waiting: refused, a longer queue only makes
        # everyone wait (the model is CPU-bound).
        if one_at_a_time.locked() and state["waiting"] >= limit:
            return error(503, "busy")
        state["waiting"] += 1
        try:
            await one_at_a_time.acquire()
        finally:
            state["waiting"] -= 1
        try:
            mp3 = await run_in_threadpool(state["speaker"].speak, *line)
        except Exception:
            log.exception("speak failed")
            return error(500, "failed")
        finally:
            one_at_a_time.release()
        return Response(mp3, media_type="audio/mpeg")

    return app


app = create_app()
