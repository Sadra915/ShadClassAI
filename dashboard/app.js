(function () {
  "use strict";
  const cfg = window.SHADCLASS_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const message = (id, value) => { const el = $(id); if (el) el.textContent = value || ""; };
  const show = (id, visible) => { const el = $(id); if (el) el.classList.toggle("hidden", !visible); };
  const setBusy = (id, busy, label) => { const el = $(id); if (!el) return; el.disabled = busy; if (label) { if (busy) { el.dataset.oldLabel = el.textContent; el.textContent = label; } else if (el.dataset.oldLabel) { el.textContent = el.dataset.oldLabel; delete el.dataset.oldLabel; } } };
  if (!window.supabase || !cfg.supabaseUrl || !cfg.supabasePublishableKey) {
    message("authMsg", "تنظیمات اتصال پنل ناقص است. فایل config.js را بررسی کن.");
    return;
  }
  const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true, flowType: "pkce" }
  });
  const OWNER_EMAILS = new Set(["sdratyrgryan@gmail.com", "mohammadrezasoleymani1387@gmail.com"]);
  let user = null, recovery = false, shadSession = "", shadPassword = "", shadChallenge = "", renderPromise = null;

  function friendly(error) {
    const m = error && error.message ? error.message : String(error || "خطای ناشناخته");
    if (/invalid login|invalid credentials/i.test(m)) return "ایمیل یا رمز عبور پنل اشتباه است.";
    if (/email not confirmed/i.test(m)) return "تأیید ایمیل هنوز در تنظیمات Auth پروژه غیرفعال نشده است؛ تنظیمات Supabase را بررسی کن.";
    if (/rate limit|too many requests/i.test(m)) return "درخواست‌ها زیاد شده؛ کمی بعد دوباره تلاش کن.";
    if (/redirect/i.test(m)) return "آدرس بازگشت در تنظیمات Supabase مجاز نیست.";
    if (/failed to fetch|networkerror/i.test(m)) return "ارتباط شبکه برقرار نشد؛ اینترنت و وضعیت سرویس را بررسی کن.";
    return m;
  }
  async function getAccessToken() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (!data.session || !data.session.access_token) throw new Error("نشست پنل منقضی شده؛ دوباره وارد شو.");
    return data.session.access_token;
  }
  async function api(path, payload, query) {
    const token = await getAccessToken();
    const url = cfg.shadApiUrl + path + (query || "");
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
        body: JSON.stringify(payload || {})
      });
    } catch (e) { throw new Error("ارتباط با سرور شاد برقرار نشد. آدرس بک‌اند یا اینترنت را بررسی کن."); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || ("خطای سرور: " + response.status));
    return data;
  }
  const currentCredentials = () => ({ string_session: shadSession, password: shadPassword });
  function renderGroups(groups) {
    const select = $("shadGroupSelect");
    select.replaceChildren();
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = groups.length ? "یک گروه انتخاب کن" : "گروهی در این حساب پیدا نشد";
    select.append(empty);
    groups.forEach((g) => {
      const o = document.createElement("option");
      o.value = g.id;
      o.textContent = g.title || g.id;
      select.append(o);
    });
    const wanted = $("groupId").value.trim();
    if (wanted && groups.some((g) => g.id === wanted)) select.value = wanted;
    else if (groups.length === 1) { select.value = groups[0].id; $("groupId").value = groups[0].id; }
  }
  async function connectShad(session, password, persist) {
    if (!session) throw new Error("StringSession را وارد کن یا با شماره و کد تأیید وارد شو.");
    shadSession = session.trim();
    shadPassword = password || "";
    if (!shadPassword) throw new Error("رمز نشست شاد را وارد کن؛ این رمز عمداً در مرورگر ذخیره نمی‌شود.");
    message("shadStatus", "در حال بررسی نشست و دریافت فهرست گروه‌ها…");
    const result = await api("/api/shad/connect", currentCredentials());
    renderGroups(result.chats || []);
    $("connectionLabel").textContent = "شاد متصل: " + (result.count || 0) + " گروه";
    message("shadStatus", "اتصال موفق؛ " + (result.count || 0) + " گروه پیدا شد.");
    if (persist) {
      localStorage.setItem("shadclass_encrypted_session", shadSession);
      $("shadSession").value = shadSession;
      $("shadSessionPassword").value = "";
    }
  }
  async function refreshPublicSnapshot() {
    const target = $("publicSnapshot"); if (!target) return;
    try {
      const {data, error} = await client.from("public_panel_snapshot")
        .select("group_title,group_id,polls,updated_at").eq("id",1).maybeSingle();
      if (error) throw error;
      target.replaceChildren();
      if (!data || !data.updated_at) { target.textContent = "هنوز صاحب پنل نظرسنجی‌ای را منتشر نکرده است."; return; }
      const head=document.createElement("p");
      head.textContent="آخرین بررسی: "+new Date(data.updated_at).toLocaleString("fa-IR")+" · گروه: "+(data.group_title||data.group_id||"نامشخص");
      target.append(head);
      if(!data.polls||!data.polls.length){const empty=document.createElement("p");empty.textContent="در آخرین بررسی، نظرسنجی فعالی پیدا نشد.";target.append(empty);}
      else data.polls.forEach(p=>{const item=document.createElement("div");item.className="event";item.textContent=p.question+" · "+(p.options||[]).join(" / ")+(p.vote_status?" · "+p.vote_status:"")+(p.selected_option?" · گزینه ثبت‌شده: "+p.selected_option:"");target.append(item);});
    } catch (_) { target.textContent="اطلاعات عمومی بارگذاری نشد؛ اتصال دیتابیس را بررسی کن."; }
  }
  $("refreshPublic").onclick = refreshPublicSnapshot;
  function showPolls(polls) {
    const select=$("pollSelect"), option=$("pollOption");
    window.__shadPolls = polls;
    select.replaceChildren(new Option(polls.length?"یک نظرسنجی انتخاب کن":"نظرسنجی پیدا نشد",""));
    polls.forEach(p=>select.append(new Option(p.question,p.poll_id)));
    select.onchange=()=>{
      const p=polls.find(x=>x.poll_id===select.value); $("pollId").value=p?p.poll_id:"";
      option.replaceChildren();
      (p?p.options:[]).forEach((label,i)=>option.append(new Option(label,String(i))));
      $("pollIndex").value=option.value||"0";
    };
    option.onchange=()=>{$("pollIndex").value=option.value;};
  }
  $("shadFindPolls").onclick=async()=>{
    setBusy("shadFindPolls",true,"در حال جست‌وجو…");
    try {
      const group=$("groupId").value.trim(); if(!group) throw new Error("ابتدا گروه را انتخاب کن.");
      const result=await api("/api/shad/polls",{...currentCredentials(),group_id:group});
      showPolls(result.polls||[]);
      const {error: publishError} = await client.from("public_panel_snapshot").update({
        group_id: group, group_title: $("shadGroupSelect").selectedOptions[0]?.textContent || group,
        polls: (result.polls||[]).map(p=>({poll_id:p.poll_id,question:p.question,options:p.options||[]})),
        updated_at: new Date().toISOString()
      }).eq("id",1);
      if(publishError) throw publishError;
      message("pollMsg",(result.count||0)+" نظرسنجی شناسایی و منتشر شد.");
      await refreshPublicSnapshot();
    } catch(e){message("pollMsg",friendly(e));}
    finally{setBusy("shadFindPolls",false);}
  };
  refreshPublicSnapshot();

  async function render() {
    if (renderPromise) return renderPromise;
    renderPromise = renderView();
    try { return await renderPromise; } finally { renderPromise = null; }
  }
  async function renderView() {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    user = data.session ? data.session.user : null;
    if (user && !OWNER_EMAILS.has((user.email || "").toLowerCase())) {
      await client.auth.signOut(); user = null;
      message("authMsg", "این ایمیل در فهرست دو مالک مجاز پروژه نیست.");
    }
    show("auth", !user); show("app", !!user); show("logout", !!user); show("recovery", recovery);
    if (!user) return;
    $("userEmail").textContent = user.email || "";
    const { data: pref, error: prefError } = await client.from("attendance_preferences")
      .select("group_id,shad_connection_status").eq("user_id", user.id).maybeSingle();
    if (prefError) { message("saveMsg", "خطا در خواندن تنظیمات: " + friendly(prefError)); return; }
    if (pref && pref.group_id) $("groupId").value = pref.group_id;
    const { data: events, error: eventsError } = await client.from("attendance_events")
      .select("question,status,detected_at").eq("user_id", user.id).order("detected_at", { ascending: false }).limit(15);
    $("events").replaceChildren();
    if (eventsError) { $("events").textContent = "خطا در دریافت رویدادها: " + friendly(eventsError); return; }
    if (!events || !events.length) { $("events").textContent = "هنوز رویدادی ثبت نشده است."; }
    else {
      const labels = { pending: "در انتظار بررسی", confirmed: "تأییدشده", dismissed: "ردشده" };
      events.forEach((e) => {
        const node = document.createElement("div"); node.className = "event";
        node.textContent = (e.question || "رویداد بدون عنوان") + " · " + (labels[e.status] || "نامشخص") + " · " + new Date(e.detected_at).toLocaleString("fa-IR");
        $("events").append(node);
      });
    }
  }

  $("signin").onclick = async () => {
    setBusy("signin", true, "در حال ورود…"); message("authMsg", "");
    try {
      const email = $("email").value.trim().toLowerCase();
      if (!OWNER_EMAILS.has(email)) throw new Error("فقط دو ایمیل مالک پروژه اجازه ورود دارند.");
      const { error } = await client.auth.signInWithPassword({ email, password: $("password").value });
      if (error) throw error;
      await render();
    } catch (e) { message("authMsg", friendly(e)); }
    finally { setBusy("signin", false); }
  };
  $("forgot").onclick = async () => {
    const email = $("email").value.trim();
    if (!email) { message("authMsg", "ایمیل حساب را وارد کن."); return; }
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    message("authMsg", error ? friendly(error) : "لینک بازیابی رمز ارسال شد؛ ایمیل را بررسی کن.");
  };
  $("setPassword").onclick = async () => {
    const password = $("newPassword").value;
    if (password.length < 8) { message("recoveryMsg", "رمز جدید باید حداقل ۸ کاراکتر باشد."); return; }
    const { error } = await client.auth.updateUser({ password });
    message("recoveryMsg", error ? friendly(error) : "رمز با موفقیت تغییر کرد.");
    if (!error) { recovery = false; await render(); }
  };
  $("logout").onclick = async () => { await client.auth.signOut(); user = null; recovery = false; await render(); };
  $("save").onclick = async () => {
    if (!user) return;
    const group = $("groupId").value.trim();
    if (group && !/^g0[A-Za-z0-9]{30}$/.test(group)) { message("saveMsg", "شناسه گروه باید از فهرست گروه‌های شاد انتخاب شود."); return; }
    const { error } = await client.from("attendance_preferences").upsert({
      user_id: user.id, group_id: group || null, auto_vote_enabled: false,
      shad_connection_status: shadSession ? "connected" : "disconnected", updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    message("saveMsg", error ? "ذخیره نشد: " + friendly(error) : "گروه انتخاب‌شده ذخیره شد.");
  };

  $("shadSendCode").onclick = async () => {
    setBusy("shadSendCode", true, "در حال درخواست کد…");
    try {
      const phone = $("shadPhone").value.trim();
      if (!phone) throw new Error("شماره تلفن شاد را وارد کن.");
      const result = await api("/api/shad/auth/send-code", { phone_number: phone, pass_key: $("shadPassKey").value });
      shadChallenge = result.challenge_id;
      show("verifyShad", true);
      message("shadStatus", "کد تأیید ارسال شد؛ کد را در فرم پایین وارد کن.");
    } catch (e) { message("shadStatus", friendly(e)); }
    finally { setBusy("shadSendCode", false); }
  };
  $("shadVerifyCode").onclick = async () => {
    setBusy("shadVerifyCode", true, "در حال تأیید…");
    try {
      if (!shadChallenge) throw new Error("ابتدا کد تأیید درخواست کن.");
      const passphrase = $("sessionPassword").value;
      if (passphrase.length < 8) throw new Error("برای رمزگذاری نشست، یک رمز دلخواه حداقل ۸ کاراکتری تعیین کن.");
      const result = await api("/api/shad/auth/verify-code", {
        challenge_id: shadChallenge, phone_code: $("shadOtp").value.trim(), session_password: passphrase
      });
      shadChallenge = "";
      $("shadSessionPassword").value = passphrase;
      await connectShad(result.string_session, passphrase, true);
      show("verifyShad", false);
    } catch (e) { message("shadStatus", friendly(e)); }
    finally { setBusy("shadVerifyCode", false); }
  };
  $("shadConnect").onclick = async () => {
    setBusy("shadConnect", true, "در حال اتصال…");
    try {
      const session = $("shadSession").value.trim() || localStorage.getItem("shadclass_encrypted_session") || "";
      const password = $("shadSessionPassword").value;
      if (session && !password) throw new Error("نشست ذخیره شده است؛ رمز رمزگذاری نشست را دوباره وارد کن.");
      await connectShad(session, password, true);
    } catch (e) { message("shadStatus", friendly(e)); }
    finally { setBusy("shadConnect", false); }
  };
  $("shadDisconnect").onclick = () => {
    shadSession = ""; shadPassword = "";
    localStorage.removeItem("shadclass_encrypted_session");
    $("shadSession").value = ""; $("shadSessionPassword").value = "";
    $("shadGroupSelect").replaceChildren(new Option("ابتدا حساب شاد را وصل کن", ""));
    $("connectionLabel").textContent = "اتصال شاد برقرار نیست";
    message("shadStatus", "نشست ذخیره‌شده از این مرورگر پاک شد.");
  };
  $("shadGroupSelect").onchange = () => { $("groupId").value = $("shadGroupSelect").value; };
  $("shadMessages").onclick = async () => {
    try {
      const group = $("groupId").value.trim();
      if (!group) throw new Error("ابتدا یک گروه انتخاب کن.");
      const result = await api("/api/shad/messages", { ...currentCredentials(), group_id: group });
      $("shadOutput").textContent = JSON.stringify(result.messages, null, 2);
    } catch (e) { $("shadOutput").textContent = friendly(e); }
  };

  async function sendMessage(scheduled) {
    const group = $("groupId").value.trim(), text = $("messageText").value.trim();
    if (!group) throw new Error("ابتدا گروه مقصد را انتخاب کن.");
    if (!text) throw new Error("متن پیام خالی است.");
    let scheduleAt = null;
    if (scheduled) {
      const raw = $("scheduleAt").value;
      if (!raw) throw new Error("زمان ارسال را انتخاب کن.");
      const date = new Date(raw);
      if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) throw new Error("زمان‌بندی باید در آینده باشد.");
      scheduleAt = date.toISOString();
    } else if ($("scheduleAt").value) {
      // Immediate send ignores any value left in the schedule field.
    }
    const verb = scheduled ? "برای این زمان‌بندی" : "همین حالا";
    if (!confirm("پیام به گروه انتخاب‌شده " + verb + " ارسال شود؟")) return;
    const result = await api("/api/shad/send", {
      ...currentCredentials(), group_id: group, text, schedule_at: scheduleAt, confirmed: true
    });
    message("sendMsg", result.message || "درخواست ارسال ثبت شد.");
    if (!scheduled) $("messageText").value = "";
  }
  $("sendNow").onclick = async () => {
    setBusy("sendNow", true, "در حال ارسال…");
    try { await sendMessage(false); } catch (e) { message("sendMsg", friendly(e)); }
    finally { setBusy("sendNow", false); }
  };
  $("scheduleMessage").onclick = async () => {
    setBusy("scheduleMessage", true, "در حال زمان‌بندی…");
    try { await sendMessage(true); } catch (e) { message("sendMsg", friendly(e)); }
    finally { setBusy("scheduleMessage", false); }
  };
  document.querySelectorAll(".template").forEach((button) => {
    button.addEventListener("click", () => { $("messageText").value = button.dataset.text || ""; });
  });
  $("localZone").value = Intl.DateTimeFormat().resolvedOptions().timeZone || "زمان محلی دستگاه";
  const savedSession = localStorage.getItem("shadclass_encrypted_session");
  if (savedSession) $("shadSession").value = savedSession;

  $("shadPollStatus").onclick = async () => {
    try {
      const id = $("pollId").value.trim();
      if (!id) throw new Error("شناسه نظرسنجی را وارد کن.");
      const result = await api("/api/shad/poll-status", currentCredentials(), "?poll_id=" + encodeURIComponent(id));
      $("shadOutput").textContent = JSON.stringify(result.poll, null, 2);
    } catch (e) { $("shadOutput").textContent = friendly(e); }
  };
  $("shadVote").onclick = async () => {
    try {
      if (!confirm("رأی از حساب خودت و با انتخابت ثبت شود؟")) return;
      const poll = (window.__shadPolls || []).find(p => p.poll_id === $("pollId").value.trim());
      const pollQuestion = poll ? poll.question : "نظرسنجی شاد";
      const pollOptions = poll ? poll.options : [];
      const chosenOption = $("pollOption").selectedOptions[0]?.textContent || "";
      const result = await api("/api/shad/vote", {
        ...currentCredentials(), poll_id: $("pollId").value.trim(),
        selection_index: Number($("pollIndex").value), confirmed: true
      });
      $("shadOutput").textContent = JSON.stringify(result.result, null, 2);
      const { error: eventError } = await client.from("attendance_events").insert({
        external_poll_id: $("pollId").value.trim(), group_id: $("groupId").value.trim(),
        question: pollQuestion + (chosenOption ? " — " + chosenOption : ""),
        options: pollOptions, status: "confirmed", confirmed_at: new Date().toISOString(), user_id: user.id
      });
      if (eventError) message("pollMsg", "رأی ثبت شد؛ اما ذخیره تاریخچه ناموفق بود: " + friendly(eventError));
      const {data: snapshot} = await client.from("public_panel_snapshot").select("polls").eq("id",1).maybeSingle();
      if(snapshot && Array.isArray(snapshot.polls)) {
        const chosen=$("pollOption").selectedOptions[0]?.textContent || "";
        const updated=snapshot.polls.map(p=>p.poll_id===$("pollId").value.trim()?{...p,vote_status:"رأی توسط صاحب پنل ثبت شد",selected_option:chosen}:p);
        const {error: shareError}=await client.from("public_panel_snapshot").update({polls:updated,updated_at:new Date().toISOString()}).eq("id",1);
        if(shareError) message("pollMsg","رأی ثبت شد؛ اما به‌روزرسانی وضعیت عمومی ناموفق بود.");
        else {message("pollMsg","رأی ثبت و وضعیت مشترک به‌روزرسانی شد.");await refreshPublicSnapshot();}
      }
    } catch (e) { $("shadOutput").textContent = friendly(e); }
  };

  client.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") { recovery = true; show("recovery", true); }
    if (session) {
      if (!OWNER_EMAILS.has((session.user.email || "").toLowerCase())) { client.auth.signOut(); return; }
      user = session.user; show("auth", false); show("app", true); show("logout", true);
      setTimeout(() => render().catch((e) => message("saveMsg", friendly(e))), 0);
    } else if (event === "SIGNED_OUT") {
      user = null; recovery = false; show("recovery", false); show("auth", true); show("app", false); show("logout", false);
    }
  });
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get("error_description")) message("authMsg", decodeURIComponent(hash.get("error_description").replace(/\+/g, " ")));
  render().catch((e) => message("authMsg", friendly(e)));
})();