(function(){
 const cfg=window.SHADCLASS_CONFIG||{};
 const client=window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey);
 const $=id=>document.getElementById(id);
 const show=(el,on)=>$(el).classList.toggle("hidden",!on);
 const message=(id,text)=>$(id).textContent=text;
 let user=null;
 async function load(){
   const {data:{session}}=await client.auth.getSession();
   if(session){user=session.user;await render()}else{show("auth",true);show("app",false);show("logout",false)}
 }
 async function render(){
   show("auth",false);show("app",true);show("logout",true);$("userEmail").textContent=user.email||"";
   const {data,error}=await client.from("attendance_preferences").select("group_id,auto_vote_enabled,shad_connection_status").eq("user_id",user.id).maybeSingle();
   if(error){message("saveMsg","خطا در خواندن تنظیمات: "+error.message);return}
   $("groupId").value=data?.group_id||"";$("autoVote").checked=!!data?.auto_vote_enabled;
   const {data:events,error:eventError}=await client.from("attendance_events").select("question,status,detected_at").eq("user_id",user.id).order("detected_at",{ascending:false}).limit(15);
   $("events").innerHTML=eventError?"خطا در دریافت رویدادها":events?.length?events.map(e=>'<div class="event">'+escapeHtml(e.question||"نظرسنجی بدون عنوان")+' · '+escapeHtml(e.status)+' · '+new Date(e.detected_at).toLocaleString("fa-IR")+'</div>').join(""):"هنوز رویدادی ثبت نشده است.";
 }
 function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
 $("signin").onclick=async()=>{const {error}=await client.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});message("authMsg",error?error.message:"ورود موفق");if(!error)await load()};
 $("signup").onclick=async()=>{const {data,error}=await client.auth.signUp({email:$("email").value.trim(),password:$("password").value});message("authMsg",error?error.message:(data.session?"حساب ساخته شد":"حساب ساخته شد؛ ایمیل خود را برای تأیید بررسی کنید."));if(data.session)await load()};
 $("logout").onclick=async()=>{await client.auth.signOut();user=null;await load()};
 $("save").onclick=async()=>{if(!user)return;const group=$("groupId").value.trim();const enabled=$("autoVote").checked;if(group.length>200){message("saveMsg","شناسه گروه بیش از حد طولانی است.");return}const {error}=await client.from("attendance_preferences").upsert({user_id:user.id,group_id:group||null,auto_vote_enabled:enabled,updated_at:new Date().toISOString()},{onConflict:"user_id"});message("saveMsg",error?"ذخیره نشد: "+error.message:"تنظیمات ذخیره شد.")};
 client.auth.onAuthStateChange((_event,session)=>{if(session&&(!user||user.id!==session.user.id)){user=session.user;render()}});
 load();
})();