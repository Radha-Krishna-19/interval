"""Serves the built website from the same address as the API (so no CORS is needed)."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from starlette.middleware.gzip import GZipMiddleware
from starlette.staticfiles import StaticFiles

from .core.errors import not_found


def mount_website(app: FastAPI, folder: Path) -> None:
    index = folder / "index.html"
    if not index.is_file():
        raise RuntimeError(f"WEB_DIR has no index.html: {folder}")  # stop at startup
    # A fixed list of files read at startup: no path from a visitor ever touches the disk.
    top = {f.name: f for f in folder.iterdir() if f.is_file()}
    # Only public files are compressed. Compressing API answers could let an attacker guess
    # secrets in them from their size (the BREACH attack).
    files = StaticFiles(directory=folder / "assets", check_dir=False)
    app.mount("/assets", GZipMiddleware(files, minimum_size=1000))

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def page(path: str):
        if path == "api" or path.startswith("api/"):
            raise not_found("Page")
        # Any other address is a screen inside the app (/orders/..), so send the app.
        return FileResponse(top.get(path, index))
