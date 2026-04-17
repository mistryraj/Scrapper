import os
import socket
from typing import Iterable

import uvicorn


def is_port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            # Do not set SO_REUSEADDR on Windows; it can report occupied ports as free.
            sock.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def pick_first_free_port(candidates: Iterable[int]) -> int:
    for port in candidates:
        if is_port_free(port):
            return port
    raise RuntimeError("No free port found in configured candidates.")


if __name__ == "__main__":
    env_port = os.getenv("BACKEND_PORT")
    if env_port:
        selected_port = int(env_port)
    else:
        selected_port = pick_first_free_port([8000, 8001, 8002, 8003, 8010])

    print(f"Starting backend on http://127.0.0.1:{selected_port}")
    uvicorn.run("app.main:app", host="127.0.0.1", port=selected_port, reload=False)
