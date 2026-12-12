(function(){
 const cfg=window.SHADCLASS_CONFIG||{};
 const $=id=>document.getElementById(id);
 const client=window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:true,flowType:"implicit"}});
 let user=null,recovery=false;
 const show=(id,on)=>$(id).classList.toggle("hidden",!on);
 const message=(id,text)=>$(id).textContent=text;
 const siteUrl=()=>window.location.origin+window.location.pathname;
 const email=()=>$("email").value.trim();
 function friendly(error){const m=error?.message||"خطای ناشناخته";if(/rate limit/i.test(m))return "تعداد درخواست‌ها زیاد شده؛ کمی بعد دوباره تلاش کن.";if(/invalid login/i.test(m))return "ایمیل یا رمز عبور اشتباه است.";if(/email not confirmed/i.test(m))return "ایمیل هنوز تأیید نشده؛ ایمیل تأیید را دوباره ارسال کن.";if(/redirect/i.test(m))return "آدرس بازگشت در تنظیمات Supabase مجاز نیست؛ URL پنل را در Redirect URLs اضافه کن.";return m}
 async function render(){
  const {data:{session},error}=await client.auth.getSession();if(error)throw error;
  user=session?.user||null;show("auth",!user);show("app",!!user);show("logout",!!user);show("recovery",recovery);
  if(!user)return;
  $("userEmail").textContent=user.email||"";
  const {data,error:prefError}=await client.from("attendance_preferences").select("group_id,shad_connection_status").eq("user_id",user.id).maybeSingle();
  if(prefError){message("saveMsg","خطا در خواندن تنظیمات: "+friendly(prefError));return}
  $("groupId").value=data?.group_id||"";
  const {data:events,error:eventError}=await client.from("attendance_events").select("question,status,detected_at").eq("user_id",user.id).order("detected_at",{ascending:false}).limit(15);
  $("events").replaceChildren();
  if(eventError){$("events").textContent="خطا در دریافت رویدادها: "+friendly(eventError);return}
  if(!events?.length){$("events").textContent="هنوز رویدادی ثبت نشده است.";return}
  const statusLabel={pending:"در انتظار بررسی",confirmed:"تأییدشده",dismissed:"ردشده"};for(const e of events){const el=document.createElement("div");el.className="event";el.textContent=(e.question||"رویداد بدون عنوان")+" · "+(statusLabel[e.status]||"نامشخص")+" · "+new Date(e.detected_at).toLocaleString("fa-IR");$("events").append(el)}
 }
 $("signin").onclick=async()=>{message("authMsg","در حال ورود…");const {error}=await client.auth.signInWithPassword({email:email(),password:$("password").value});message("authMsg",error?friendly(error):"ورود موفق");if(!error)await render()};
 $("signup").onclick=async()=>{const e=email(),p=$("password").value;if(!e||p.length<8){message("authMsg","ایمیل معتبر و رمز حداقل ۸ کاراکتری وارد کن.");return}message("authMsg","در حال ساخت حساب…");const {data,error}=await client.auth.signUp({email:e,password:p,options:{emailRedirectTo:siteUrl()}});if(error){message("authMsg",friendly(error));return}if(data.session){message("authMsg","حساب ساخته شد و وارد شدی.");await render()}else{message("authMsg","حساب ساخته شد. ایمیل تأیید را باز کن؛ بعد از تأیید به همین پنل برمی‌گردی. پوشه Spam را هم بررسی کن.");$("resend").classList.remove("hidden")}};
 $("resend").onclick=async()=>{if(!email()){message("authMsg","ابتدا ایمیل را وارد کن.");return}const {error}=await client.auth.resend({type:"signup",email:email(),options:{emailRedirectTo:siteUrl()}});message("authMsg",error?friendly(error):"ایمیل تأیید دوباره ارسال شد؛ Inbox و Spam را بررسی کن.")};
 $("forgot").onclick=async()=>{if(!email()){message("authMsg","ایمیل حساب را وارد کن.");return}const {error}=await client.auth.resetPasswordForEmail(email(),{redirectTo:siteUrl()});message("authMsg",error?friendly(error):"لینک بازیابی رمز ارسال شد. ایمیل را بررسی کن.")};
 $("setPassword").onclick=async()=>{const p=$("newPassword").value;if(p.length<8){message("recoveryMsg","رمز جدید باید حداقل ۸ کاراکتر باشد.");return}const {error}=await client.auth.updateUser({password:p});message("recoveryMsg",error?friendly(error):"رمز با موفقیت تغییر کرد.");if(!error){recovery=false;$("newPassword").value="";await render()}};
 $("logout").onclick=async()=>{await client.auth.signOut();user=null;recovery=false;await render()};
 $("save").onclick=async()=>{if(!user)return;const group=$("groupId").value.trim();if(group.length>200){message("saveMsg","شناسه گروه بیش از حد طولانی است.");return}const {error}=await client.from("attendance_preferences").upsert({user_id:user.id,group_id:group||null,auto_vote_enabled:false,shad_connection_status:"disconnected",updated_at:new Date().toISOString()},{onConflict:"user_id"});message("saveMsg",error? "ذخیره نشد: "+friendly(error):"تنظیمات ذخیره شد.")};
 client.auth.onAuthStateChange((event,session)=>{if(event==="PASSWORD_RECOVERY"){recovery=true;show("recovery",true)}if(session){user=session.user;show("auth",false);show("app",true);show("logout",true);setTimeout(()=>render().catch(e=>message("saveMsg",friendly(e))),0)}else if(event==="SIGNED_OUT"){user=null;recovery=false;show("recovery",false);show("auth",true);show("app",false);show("logout",false)}});
 const hash=new URLSearchParams(location.hash.slice(1));if(hash.get("error_description"))message("authMsg",decodeURIComponent(hash.get("error_description").replace(/\+/g," ")));
 render().catch(e=>message("authMsg",friendly(e)));
})();