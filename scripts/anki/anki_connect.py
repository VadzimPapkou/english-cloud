#!/usr/bin/env python3
"""Thin AnkiConnect HTTP client."""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request
from typing import Any

from env_util import get_config


class AnkiConnectError(RuntimeError):
    def __init__(self, message: str, *, recoverable: bool = True):
        super().__init__(message)
        self.recoverable = recoverable


class AnkiConnect:
    def __init__(self, url: str | None = None, version: int = 6):
        cfg = get_config()
        self.url = url or cfg["anki_connect_url"]
        self.version = version

    def invoke(self, action: str, **params: Any) -> Any:
        payload = {"action": action, "version": self.version, "params": params}
        data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            self.url,
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                body = json.loads(resp.read().decode("utf-8"))
        except urllib.error.URLError as e:
            raise AnkiConnectError(
                f"AnkiConnect unreachable at {self.url}. "
                f"Is Anki running with AnkiConnect installed? ({e})"
            ) from e
        except TimeoutError as e:
            raise AnkiConnectError(
                f"AnkiConnect timed out at {self.url}. Is Anki busy?"
            ) from e

        if body.get("error"):
            raise AnkiConnectError(f"AnkiConnect error ({action}): {body['error']}")
        return body.get("result")

    def version_check(self) -> int:
        return int(self.invoke("version"))


def main() -> None:
    """CLI: python anki_connect.py <action> [json-params]"""
    if len(sys.argv) < 2:
        print("usage: anki_connect.py <action> [json-params-object]", file=sys.stderr)
        sys.exit(2)
    action = sys.argv[1]
    params = json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}
    try:
        result = AnkiConnect().invoke(action, **params)
    except AnkiConnectError as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)
    print(json.dumps({"ok": True, "result": result}, ensure_ascii=False))


if __name__ == "__main__":
    main()
