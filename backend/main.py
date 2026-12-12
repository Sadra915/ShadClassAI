import os, re, time, uuid
from datetime import datetime, timezone
from collections import defaultdict
from typing import Any
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_PUBLISHABLE_KEY"]
PANEL_ORIGIN = os.getenv("PANEL_ORIGIN", "https://shadclass-panel.onrender.com")
PANEL_ADMIN_USER_IDS = {value.strip() for value in os.getenv("PANEL_ADMIN_USER_IDS", os.getenv("PANEL_OWNER_USER_ID", "")).split(",") if value.strip()}
public_snapshot: dict[str, Any] = {"updated_at": None, "group_title": None, "group_id": None, "polls": []}
app = FastAPI(title="ShadClass Shad Adapter", version="0.5.2")
app.add_middleware(CORSMiddleware, allow_origins=[PANEL_ORIGIN], allow_credentials=False,
                   allow_methods=["GET", "POST", "OPTIONS"], allow_headers=["Authorization", "Content-Type"])

# Login challenges are short-lived and kept in process memory only. No OTP or phone credentials are logged.
pending_auth: dict[str, dict[str, Any]] = {}
send_history: dict[str, list[float]] = defaultdict(list)
auth_send_history: dict[str, list[float]] = defaultdict(list)

class SessionPayload(BaseModel):
    string_session: str = Field(min_length=12, max_length=20000)
    password: str = Field(default="", max_length=500)

class PhoneCodePayload(BaseModel):
    phone_number: str = Field(min_length=8, max_length=24)
    pass_key: str = Field(default="", max_length=256)

class VerifyCodePayload(BaseModel):
    challenge_id: str = Field(min_length=20, max_length=64)
    phone_code: str = Field(min_length=4, max_length=12)
    session_password: str = Field(min_length=8, max_length=128)

class MessagesPayload(SessionPayload):
    group_id: str = Field(min_length=32, max_length=32)

class SendMessagePayload(SessionPayload):
    group_id: str = Field(min_length=32, max_length=32)
    text: str = Field(min_length=1, max_length=4000)
    schedule_at: str | None = None
    confirmed: bool = False

class VotePayload(SessionPayload):
    poll_id: str = Field(min_length=1, max_length=300)
    selection_index: int = Field(ge=0, le=50)
    confirmed: bool = False

async def require_user(authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "ورود پنل معتبر نیست؛ دوباره وارد شو.")
    token = authorization.split(" ", 1)[1].strip()
    try:
        import httpx
        async with httpx.AsyncClient(timeout=12) as client:
            response = await client.get(SUPABASE_URL + "/auth/v1/user",
                headers={"apikey": SUPABASE_KEY, "Authorization": "Bearer " + token})
        if response.status_code != 200:
            raise HTTPException(401, "نشست پنل منقضی یا نامعتبر است؛ دوباره وارد شو.")
        return response.json().get("id")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "سرویس اعتبارسنجی حساب پنل موقتاً در دسترس نیست.")

async def require_owner(authorization: str | None):
    user_id = await require_user(authorization)
    if not PANEL_ADMIN_USER_IDS:
        raise HTTPException(503, "مالک پنل هنوز در تنظیمات امن سرور تعیین نشده است.")
    if user_id not in PANEL_ADMIN_USER_IDS:
        raise HTTPException(403, "فقط مالک پنل اجازه انجام این عملیات را دارد.")
    return user_id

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
            try: return plain(fn())
            except Exception: pass
    if hasattr(value, "__dict__"):
        return {str(k): plain(v) for k, v in vars(value).items() if not str(k).startswith("_")}
    return str(value)

def find_value(obj: Any, keys: set[str], depth: int = 0):
    if depth > 6 or obj is None: return None
    if isinstance(obj, dict):
        for key, value in obj.items():
            normalized = str(key).lower().replace("_", "")
            if normalized in keys and value not in (None, ""): return value
        for value in obj.values():
            found = find_value(value, keys, depth + 1)
            if found not in (None, ""): return found
    elif isinstance(obj, (list, tuple)):
        for value in obj:
            found = find_value(value, keys, depth + 1)
            if found not in (None, ""): return found
    elif hasattr(obj, "__dict__"):
        return find_value(vars(obj), keys, depth + 1)
    return None

def create_shad(payload: SessionPayload):
    try:
        from maxrubika import Shad
        return Shad(string_session=payload.string_session, password=payload.password or None,
                    platform="shad_web", api_version=6, show_welcome=False)
    except Exception as exc:
        raise HTTPException(400, "ساخت نشست شاد ناموفق بود: " + type(exc).__name__)

def with_shad(payload: SessionPayload, callback):
    client = create_shad(payload)
    try:
        with client:
            return callback(client)
    except HTTPException:
        raise
    except Exception as exc:
        # Keep response concise; never return payloads, OTPs, or credentials.
        raise HTTPException(502, "عملیات شاد ناموفق بود: " + type(exc).__name__)

def extract_groups(raw: Any):
    records=[]
    def walk(obj):
        if isinstance(obj, dict):
            guid = obj.get("chat_guid") or obj.get("object_guid") or obj.get("guid") or obj.get("peer_id")
            if isinstance(guid, str) and guid.startswith("g0"):
                records.append({"id": guid, "title": obj.get("title") or obj.get("name") or obj.get("chat_name") or guid})
            for value in obj.values(): walk(value)
        elif isinstance(obj, (list, tuple)):
            for value in obj: walk(value)
        elif isinstance(obj, str) and obj.startswith("g0") and len(obj) == 32:
            records.append({"id":obj, "title":obj})
    walk(raw)
    seen=set(); result=[]
    for item in records:
        if item["id"] not in seen:
            seen.add(item["id"]); result.append(item)
    return result

def check_auth_rate(user_id: str):
    now=time.time(); recent=[t for t in auth_send_history[user_id] if now-t<600]
    if len(recent)>=3: raise HTTPException(429,"برای امنیت، حداکثر ۳ درخواست کد در ۱۰ دقیقه مجاز است.")
    recent.append(now); auth_send_history[user_id]=recent

def check_send_rate(user_id: str):
    now=time.time()
    recent=[t for t in send_history[user_id] if now-t < 60]
    if len(recent)>=5:
        raise HTTPException(429, "برای جلوگیری از ارسال ناخواسته، سقف ۵ پیام در دقیقه فعال است.")
    if recent and now-recent[-1] < 3:
        raise HTTPException(429, "بین دو ارسال حداقل ۳ ثانیه فاصله بگذار.")
    recent.append(now); send_history[user_id]=recent

@app.get("/health")
def health():
    return {"ok": True, "service":"shadclass-shad-adapter", "version":"0.5.2"}

@app.post("/api/shad/auth/send-code")
async def shad_send_code(data: PhoneCodePayload, authorization: str | None = Header(default=None)):
    user_id=await require_owner(authorization)
    check_auth_rate(user_id)
    # Expire old login attempts and close their temporary clients.
    for key, old in list(pending_auth.items()):
        if time.time()-old["created"]>600:
            try: await run_in_threadpool(old["client"].disconnect)
            except Exception: pass
            pending_auth.pop(key,None)
    challenge_id=uuid.uuid4().hex
    session_path=f"/tmp/shadclass-auth-{challenge_id}.session"
    try:
        from maxrubika import Shad
        client=Shad(session=session_path, platform="shad_web", api_version=6, show_welcome=False, as_dict=False)
        def request_code():
            if data.pass_key:
                return client.send_code(data.phone_number, pass_key=data.pass_key)
            return client.send_code(data.phone_number)
        # Normalize Persian/local phone formats the same way MAXRubika does.
        phone = data.phone_number.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789"))
        phone = re.sub(r"[\s\-\.()\+]", "", phone)
        if phone.startswith("00"): phone = phone[2:]
        if phone.startswith("0"): phone = "98" + phone[1:]
        elif phone.startswith("9") and not phone.startswith("98"): phone = "98" + phone
        if not re.fullmatch(r"\d{7,15}", phone):
            try: await run_in_threadpool(client.disconnect)
            except Exception: pass
            raise HTTPException(400, "شماره تلفن معتبر نیست؛ با کد کشور وارد کن، مثل 98912…")
        result=await run_in_threadpool(lambda: client.send_code(phone, pass_key=data.pass_key or None))
        status = getattr(result, "status", None) if not isinstance(result, dict) else result.get("status")
        if status == "SendPassKey":
            try: await run_in_threadpool(client.disconnect)
            except Exception: pass
            raise HTTPException(400, "این حساب رمز دومرحله‌ای می‌خواهد؛ رمز دومرحله‌ای را وارد کن و دوباره درخواست کد بده.")
        if status != "OK":
            try: await run_in_threadpool(client.disconnect)
            except Exception: pass
            raise HTTPException(502, "شاد درخواست کد را نپذیرفت: " + str(status or "پاسخ نامشخص")[:80])
        code_hash = getattr(result, "phone_code_hash", None) if not isinstance(result, dict) else result.get("phone_code_hash")
        if not code_hash:
            try: await run_in_threadpool(client.disconnect)
            except Exception: pass
            raise HTTPException(502, "شاد کد را فرستاد اما phone_code_hash برنگرداند.")
        # MAXRubika generates the RSA key pair locally after sendCode.
        from maxrubika.client.core.cipher import Cipher
        public_key, private_key = Cipher.create_keys()
        pending_auth[challenge_id]={"client":client,"phone":phone,
            "phone_code_hash":str(code_hash),"public_key":str(public_key),"private_key":private_key,
            "created":time.time(),"user_id":user_id,"attempts":0}
        return {"ok":True,"challenge_id":challenge_id,"message":"کد تأیید ارسال شد."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, "ارسال کد شاد ناموفق بود: " + type(exc).__name__)

@app.post("/api/shad/auth/verify-code")
async def shad_verify_code(data: VerifyCodePayload, authorization: str | None = Header(default=None)):
    user_id=await require_owner(authorization)
    challenge=pending_auth.get(data.challenge_id)
    if not challenge or time.time()-challenge["created"]>600:
        pending_auth.pop(data.challenge_id,None)
        raise HTTPException(400, "درخواست ورود منقضی شده؛ دوباره کد بگیر.")
    if challenge["user_id"] != user_id:
        raise HTTPException(403, "این درخواست ورود متعلق به حساب پنل دیگری است.")
    challenge["attempts"] += 1
    if challenge["attempts"] > 5:
        pending_auth.pop(data.challenge_id,None)
        try: await run_in_threadpool(challenge["client"].disconnect)
        except Exception: pass
        raise HTTPException(429, "تعداد تلاش کد بیش از حد شد؛ دوباره درخواست کد بده.")
    client=challenge["client"]
    try:
        result=await run_in_threadpool(lambda: client.sign_in(
            phone_number=challenge["phone"], phone_code=data.phone_code,
            phone_code_hash=challenge["phone_code_hash"], public_key=challenge["public_key"]))
        status = getattr(result, "status", None) if not isinstance(result, dict) else result.get("status")
        if status != "OK":
            if status == "CodeIsInvalid":
                raise HTTPException(400, "کد تأیید اشتباه است؛ دوباره بررسی کن.")
            raise HTTPException(400, "ورود شاد ناموفق بود: " + str(status or "پاسخ نامشخص")[:80])
        encrypted_auth = getattr(result, "auth", None) if not isinstance(result, dict) else result.get("auth")
        guid = getattr(result, "user_guid", None) if not isinstance(result, dict) else result.get("user_guid")
        phone = getattr(result, "phone", None) if not isinstance(result, dict) else result.get("phone")
        if not encrypted_auth or not guid:
            raise HTTPException(502, "پاسخ ورود شاد ناقص بود.")
        from maxrubika.client.core.cipher import Cipher
        from Crypto.PublicKey import RSA
        from Crypto.Signature import pkcs1_15
        private_key = challenge["private_key"]
        auth_value = Cipher.decrypt_RSA_OAEP(private_key, encrypted_auth)
        client.key = Cipher.passphrase(auth_value)
        client.auth = auth_value
        client.decode_auth = Cipher.decode_auth(auth_value)
        client.import_key = pkcs1_15.new(RSA.import_key(private_key.encode()))
        client.guid = guid
        client.session.insert(phone or challenge["phone"], auth_value, guid, client.user_agent, private_key)
        me = await run_in_threadpool(lambda: plain(client.get_me()))
        session_string = await run_in_threadpool(lambda: client.get_string_session(password=data.session_password))
        pending_auth.pop(data.challenge_id,None)
        try: await run_in_threadpool(client.disconnect)
        except Exception: pass
        return {"ok":True,"string_session":session_string,"me":me,"message":"اتصال حساب شاد موفق بود."}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, "تأیید کد شاد ناموفق بود: " + type(exc).__name__)

@app.post("/api/shad/connect")
async def shad_connect(data: SessionPayload, authorization: str | None = Header(default=None)):
    await require_owner(authorization)
    def operation(client):
        me=plain(client.get_me())
        chats=plain(client.get_chats(show_chat_guids=True, all_pages=True))
        return {"me":me,"chats":extract_groups(chats)}
    result=await run_in_threadpool(with_shad,data,operation)
    return {"ok":True,"me":result["me"],"chats":result["chats"],"count":len(result["chats"])}

@app.post("/api/shad/chats")
async def shad_chats(data: SessionPayload, authorization: str | None = Header(default=None)):
    await require_owner(authorization)
    chats=await run_in_threadpool(with_shad,data,lambda c: plain(c.get_chats(show_chat_guids=True, all_pages=True)))
    groups=extract_groups(chats)
    return {"ok":True,"chats":groups,"count":len(groups)}

@app.post("/api/shad/messages")
async def shad_messages(data: MessagesPayload, authorization: str | None = Header(default=None)):
    await require_owner(authorization)
    if not re.fullmatch(r"g0[A-Za-z0-9]{30}",data.group_id):
        raise HTTPException(400,"شناسه گروه معتبر نیست.")
    messages=await run_in_threadpool(with_shad,data,lambda c: plain(c.get_messages(data.group_id)))
    return {"ok":True,"messages":messages}

@app.post("/api/shad/send")
async def shad_send_message(data: SendMessagePayload, authorization: str | None = Header(default=None)):
    user_id=await require_owner(authorization)
    if data.confirmed is not True:
        raise HTTPException(400,"ارسال پیام نیازمند تأیید صریح است.")
    if not re.fullmatch(r"g0[A-Za-z0-9]{30}",data.group_id):
        raise HTTPException(400,"شناسه گروه معتبر نیست.")
    check_send_rate(user_id)
    schedule_time=None
    if data.schedule_at:
        try:
            schedule_time=datetime.fromisoformat(data.schedule_at.replace("Z","+00:00"))
            if schedule_time.tzinfo is None: raise ValueError()
            if schedule_time <= datetime.now(timezone.utc): raise ValueError()
            if (schedule_time-datetime.now(timezone.utc)).total_seconds()>30*24*3600:
                raise HTTPException(400,"زمان‌بندی حداکثر تا ۳۰ روز آینده مجاز است.")
        except HTTPException: raise
        except Exception: raise HTTPException(400,"زمان ارسال باید یک تاریخ آینده معتبر باشد.")
    def operation(client):
        if schedule_time:
            return plain(client.send_message(data.group_id,text=data.text,schedule_time=schedule_time))
        return plain(client.send_message(data.group_id,text=data.text))
    result=await run_in_threadpool(with_shad,data,operation)
    return {"ok":True,"scheduled":bool(schedule_time),"result":result,
            "message":"پیام برای زمان انتخابی ثبت شد." if schedule_time else "پیام ارسال شد."}


def extract_polls(raw: Any):
    found = []
    def walk(obj):
        if isinstance(obj, dict):
            poll = obj.get("poll")
            if poll is not None:
                p = plain(poll)
                poll_id = find_value(p, {"pollid", "id"})
                question = find_value(p, {"question", "title", "text"})
                options = find_value(p, {"options", "polloptions", "answers"})
                if poll_id and question and isinstance(options, (list, tuple)):
                    labels = []
                    for option in options:
                        label = option if isinstance(option, str) else find_value(option, {"text", "title", "label", "option"})
                        if label is not None: labels.append(str(label))
                    if labels:
                        found.append({"poll_id": str(poll_id), "question": str(question),
                                      "options": labels, "message_id": str(find_value(obj, {"messageid", "id"}) or "")})
            for value in obj.values(): walk(value)
        elif isinstance(obj, (list, tuple)):
            for value in obj: walk(value)
        elif hasattr(obj, "__dict__"):
            walk(vars(obj))
    walk(plain(raw))
    seen = set(); result = []
    for item in found:
        if item["poll_id"] not in seen:
            seen.add(item["poll_id"]); result.append(item)
    return result

@app.get("/api/public/snapshot")
def get_public_snapshot():
    # Deliberately excludes account identifiers, credentials, raw messages and session data.
    return public_snapshot

@app.post("/api/shad/polls")
async def shad_polls(data: MessagesPayload, authorization: str | None = Header(default=None)):
    await require_owner(authorization)
    if not re.fullmatch(r"g0[A-Za-z0-9]{30}", data.group_id):
        raise HTTPException(400, "شناسه گروه معتبر نیست.")
    raw = await run_in_threadpool(with_shad, data,
        lambda c: c.get_messages(data.group_id))
    polls = extract_polls(raw)
    public_snapshot.update({
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "group_id": data.group_id,
        "group_title": data.group_id,
        "polls": [{"poll_id": p["poll_id"], "question": p["question"], "options": p["options"]}
                  for p in polls]
    })
    return {"ok": True, "polls": polls, "count": len(polls), "snapshot": public_snapshot}

@app.post("/api/shad/poll-status")
async def shad_poll_status(data: SessionPayload, poll_id: str, authorization: str | None = Header(default=None)):
    await require_owner(authorization)
    if not poll_id or len(poll_id)>300: raise HTTPException(400,"شناسه نظرسنجی نامعتبر است.")
    result=await run_in_threadpool(with_shad,data,lambda c: plain(c.get_poll_status(poll_id)))
    return {"ok":True,"poll":result}

@app.post("/api/shad/vote")
async def shad_vote(data: VotePayload, authorization: str | None = Header(default=None)):
    await require_owner(authorization)
    if not data.confirmed: raise HTTPException(400,"ثبت رأی نیازمند تأیید صریح است.")
    result=await run_in_threadpool(with_shad,data,lambda c: plain(c.vote_poll(data.poll_id,selection_index=data.selection_index)))
    return {"ok":True,"result":result}
