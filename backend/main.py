import os
from typing import Any
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import httpx

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_PUBLISHABLE_KEY"]
ALLOWED_ORIGIN = os.getenv("PANEL_ORIGIN", "https://shadclass-panel.onrender.com")

app = FastAPI(title="ShadClass Shad Adapter", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[ALLOWED_ORIGIN],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

class SessionPayload(BaseModel):
    string_session: str = Field(min_length=8, max_length=20000)
    password: str = Field(min_length=1, max_length=256)

class MessagesPayload(SessionPayload):
    group_id: str = Field(pattern=r"^g0[A-Za-z0-9]{30}$")

class VotePayload(SessionPayload):
    poll_id: str = Field(min_length=1, max_length=256)
    selection_index: int = Field(ge=0, le=50)
    confirmed: bool

async def require_user(authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "ورود پنل منقضی شده است.")
    token = authorization.split(" ", 1)[1].strip()
    async with httpx.AsyncClient(timeout=12) as client:
        response = await client.get(
            f"{SUPABASE_URL}/auth/v1/user",
            headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {token}"},
        )
    if response.status_code != 200:
        raise HTTPException(401, "نشست پنل معتبر نیست؛ دوباره وارد شو.")
    return response.json().get("id")

def shad_client(payload: SessionPayload):
    try:
        from maxrubika import Shad
        return Shad(string_session=payload.string_session, password=payload.password)
    except Exception as exc:
        raise HTTPException(400, f"ساخت اتصال شاد ناموفق بود: {type(exc).__name__}")

def plain(value: Any):
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {str(k): plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(v) for v in value]
    for method in ("model_dump", "to_dict"):
        fn = getattr(value, method, None)
        if callable(fn):
            try:
                return plain(fn())
            except Exception:
                pass
    if hasattr(value, "__dict__"):
        return {str(k): plain(v) for k, v in vars(value).items() if not str(k).startswith("_")}
    return str(value)

@app.get("/health")
def health():
    return {"ok": True, "adapter": "maxrubika", "version": "0.1.0"}

@app.post("/api/shad/chats")
async def chats(payload: SessionPayload, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    try:
        with shad_client(payload) as client:
            result = client.get_chats(show_chat_guids=True)
            data = plain(result)
        return {"ok": True, "chats": data}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, f"گرفتن گروه‌ها از شاد شکست خورد: {type(exc).__name__}")

@app.post("/api/shad/messages")
async def messages(payload: MessagesPayload, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    try:
        with shad_client(payload) as client:
            result = client.get_messages(payload.group_id, limit=30)
            return {"ok": True, "messages": plain(result)}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, f"دریافت پیام‌های گروه شکست خورد: {type(exc).__name__}")

@app.post("/api/shad/vote")
async def vote(payload: VotePayload, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    if payload.confirmed is not True:
        raise HTTPException(400, "برای رأی دادن باید اقدام را صریحاً تأیید کنی.")
    try:
        with shad_client(payload) as client:
            result = client.vote_poll(payload.poll_id, selection_index=payload.selection_index)
            return {"ok": True, "result": plain(result)}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, f"ثبت رأی توسط شاد ناموفق بود: {type(exc).__name__}")

@app.post("/api/shad/poll-status")
async def poll_status(payload: SessionPayload, poll_id: str, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    try:
        with shad_client(payload) as client:
            result = client.get_poll_status(poll_id)
            return {"ok": True, "poll": plain(result)}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, f"دریافت وضعیت نظرسنجی شکست خورد: {type(exc).__name__}")
