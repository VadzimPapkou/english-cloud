#!/usr/bin/env python3
"""Minimal AnkiConnect-compatible HTTP server using the anki Python package.

Supports the subset needed by english-cloud: version, deckNames, createDeck,
modelNames, createModel, modelFieldNames, findNotes, notesInfo, addNote,
updateNoteFields, updateNoteTags, storeMediaFile, deleteNotes, sync.
"""
from __future__ import annotations

import base64
import json
import os
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from anki.collection import Collection
from anki.sync_pb2 import SyncAuth  # type: ignore
from anki.errors import Interrupted

COL_PATH = os.environ.get("ANKI_COLLECTION_PATH", "/data/collection.anki2")
MEDIA_DIR = os.environ.get("ANKI_MEDIA_DIR", "/data/media")
BIND = os.environ.get("ANKICONNECT_BIND", "0.0.0.0")
PORT = int(os.environ.get("ANKICONNECT_PORT", "8765"))
SYNC_URL = os.environ.get("ANKIWEB_URL", os.environ.get("ANKI_SYNC_URL", "http://anki-sync:8080/"))
SYNC_USER = os.environ.get("ANKICONNECT_ANKIWEB_USER", "admin")
SYNC_PASS = os.environ.get("ANKICONNECT_ANKIWEB_PASS", "admin")
FULL_UPLOAD = os.environ.get("ANKICONNECT_FULL_UPLOAD", "true").lower() in ("1", "true", "yes")

_lock = threading.RLock()
_col: Collection | None = None


def get_col() -> Collection:
    global _col
    if _col is None:
        Path(COL_PATH).parent.mkdir(parents=True, exist_ok=True)
        Path(MEDIA_DIR).mkdir(parents=True, exist_ok=True)
        _col = Collection(COL_PATH)
    return _col


def respond(handler: BaseHTTPRequestHandler, result=None, error=None):
    body = json.dumps({"result": result, "error": error}).encode()
    handler.send_response(200)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def do_sync(col: Collection):
    endpoint = SYNC_URL if SYNC_URL.endswith("/") else SYNC_URL + "/"
    # Prefer Collection.sync_login / sync APIs available in recent anki packages
    try:
        auth = col.sync_login(SYNC_USER, SYNC_PASS, endpoint)
    except Exception:
        # Older API shape
        auth = SyncAuth(username=SYNC_USER, password=SYNC_PASS, endpoint=endpoint)

    # Try modern sync helper
    if hasattr(col, "sync"):
        return col.sync(auth)

    syncer = getattr(col, "syncer", None)
    if syncer is None and hasattr(col, "sync_collection"):
        return col.sync_collection(auth, FULL_UPLOAD)

    # Last resort: sync via syncserver client helpers
    from anki.sync import SyncManager  # type: ignore

    sm = SyncManager(col)
    return sm.sync(auth)


def handle(action: str, params: dict):
    col = get_col()
    if action == "version":
        return 6
    if action == "deckNames":
        return col.decks.all_names()
    if action == "createDeck":
        col.decks.id(params["deck"])
        col.save()
        return col.decks.id(params["deck"])
    if action == "modelNames":
        return col.models.all_names()
    if action == "modelFieldNames":
        model = col.models.by_name(params["modelName"])
        if not model:
            raise RuntimeError("model not found")
        return col.models.field_names(model)
    if action == "createModel":
        name = params["modelName"]
        if col.models.by_name(name):
            return None
        model = col.models.new(name)
        for field in params.get("inOrderFields") or []:
            col.models.add_field(model, col.models.new_field(field))
        for i, tmpl in enumerate(params.get("cardTemplates") or []):
            t = col.models.new_template(tmpl.get("Name") or f"Card {i+1}")
            t["qfmt"] = tmpl.get("Front", "{{Front}}")
            t["afmt"] = tmpl.get("Back", "{{FrontSide}}<hr>{{Back}}")
            col.models.add_template(model, t)
        css = params.get("css")
        if css:
            model["css"] = css
        if params.get("isCloze"):
            model["type"] = 1
        col.models.add(model)
        col.save()
        return name
    if action == "findNotes":
        return list(col.find_notes(params.get("query") or ""))
    if action == "notesInfo":
        out = []
        for nid in params.get("notes") or []:
            note = col.get_note(nid)
            fields = {name: {"value": note[name], "order": i} for i, name in enumerate(note.keys())}
            out.append(
                {
                    "noteId": nid,
                    "modelName": note.note_type()["name"],
                    "tags": note.tags,
                    "fields": fields,
                }
            )
        return out
    if action == "addNote":
        note_data = params["note"]
        model = col.models.by_name(note_data["modelName"])
        if not model:
            raise RuntimeError(f"model not found: {note_data['modelName']}")
        deck_id = col.decks.id(note_data["deckName"])
        note = col.new_note(model)
        for k, v in (note_data.get("fields") or {}).items():
            if k in note:
                note[k] = v
        for tag in note_data.get("tags") or []:
            note.tags.append(tag)
        col.add_note(note, deck_id)
        col.save()
        return note.id
    if action == "updateNoteFields":
        note = col.get_note(params["note"]["id"])
        for k, v in (params["note"].get("fields") or {}).items():
            if k in note:
                note[k] = v
        col.update_note(note)
        col.save()
        return None
    if action == "updateNoteTags":
        note = col.get_note(params["note"])
        tags = params.get("tags") or ""
        note.tags = tags.split() if isinstance(tags, str) else list(tags)
        col.update_note(note)
        col.save()
        return None
    if action == "storeMediaFile":
        filename = params["filename"]
        data = base64.b64decode(params["data"])
        Path(MEDIA_DIR).mkdir(parents=True, exist_ok=True)
        # Also write into collection media
        written = col.media.write_data(filename, data)
        col.save()
        return written or filename
    if action == "deleteNotes":
        col.remove_notes(params.get("notes") or [])
        col.save()
        return None
    if action == "sync":
        return do_sync(col)
    if action == "requestPermission":
        return {"permission": "granted", "requireApiKey": False, "version": 6}
    raise RuntimeError(f"unsupported action: {action}")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print("[anki-connect]", fmt % args, flush=True)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        respond(self, result={"status": "ok", "collection": COL_PATH})

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode() or "{}")
            action = payload.get("action")
            params = payload.get("params") or {}
            with _lock:
                result = handle(action, params)
            respond(self, result=result, error=None)
        except Exception as e:
            traceback.print_exc()
            respond(self, result=None, error=str(e))


def main():
    get_col()
    server = ThreadingHTTPServer((BIND, PORT), Handler)
    print(f"AnkiConnect-compatible server on {BIND}:{PORT}", flush=True)
    print(f"collection={COL_PATH} sync={SYNC_URL} user={SYNC_USER}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
