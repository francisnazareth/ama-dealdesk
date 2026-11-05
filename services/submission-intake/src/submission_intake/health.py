from collections.abc import Callable

from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route


def create_health_app(worker_is_alive: Callable[[], bool]) -> Starlette:
    async def live(_: Request) -> JSONResponse:
        if not worker_is_alive():
            return JSONResponse({"status": "unhealthy"}, status_code=503)
        return JSONResponse({"status": "live"})

    return Starlette(routes=[Route("/live", live, methods=["GET"])])
