import os
from typing import Any
import httpx
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_PUBLISHABLE_KEY"]
ALLOWED_ORIGIN = os.getenv("PANEL_ORIGIN", "https://shadclass-panel.onrender.com")

app = FastAPI(title="ShadClass Shad Adapter", version="0.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[ALLOWED_ORIGIN],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

class SessionPayload(BaseModel):
    string_session: str = Field(min_length=12, max_length=20000)
    password: str = Field(min_length=1, max_length=500)

class MessagesPayload(SessionPayload):
    group_id: str = Field(min_length=3, max_length=300)

class VotePayload(SessionPayload):
    poll_id: str = Field(min_length=1, max_length=300)
    selection_index: int = Field(ge=0, le=50)
    confirmed: bool = False

async def require_user(authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "ورود پنل منقضی شده است.")
    token = authorization.split(" ", 1)[1].strip()
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            response = await client.get(
                f"{SUPABASE_URL}/auth/v1/user",
                headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {token}"},
            )
        if response.status_code != 200:
            raise HTTPException(401, "نشست پنل معتبر نیست؛ دوباره وارد شو.")
        return response.json().get("id")
    except httpx.HTTPError:
        raise HTTPException(503, "اعتبارسنجی حساب پنل موقتاً در دسترس نیست.")

def shad_client(payload: SessionPayload):
    try:
        from maxrubika import Shad
        return Shad(string_session=payload.string_session, password=payload.password, platform="web")
    except Exception as exc:
        raise HTTPException(400, f"ساخت اتصال شاد ناموفق بود: {type(exc).__name__}")

def plain(value: Any):
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {str(k): plain(v) for k, v in value.items() if not str(k).startswith("_")}
    if isinstance(value, (list, tuple, set)):
        return [plain(v) for v in value]
    for method in ("model_dump", "dict", "to_dict"):
        fn = getattr(value, method, None)
        if callable(fn):
            try:
                return plain(fn())
            except Exception:
                pass
    if hasattr(value, "__dict__"):
        return {str(k): plain(v) for k, v in vars(value).items() if not str(k).startswith("_")}
    return str(value)

def disconnect(client):
    try:
        client.disconnect()
    except Exception:
        try:
            close = getattr(client, "close", None)
            if callable(close): close()
        except Exception:
            pass

@app.get("/health")
def health():
    return {"ok": True, "adapter": "maxrubika", "version": "0.2.0"}

@app.post("/api/shad/chats")
async def chats(payload: SessionPayload, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    client = shad_client(payload)
    try:
        raw = plain(client.get_chats(show_chat_guids=True))
        guids = []
        if isinstance(raw, dict):
            guids = raw.get("chat_guids") or raw.get("guids") or []
            if not guids and isinstance(raw.get("chats"), list):
                guids = [x.get("chat_guid") or x.get("guid") or x.get("object_guid") for x in raw["chats"] if isinstance(x, dict)]
        elif isinstance(raw, list):
            guids = [x.get("chat_guid") or x.get("guid") or x.get("object_guid") if isinstance(x, dict) else x for x in raw]
        group_ids = list(dict.fromkeys(str(g) for g in guids if g and str(g).startswith("g0")))
        details = plain(client.get_abs_chats(group_ids)) if group_ids else []
        detail_items = details if isinstance(details, list) else details.get("chats", details.get("data", [])) if isinstance(details, dict) else []
        by_id = {}
        for item in detail_items if isinstance(detail_items, list) else []:
            if isinstance(item, dict):
                gid = item.get("chat_guid") or item.get("guid") or item.get("object_guid")
                if gid: by_id[str(gid)] = item
        groups = [{"id": gid, "title": by_id.get(gid, {}).get("title") or by_id.get(gid, {}).get("name") or gid, "type": "group"} for gid in group_ids]
        return {"ok": True, "chats": groups, "count": len(groups)}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, f"گرفتن گروه‌ها از شاد ناموفق بود: {type(exc).__name__}")
    finally:
        disconnect(client)

@app.post("/api/shad/messages")
async def messages(payload: MessagesPayload, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    if not payload.group_id.startswith("g0"):
        raise HTTPException(400, "شناسه گروه شاد معتبر نیست.")
    client = shad_client(payload)
    try:
        result = client.get_messages(payload.group_id, types="poll")
        return {"ok": True, "messages": plain(result)}
    except Exception as exc:
        raise HTTPException(502, f"دریافت نظرسنجی‌های گروه ناموفق بود: {type(exc).__name__}")
    finally:
        disconnect(client)

@app.post("/api/shad/poll-status")
async def poll_status(payload: SessionPayload, poll_id: str, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    if not poll_id or len(poll_id) > 300:
        raise HTTPException(400, "شناسه نظرسنجی نامعتبر است.")
    client = shad_client(payload)
    try:
        return {"ok": True, "poll": plain(client.get_poll_status(poll_id))}
    except Exception as exc:
        raise HTTPException(502, f"دریافت وضعیت نظرسنجی ناموفق بود: {type(exc).__name__}")
    finally:
        disconnect(client)

@app.post("/api/shad/vote")
async def vote(payload: VotePayload, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    if payload.confirmed is not True:
        raise HTTPException(400, "برای رأی دادن باید اقدام را صریحاً تأیید کنی.")
    client = shad_client(payload)
    try:
        result = client.vote_poll(payload.poll_id, selection_index=payload.selection_index)
        return {"ok": True, "result": plain(result), "submitted": True}
    except Exception as exc:
        raise HTTPException(502, f"ثبت رأی توسط شاد ناموفق بود: {type(exc).__name__}")
    finally:
        disconnect(client)
