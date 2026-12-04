"""Bound structured request bodies without reading approved image uploads early."""

import asyncio
import re

from starlette.datastructures import Headers

from app.core.errors import ApiError, error_response

STRUCTURED_LIMIT = 512 * 1024
IMAGE_LIMIT = 5 * 1024 * 1024
IMAGE_ROUTE = re.compile(r"/api/v1/cases/[a-fA-F0-9-]{36}/advanced-detection/image")


class RequestLimits:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in {"POST", "PATCH", "PUT", "DELETE"}:
            return await self.app(scope, receive, send)

        image_route = scope["method"] == "POST" and IMAGE_ROUTE.fullmatch(scope["path"])
        limit = IMAGE_LIMIT if image_route else STRUCTURED_LIMIT
        length = Headers(scope=scope).get("content-length")
        try:
            if length is not None and int(length) > limit:
                return await self.reject(scope, receive, send)
        except ValueError:
            return await error_response(ApiError(400, "VALIDATION_ERROR", "Invalid request length."))(scope, receive, send)

        # The image route separately enforces consent, length and its own timeout while streaming.
        if image_route:
            return await self.app(scope, receive, send)

        body = bytearray()
        try:
            async with asyncio.timeout(10):
                while True:
                    message = await receive()
                    if message["type"] == "http.disconnect":
                        return
                    chunk = message.get("body", b"")
                    if len(body) + len(chunk) > limit:
                        return await self.reject(scope, receive, send)
                    body.extend(chunk)
                    if not message.get("more_body"):
                        break
        except TimeoutError:
            return await error_response(ApiError(408, "REQUEST_TIMEOUT", "The request took too long."))(scope, receive, send)

        completed = False

        async def replay():
            nonlocal completed
            if completed:
                return await receive()
            completed = True
            payload = bytes(body)
            body.clear()
            return {"type": "http.request", "body": payload, "more_body": False}

        await self.app(scope, replay, send)

    @staticmethod
    async def reject(scope, receive, send):
        await error_response(ApiError(413, "PAYLOAD_TOO_LARGE", "This request exceeds the supported size."))(
            scope, receive, send,
        )
