const RUSSIAN: Record<string, string> = {
  "Sign in · Pult": "Вход · Pult",
  "Connecting…": "Подключаем…",
  "Sign in to Pult": "Вход в Pult",
  "This Pult runs on your Mac. Sign in to open it here.":
    "Этот Pult работает на твоём Mac. Войди, чтобы открыть его здесь.",
  "To sign in with a QR code, open Settings → iPhone in Pult on your Mac and choose Connect phone.":
    "Чтобы войти по QR-коду, открой на Mac «Настройки → iPhone» и нажми «Подключить телефон».",
  "This QR code has expired or was already used. Scan a new one.":
    "QR-код устарел или уже использован. Отсканируй новый.",
  "Sign in with passkey": "Войти по ключу доступа",
  or: "или",
  Password: "Пароль",
  "Continue with password": "Войти по паролю",
  "Wrong password": "Неверный пароль",
  "Too many failed attempts. Try again later.":
    "Слишком много неудачных попыток. Попробуй позже.",
  "Sign-in is locked after too many failed attempts. Unlock it from Pult on the Mac.":
    "Вход заблокирован: слишком много неудачных попыток. Разблокируй его в Pult на Mac.",
  "Too many devices are waiting for approval. Try again in a few minutes.":
    "Слишком много устройств ждут подтверждения. Попробуй через несколько минут.",
  "This passkey can't sign in to Pult": "Этот ключ доступа не подходит",
  "Passkey sign-in was cancelled.": "Вход по ключу доступа отменён.",
  "Approve on your Mac": "Подтверди на Mac",
  "Pult on your Mac asks whether to allow this device. Check that it shows the same code.":
    "Pult на Mac спросит, пускать ли это устройство. Проверь, что код совпадает.",
  "Waiting for approval…": "Ждём подтверждения…",
  "Access was denied on the Mac.": "На Mac отказали в доступе.",
  "The request expired. Sign in again.": "Запрос устарел. Войди ещё раз.",
  "Signed in": "Вход выполнен",
  "This device: ": "Это устройство: ",
  "Open Pult": "Открыть Pult",
  "Use Face ID next time": "Входить по Face ID",
  "Sign out": "Выйти",
  "Passkey setup was cancelled.": "Добавление ключа доступа отменено.",
  "Something went wrong": "Что-то пошло не так",
};

export function renderSignInPage(nonce: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<title>Sign in · Pult</title>
<style nonce="${nonce}">
:root{--canvas:#fbfbfa;--ink:#1d1d1b;--muted:#6b6b66;--line:#e4e4df;--surface:#ffffff;--accent:#1d1d1b;--accent-ink:#fbfbfa;--danger:#b4232a;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--canvas:#161615;--ink:#ececea;--muted:#9b9b95;--line:#2c2c2a;--surface:#1e1e1c;--accent:#ececea;--accent-ink:#161615;--danger:#f0767c;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;background:var(--canvas);color:var(--ink);font:15px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif;padding:24px 16px calc(24px + env(safe-area-inset-bottom))}
main{width:100%;max-width:360px}
h1{font-size:20px;font-weight:600;margin:0 0 4px}
p{margin:0 0 16px;color:var(--muted)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:20px}
button,input{font:inherit}
button{width:100%;min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font-weight:500;cursor:pointer}
button.primary{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
button:disabled{opacity:.5;cursor:default}
input{width:100%;min-height:44px;border-radius:10px;border:1px solid var(--line);background:var(--canvas);color:var(--ink);padding:0 12px;margin-bottom:10px}
.stack>*+*{margin-top:10px}
.divider{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:13px;margin:14px 0}
.divider:before,.divider:after{content:"";flex:1;border-top:1px solid var(--line)}
.code{font:600 32px/1.2 ui-monospace,"SF Mono",Menlo,monospace;letter-spacing:.12em;text-align:center;margin:8px 0 12px}
.error{color:var(--danger);font-size:13px;min-height:18px;margin:8px 0 0}
#sign-in-error{margin:0 0 16px}
.error:empty{display:none}
.brand{display:flex;align-items:center;gap:8px;margin-bottom:18px;font-weight:600}
.dot{width:22px;height:22px;border-radius:6px;background:var(--ink)}
[hidden]{display:none!important}
</style>
</head>
<body>
<main>
<div class="brand"><span class="dot" aria-hidden="true"></span>Pult</div>
<section id="connecting" class="card" role="status" hidden>
<h1>Connecting…</h1>
</section>
<section id="sign-in" class="card" hidden>
<h1>Sign in to Pult</h1>
<p>This Pult runs on your Mac. Sign in to open it here.</p>
<p id="sign-in-error" class="error" role="alert"></p>
<p>To sign in with a QR code, open Settings → iPhone in Pult on your Mac and choose Connect phone.</p>
<div class="stack">
<button id="passkey" class="primary" type="button" hidden>Sign in with passkey</button>
</div>
<div id="or" class="divider" hidden>or</div>
<form id="password-form" hidden>
<input id="password" type="password" name="password" autocomplete="current-password" placeholder="Password" required>
<button id="password-submit" type="submit">Continue with password</button>
</form>
</section>
<section id="pending" class="card" hidden>
<h1>Approve on your Mac</h1>
<p>Pult on your Mac asks whether to allow this device. Check that it shows the same code.</p>
<div id="code" class="code"></div>
<p id="pending-note">Waiting for approval…</p>
</section>
<section id="account" class="card" hidden>
<h1>Signed in</h1>
<p id="account-label"></p>
<div class="stack">
<button id="open" class="primary" type="button">Open Pult</button>
<button id="add-passkey" type="button" hidden>Use Face ID next time</button>
<button id="sign-out" type="button">Sign out</button>
</div>
<p id="account-error" class="error" role="alert"></p>
</section>
</main>
<script nonce="${nonce}">
(function(){
var $=function(id){return document.getElementById(id)};
var ru=/^ru\\b/i.test(navigator.language||"");
var texts=${JSON.stringify(RUSSIAN)};
function t(s){return ru&&texts[s]||s}
if(ru){document.documentElement.lang="ru";document.title=t(document.title);$("password").placeholder=t("Password");document.querySelectorAll("h1,p,button,.divider").forEach(function(e){if(e.textContent)e.textContent=t(e.textContent)})}
function show(id){["connecting","sign-in","pending","account"].forEach(function(s){$(s).hidden=s!==id})}
function b64(buf){var s="";var b=new Uint8Array(buf);for(var i=0;i<b.length;i++)s+=String.fromCharCode(b[i]);return btoa(s).replace(/\\+/g,"-").replace(/\\//g,"_").replace(/=+$/,"")}
function unb64(s){s=s.replace(/-/g,"+").replace(/_/g,"/");while(s.length%4)s+="=";var r=atob(s);var b=new Uint8Array(r.length);for(var i=0;i<r.length;i++)b[i]=r.charCodeAt(i);return b.buffer}
function post(path,body){return fetch(path,{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(body||{})}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok){var e=new Error(t(j.message||"Something went wrong"));e.status=r.status;throw e}return j})})}
function get(path){return fetch(path,{credentials:"same-origin",headers:{accept:"application/json"}}).then(function(r){return r.json()})}
function next(){return location.pathname.indexOf("/remote-auth/")===0?"/":location.pathname+location.search}
var timer=null;
function poll(){get("/remote-auth/approval").then(function(s){if(s.status==="approved"){render()}else if(s.status==="pending"){$("code").textContent=s.approvalCode.slice(0,3)+" "+s.approvalCode.slice(3);timer=setTimeout(poll,2000)}else{$("sign-in-error").textContent=t(s.status==="denied"?"Access was denied on the Mac.":"The request expired. Sign in again.");render()}}).catch(function(){timer=setTimeout(poll,4000)})}
function render(){clearTimeout(timer);get("/remote-auth/state").then(function(s){
if(s.signedIn){show("account");$("account-label").textContent=t("This device: ")+s.device.label;$("add-passkey").hidden=!window.PublicKeyCredential||s.device.passkeyCount>0;return}
if(s.pending){show("pending");poll();return}
show("sign-in");
$("passkey").hidden=!s.passkey||!window.PublicKeyCredential;
$("password-form").hidden=!s.password;
$("or").hidden=$("passkey").hidden||$("password-form").hidden;
})}
$("password-form").addEventListener("submit",function(e){e.preventDefault();$("sign-in-error").textContent="";$("password-submit").disabled=true;
post("/remote-auth/password",{password:$("password").value}).then(function(r){$("password").value="";if(r.status==="signed-in"){location.replace(next())}else{render()}}).catch(function(err){$("sign-in-error").textContent=err.message}).finally(function(){$("password-submit").disabled=false})});
$("passkey").addEventListener("click",function(){$("sign-in-error").textContent="";
post("/remote-auth/passkey/options").then(function(o){return navigator.credentials.get({publicKey:{challenge:unb64(o.challenge),rpId:o.rpId,timeout:o.timeout,userVerification:"required"}}).then(function(c){return post("/remote-auth/passkey/verify",{challengeId:o.challengeId,credentialId:c.id,clientDataJson:b64(c.response.clientDataJSON),authenticatorData:b64(c.response.authenticatorData),signature:b64(c.response.signature)})})}).then(function(){location.replace(next())}).catch(function(err){$("sign-in-error").textContent=err.name==="NotAllowedError"?t("Passkey sign-in was cancelled."):err.message})});
$("add-passkey").addEventListener("click",function(){$("account-error").textContent="";
post("/remote-auth/passkey/register/options").then(function(o){return navigator.credentials.create({publicKey:{challenge:unb64(o.challenge),rp:{id:o.rpId,name:o.rpName},user:{id:unb64(o.userId),name:o.userName,displayName:o.userName},pubKeyCredParams:[{type:"public-key",alg:-7},{type:"public-key",alg:-257}],timeout:o.timeout,attestation:"none",authenticatorSelection:{residentKey:"required",userVerification:"required"},excludeCredentials:o.excludeCredentialIds.map(function(id){return {type:"public-key",id:unb64(id)}})}}).then(function(c){return post("/remote-auth/passkey/register/verify",{challengeId:o.challengeId,credentialId:c.id,clientDataJson:b64(c.response.clientDataJSON),attestationObject:b64(c.response.attestationObject)})})}).then(render).catch(function(err){$("account-error").textContent=err.name==="NotAllowedError"?t("Passkey setup was cancelled."):err.message})});
$("open").addEventListener("click",function(){location.replace(next())});
$("sign-out").addEventListener("click",function(){post("/remote-auth/sign-out").then(render,render)});
var link=/^#link=([A-Za-z0-9_-]+)$/.exec(location.hash);
if(link){history.replaceState(null,"",location.pathname);show("connecting");
post("/remote-auth/link",{token:link[1]}).then(function(){location.replace("/")}).catch(function(err){$("sign-in-error").textContent=err.message;render()})}else{render()}
})();
</script>
</body>
</html>`;
}
