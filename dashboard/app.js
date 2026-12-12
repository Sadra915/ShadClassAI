(function () {
  "use strict";
  const cfg = window.SHADCLASS_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const message = (id, value) => { const el = $(id); if (el) el.textContent = value || ""; };
  const show = (id, visible) => { const el = $(id); if (el) el.classList.toggle("hidden", !visible); };
  const setBusy = (id, busy, label) => { const el = $(id); if (!el) return; el.disabled = busy; if (label) { if (busy) { el.dataset.oldLabel = el.textContent; el.textContent = label; } else if (el.dataset.oldLabel) { el.textContent = el.dataset.oldLabel; delete el.dataset.oldLabel; } } };
  if (!window.supabase || !cfg.supabaseUrl || !cfg.supabasePublishableKey || !cfg.shadApiUrl) {
    message("authMsg", "تنظیمات اتصال پنل ناقص است. فایل config.js را بررسی کن.");
    return;
  }
  const client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
  });
  let accessToken = sessionStorage.getItem("shadclass_panel_token") || "";
  let user = accessToken ? { id: "shared-owner" } : null;
  let shadSession = "", shadPassword = "", shadChallenge = "", renderPromise = null;

  function friendly(error) {
    const m = error && error.message ? error.message : String(error || "خطای ناشناخته");
    if (/invalid login|invalid credentials|unauthorized/i.test(m)) return "کلید یا نشست ورود معتبر نیست؛ دوباره با کلید مشترک وارد شو.";
    if (/rate limit|too many requests/i.test(m)) return "درخواست‌ها زیاد شده؛ کمی بعد دوباره تلاش کن.";
    if (/failed to fetch|networkerror/i.test(m)) return "ارتباط شبکه برقرار نشد؛ اینترنت و وضعیت سرویس را بررسی کن.";
    return m;
  }
  async function getAccessToken() {
    if (!accessToken) throw new Error("ابتدا با کلید مشترک وارد پنل شو.");
    return accessToken;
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
  async function panelData(action, data) {
    const result = await api("/api/panel/data/" + encodeURIComponent(action), data || {});
    return result.data;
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
      await panelData("update_snapshot", {
        group_id: group, group_title: $("shadGroupSelect").selectedOptions[0]?.textContent || group,
        polls: (result.polls||[]).map(p=>({poll_id:p.poll_id,question:p.question,options:p.options||[]})),
        updated_at: new Date().toISOString()
      });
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
    user = accessToken ? { id: "shared-owner" } : null;
    show("auth", !user); show("app", !!user); show("logout", !!user);
    if (!user) return;
    $("userEmail").textContent = "ورود با کلید مشترک مدیر";
    const pref = await panelData("get_preferences", {});
    if (pref && pref.group_id) $("groupId").value = pref.group_id;
    const events = await panelData("get_events", {});
    $("events").replaceChildren();
    if (!events || !events.length) {
      $("events").textContent = "هنوز رویدادی ثبت نشده است.";
    } else {
      const labels = { pending: "در انتظار بررسی", confirmed: "تأییدشده", dismissed: "ردشده" };
      events.forEach((e) => {
        const node = document.createElement("div"); node.className = "event";
        node.textContent = (e.question || "رویداد بدون عنوان") + " · " + (labels[e.status] || "نامشخص") + " · " + new Date(e.detected_at).toLocaleString("fa-IR");
        $("events").append(node);
      });
    }
  }

  $("signin").onclick = async () => {
    setBusy("signin", true, "در حال بررسی کلید…"); message("authMsg", "");
    try {
      const accessKey = $("accessKey").value;
      if (!accessKey) throw new Error("کلید مشترک مدیر را وارد کن.");
      const response = await fetch(cfg.shadApiUrl + "/api/panel/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ access_key: accessKey })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.detail || "ورود ناموفق بود.");
      accessToken = result.access_token;
      sessionStorage.setItem("shadclass_panel_token", accessToken);
      $("accessKey").value = "";
      user = { id: "shared-owner" };
      await render();
    } catch (e) {
      accessToken = ""; user = null;
      sessionStorage.removeItem("shadclass_panel_token");
      show("auth", true); show("app", false); show("logout", false);
      message("authMsg", friendly(e));
    } finally { setBusy("signin", false); }
  };
  $("logout").onclick = async () => {
    accessToken = ""; user = null;
    sessionStorage.removeItem("shadclass_panel_token");
    await render();
  };
  $("save").onclick = async () => {
    if (!user) return;
    const group = $("groupId").value.trim();
    if (group && !/^g0[A-Za-z0-9]{30}$/.test(group)) { message("saveMsg", "شناسه گروه باید از فهرست گروه‌های شاد انتخاب شود."); return; }
    try {
      await panelData("save_preferences", {
        group_id: group || null,
        auto_vote_enabled: false,
        shad_connection_status: shadSession ? "connected" : "disconnected"
      });
      message("saveMsg", "گروه انتخاب‌شده ذخیره شد.");
    } catch (e) { message("saveMsg", "ذخیره نشد: " + friendly(e)); }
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
      await panelData("insert_event", {
        external_poll_id: $("pollId").value.trim(), group_id: $("groupId").value.trim(),
        question: pollQuestion + (chosenOption ? " — " + chosenOption : ""),
        options: pollOptions, confirmed_at: new Date().toISOString()
      });
      const snapshot = await panelData("get_snapshot", {});
      if (snapshot && Array.isArray(snapshot.polls)) {
        const chosen = $("pollOption").selectedOptions[0]?.textContent || "";
        const updated = snapshot.polls.map(p => p.poll_id === $("pollId").value.trim()
          ? {...p, vote_status:"رأی توسط صاحب پنل ثبت شد", selected_option:chosen} : p);
        await panelData("update_snapshot", {polls:updated});
        message("pollMsg","رأی ثبت و وضعیت مشترک به‌روزرسانی شد.");
        await refreshPublicSnapshot();
      }
    } catch (e) { $("shadOutput").textContent = friendly(e); }
  };

  render().catch((e) => {
    if (/نشست پنل منقضی|کلید|مجوز دسترسی امن/i.test(friendly(e))) {
      accessToken = ""; user = null;
      sessionStorage.removeItem("shadclass_panel_token");
      show("auth", true); show("app", false); show("logout", false);
    }
    message("authMsg", friendly(e));
  });
})();