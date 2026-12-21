import {login,getUser,logout,handleAuthCallback,requestPasswordRecovery,updateUser,refreshSession,onAuthChange} from '@netlify/identity';
const title = {
  login:['Welcome back','Log in to your Cove account.','Log in'],
  signup:['Create your account','We’ll email you a six-digit code to verify your address.','Send code'],
  verify:['Check your email','We sent a six-digit code to <strong id="code-recipient"></strong>.','Verify and continue'],
  forgot:['Forgot password?','Enter your account email to request a reset link.','Send reset link'],
  reset:['Choose a new password','Set a new password for your Cove account.','Update password'],
  sent:['Check your inbox','If you have an account, a password reset link is on its way.'],
  unavailable:['Unable to open Cove','We couldn’t load your account. Check your connection and try again.'],
  checking:['Opening Cove','Loading your account…']
};
let view='',current=null,pending=false,ready=false,recovering=false;
let memberRender,clearMember,svg,screen;
// Never persist an unfinished signup, the code, or the password.
let registration=null,resendTimer;
const authViews = ['login','signup','forgot'];
const getRoute = ()=> location.hash.slice(1);
const callback = ()=>/^#(?:confirmation_token|recovery_token)=/.test(location.hash);
const replace = key=>history.replaceState(null,'',location.pathname+'#'+key);
const statusText = (text,failed=true)=>{
  const node=document.getElementById('auth-message');
  if(!node) return;
  node.textContent=text;
  node.classList.toggle('auth-ok',!failed);
  node.hidden=!text;
};
async function signupCode(payload){
  const response=await fetch('/.netlify/functions/signup-code',{
    method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
    signal:AbortSignal.timeout(22000)
  });
  const result=await response.json().catch(()=>null);
  if(response.status!==200||result?.ok!==true){
    const retryAfter=Number(response.headers.get('Retry-After'));
    throw Object.assign(new Error('Signup request failed'),{
      status:response.status,code:result?.error,retryAfter:retryAfter>0?retryAfter:60
    });
  }
}
function clearRegistration(){
  clearTimeout(resendTimer);
  registration=null;
}
function updateResend(){
  clearTimeout(resendTimer);
  const button=document.getElementById('resend-code');
  if(!registration||!button)return;
  const left=Math.ceil((registration.resendAt-Date.now())/1000);
  button.disabled=pending||left>0;
  button.textContent=left>0?'Resend code in '+left+'s':'Resend code';
  if(left>0)resendTimer=setTimeout(updateResend,1000);
}
function signupError(error){
  const status=error.status;
  if(status===409){
    const email=registration?.email||document.getElementById('email').value;
    replace('login');
    show('login','You already have a Cove account. Log in or reset your password.');
    document.getElementById('email').value=email;
    return;
  }
  if(status===429){
    const wait=error.retryAfter;
    if(registration)registration.resendAt=Math.max(registration.resendAt,Date.now()+wait*1000);
    statusText('Too many requests. Please wait '+wait+' seconds before trying again.');
  }else if(status===422&&view==='verify'){
    statusText('That code is incorrect or has expired. Try again or request a new code.');
    const input=document.getElementById('signup-code');
    input.setAttribute('aria-invalid','true');
    input.select();
  }else if(status===400){
    statusText(view==='verify'?'Check your code and signup details, then try again.':'Check your email address and try again.');
  }else if(!navigator.onLine){
    statusText('You’re offline. Check your connection and try again.');
  }else{
    statusText('Signup is temporarily unavailable. Please try again in a few minutes.');
  }
}
const showPassword = (label,repeat=false)=>{
  const id=repeat?'repeat':'password';
  return `<div class="auth-label"><label for="${id}">${label}</label>${view==='login'?'<a href="#forgot">Forgot password?</a>':''}</div>
  <div class="auth-input">${svg('LockKeyhole',19)}<input type="password" name="${id}" id="${id}" autocomplete="${view==='login'?'current-password':'new-password'}" ${view!=='login'?'minlength="10"':''} required placeholder="${repeat?'Repeat your password':view==='login'?'Enter your password':'At least 10 characters'}">
    <button type="button" aria-label="Show ${repeat?'repeated ':''}password" aria-pressed="false" data-show="${id}">${svg('Eye',20)}</button></div>`;
};
function formBody(){
  if(view==='verify')return `<form id="auth-form" method="post">
    <label for="signup-code">Verification code</label>
    <div class="auth-input code-input">
      <input type="text" id="signup-code" name="code" autocomplete="one-time-code" inputmode="numeric" enterkeyhint="done" pattern="[0-9]{6}" maxlength="6" title="Enter all six digits" placeholder="••••••" required autofocus aria-describedby="auth-description code-hint auth-message">
    </div>
    <div id="code-hint">Your code expires in 10 minutes.</div>
    <div role="alert" id="auth-message" hidden></div>
    <button type="submit" class="primary">${title.verify[2]}</button>
    <div class="code-options">
      <button type="button" id="resend-code" disabled>Resend code</button>
      <button type="button" id="change-email">Change email</button>
    </div>
  </form>`;
  const password=view!=='forgot';
  return `<form id="auth-form" method="post">
    ${view==='signup'?`<label for="display-name">Display name</label>
    <div class="auth-input">${svg('UserRound',19)}<input id="display-name" name="display" autocomplete="nickname" maxlength="42" required placeholder="Your name or nickname"></div>`:''}
    ${view!=='reset'?`<label for="email">Email address</label>
      <div class="auth-input">${svg('Mail',19)}<input id="email" type="email" name="email" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="254" placeholder="you@example.com"></div>`:''}
    ${password?showPassword(view==='reset'?'New password':'Password'):''}
    ${view==='reset'?showPassword('Confirm password',true):''}
    <div role="alert" id="auth-message" hidden></div>
    <button type="submit" class="primary">${title[view][2]}</button>
  </form>`;
}
function show(next,message='',failed=true){
  if(next!=='verify')clearRegistration();
  view=next;
  const [heading,description,button]=title[next];
  document.body.classList.add('signed-out');
  document.title=(next==='login'?'Log in':next==='signup'?'Sign up':heading)+' · Cove Health';
  const note=next==='login'?'New to Cove? <a href="#signup">Sign up</a>':
    next==='signup'?'Already have an account? <a href="#login">Log in</a>':
    next==='reset'||next==='unavailable'?'<button type="button" data-logout>Log out</button>':
    next==='checking'?'':'<a href="#login">Back to login</a>';
  screen.innerHTML=`<div class="auth-layout">
    <div class="auth-art" aria-hidden="true">
      <div class="auth-brand"><img src="assets/cove.svg" width="42" height="42" alt="">Cove<span>Beta</span></div>
      <p>Your health plan,<br>all in one place.</p>
    </div>
    <section class="auth-pane" aria-label="Cove member access">
      <div class="auth-card">
        ${['verify','sent'].includes(next)?`<div class="auth-symbol">${svg('Mail',28)}</div>`:''}
        <h1>${heading}</h1>
        <p id="auth-description">${description}</p>
        ${button?formBody():next==='unavailable'?'<button class="primary" data-retry>Try again</button>':next==='checking'?'<div class="spinner" role="status" aria-label="Loading"></div>':''}
        <p class="auth-switch">${note}</p>
        <p class="beta-note">${svg('Info',17)}<span>Beta with sample coverage. Use fictional details for all claims.</span></p>
      </div>
    </section>
  </div>`;
  statusText(message,failed);
  window.scrollTo(0,0);
  if(next==='verify'){
    document.getElementById('code-recipient').textContent=registration.email;
    const input=document.getElementById('signup-code');
    const digits=text=>text.replace(/[^0-9]/g,'').slice(0,6);
    input.addEventListener('input',()=>{
      if(input.value!==digits(input.value))input.value=digits(input.value);
      input.removeAttribute('aria-invalid');
      statusText('');
    });
    input.addEventListener('paste',e=>{
      const value=digits(e.clipboardData?.getData('text')||'');
      if(value.length!==6)return;
      e.preventDefault();
      input.value=value;
      input.dispatchEvent(new Event('input'));
    });
    input.focus();
    updateResend();
  }else screen.focus({preventScroll:true});
}
function readableError(e){
  const status=e?.status||e?.cause?.status;
  if(status===429)return 'Too many requests. Please wait a few minutes and try again.';
  if(!navigator.onLine||status>=500||!status&&/fetch|network|connection|timeout/i.test(e?.message)) return 'Couldn’t connect to Cove. Check your connection and try again.';
  if(view==='login')return 'Check your email and password. If you just signed up, confirm your email first.';
  if(view==='reset')return 'Couldn’t update your password. Try a different password or request a new link.';
  return 'We couldn’t send a link right now. Please try again in a few minutes.';
}
async function submitRegistration(form,resending=false){
  const submit=form.querySelector('[type=submit]');
  const input=document.getElementById('signup-code');
  const resend=document.getElementById('resend-code');
  const edit=document.getElementById('change-email');
  if(resending&&registration.resendAt>Date.now())return;
  const oldLabel=submit.textContent;
  pending=true;
  submit.disabled=true;
  if(input){
    input.readOnly=true;
    edit.disabled=resend.disabled=true;
  }
  if(resending)resend.textContent='Sending…';
  else submit.textContent=registration?'Verifying…':'Sending code…';
  try{
    if(!registration){
      const fields=new FormData(form);
      const email=fields.get('email').trim();
      const name=fields.get('display').trim().replace(/\s+/g,' ');
      const password=fields.get('password');
      if(!name){statusText('Enter a name or nickname.');return}
      if(new TextEncoder().encode(password).length>72){statusText('Choose a shorter password, up to 72 bytes.');return}
      await signupCode({action:'send',email});
      if(getRoute()!=='signup')return;
      registration={email,name,password,resendAt:Date.now()+60000};
      show('verify');
    }else if(resending){
      await signupCode({action:'send',email:registration.email});
      if(!registration)return;
      registration.resendAt=Date.now()+60000;
      input.value='';
      input.removeAttribute('aria-invalid');
      statusText('A new code is on its way. Use the most recent code.',false);
    }else{
      const {email,name,password}=registration;
      await signupCode({action:'verify',email,name,password,code:input.value});
      clearRegistration();
      if(getRoute()!=='signup')return;
      show('checking');
      try{await enter(await login(email,password))}
      catch{
        replace('login');
        show('login','Your account is ready. Log in to continue.',false);
        document.getElementById('email').value=email;
      }
    }
  }catch(error){
    if(form.isConnected)signupError(error);
  }finally{
    pending=false;
    submit.disabled=false;
    submit.textContent=oldLabel;
    if(input){
      input.readOnly=false;
      edit.disabled=false;
      if(resending||input.hasAttribute('aria-invalid'))input.focus();
    }
    updateResend();
    if(['signup','verify'].includes(view)&&getRoute()!=='signup')route();
  }
}
async function onForm(event){
  const form=event.target;
  if(form.id!=='auth-form')return;
  event.preventDefault();
  if(pending)return;
  statusText('');
  if(view==='signup'||view==='verify')return submitRegistration(form);
  const fields=new FormData(form);
  const email=(fields.get('email')||'').trim();
  const pass=fields.get('password');
  if(view==='reset'&&pass!==fields.get('repeat')){statusText('Your passwords don’t match.');return}
  if(view==='reset'&&new TextEncoder().encode(pass).length>72){statusText('Choose a shorter password, up to 72 bytes.');return}
  const submit=form.querySelector('[type=submit]');
  const prior=submit.textContent;
  pending=true;
  submit.disabled=true;
  submit.textContent=({login:'Logging in…',forgot:'Sending link…',reset:'Updating password…'})[view];
  try{
    if(view==='forgot'){
      try{await requestPasswordRecovery(email)}catch(e){if(![400,404].includes(e.status||e.cause?.status))throw e}
      show('sent');
      return;
    }
    if(view==='reset'){
      await updateUser({password:pass});
      recovering=false;
      sessionStorage.removeItem('cove-recovery');
      await signOut('Your password has been updated. Log in with your new password.');
      return;
    }
    const account=await login(email,pass);
    await enter(account);
  }catch(e){
    if(form.isConnected)statusText(readableError(e));
  }finally{
    pending=false;
    submit.disabled=false; submit.textContent=prior;
  }
}
async function enter(account){
  current=account;
  ready=false;
  show('checking');
  if(!['home','coverage','claims','care'].includes(getRoute()))replace('home');
  try{
    await memberRender(account,true);
    if(current!==account)return;
    view='';
    ready=true;
    document.body.classList.remove('signed-out');
  }catch(e){
    if(e.status===401||e.status===403){await signOut('Please log in again.',true);return}
    show('unavailable');
  }
}
function scrub(){
  clearRegistration();
  current=null;
  ready=false;
  recovering=false;
  sessionStorage.removeItem('cove-recovery');
  clearMember();
  screen.replaceChildren();
  document.body.classList.add('signed-out');
}
async function signOut(message='You’re logged out.',failed=false){
  pending=true;
  scrub();replace('login');show('checking');
  try{await logout()}catch{
    // Discard an expired local session even if the logout endpoint is offline.
    try{localStorage.removeItem('gotrue.user')}catch{}
    for(const name of ['nf_jwt','nf_refresh'])document.cookie=name+'=; path=/; secure; SameSite=Lax; max-age=0';
    location.replace(location.pathname+'#login');
    location.reload();
    return;
  }
  pending=false;
  show('login',message,failed);
}
function route(){
  if(callback()){location.reload();return}
  if(recovering){replace('reset');show('reset');return}
  if(pending||!view&&!ready)return;
  if(ready){
    if(authViews.includes(getRoute()))replace('home');
    memberRender(current,false);
  }else if(!current)show(authViews.includes(getRoute())?getRoute():'login');
}
async function startAuth({render,clear,root,icon}){
  memberRender=render;clearMember=clear;screen=root;svg=icon;
  document.addEventListener('submit',onForm);
  screen.addEventListener('click',e=>{
    if(pending&&e.target.closest('a')){e.preventDefault();return}
    if(e.target.id==='resend-code'&&registration&&!pending){
      statusText('');
      submitRegistration(e.target.form,true);
      return;
    }
    if(e.target.id==='change-email'&&registration&&!pending){
      const {name,email}=registration;
      show('signup');
      document.getElementById('display-name').value=name;
      const field=document.getElementById('email');
      field.value=email;
      field.select();
      return;
    }
    if(e.target.closest('[data-logout]')){signOut();return}
    if(e.target.closest('[data-retry]')){location.reload();return}
    const control=e.target.closest('[data-show]');
    if(!control)return;
    const field=document.getElementById(control.dataset.show);
    const visible=field.type==='password';
    field.type=visible?'text':'password';
    control.setAttribute('aria-pressed',String(visible));
    control.setAttribute('aria-label',(visible?'Hide ':'Show ')+(field.id==='repeat'?'repeated ':'')+'password');
    control.innerHTML=svg(visible?'EyeOff':'Eye',20);
  });
  window.addEventListener('hashchange',route);
  window.addEventListener('pagehide',clearRegistration);
  window.addEventListener('pageshow',e=>{if(e.persisted){scrub();location.reload()}});
  pending=true;
  let user;
  try{
    if(callback()){
      const result=await handleAuthCallback();
      user=result?.user;
      if(result?.type==='recovery'&&user) sessionStorage.setItem('cove-recovery',user.id);
    }else{
      await refreshSession();
      user=await getUser();
    }
    if(user&&sessionStorage.getItem('cove-recovery')===user.id){
      recovering=true;current=user;replace('reset');show('reset');
    }else if(user)await enter(user);
    else show(authViews.includes(getRoute())?getRoute():'login');
  }catch{
    if(callback()){
      replace('login');show('login','That link is invalid or has expired. Log in or request a fresh password reset.');
    }else show('unavailable');
  }finally{pending=false}
  onAuthChange((event,user)=>{
    if(pending)return;
    if((event==='logout'&&current)||(event==='login'&&user?.id!==current?.id)){
      scrub();location.reload();
    }
  });
}
export { startAuth, signOut, refreshSession };
