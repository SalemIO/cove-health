import {admin, getIdentityConfig} from '@netlify/identity';

const response = (status,error,retry) => Response.json(
  error ? {error} : {ok:true},
  {status,headers:{'Cache-Control':'private, no-store','Netlify-CDN-Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',...(retry?{'Retry-After':String(retry)}:{})}}
);
const unavailable = () => response(503,'unavailable');
const invalid = () => response(400,'invalid_input');
const conflict = () => response(409,'account_exists');
const normalize = email => typeof email==='string'?email.trim().toLowerCase():'';

async function requestCode(payload,context) {
  const key=process.env.SIGNUP_SERVICE_KEY;
  if(!key || !getIdentityConfig()?.token) return unavailable();
  return fetch('https://cove-member-api.cove-health.workers.dev/signup-code',{
    method:'POST', redirect:'error', signal:AbortSignal.timeout(11000),
    headers:{'Content-Type':'application/json','X-Cove-Signup':key,'X-Cove-IP':context.ip||''},
    body: JSON.stringify(payload)
  });
}

// A beta tester may have started the old email-link flow without ever
// confirming. Only finish a pending email signup after proof of ownership.
// Existing confirmed accounts, invites and social logins are never modified.
async function createUser(params){
  try { return await admin.createUser(params); }
  catch(error){
    if(![409,422].includes(error.status))throw error;
    const config=getIdentityConfig();
    if(!config?.token)throw error;
    const endpoint=new URL(config.url.replace(/\/$/,'')+'/admin/users');
    endpoint.searchParams.set('filter',params.email);
    const result=await fetch(endpoint,{headers:{Authorization:'Bearer '+config.token},
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!result.ok)throw error;
    const matches=(await result.json()).users?.filter(item=>normalize(item.email)===params.email);
    if(matches?.length!==1)throw error;
    const current=await admin.getUser(matches[0].id);
    if(normalize(current.email)!==params.email || !current.confirmationSentAt ||
       current.confirmedAt || current.invitedAt || current.pendingEmail || current.roles?.length ||
       (current.provider && current.provider!=='email') || matches[0].last_sign_in_at)throw error;
    return admin.updateUser(current.id,{confirm:true,password:params.password,user_metadata:params.data.user_metadata});
  }
}

export function makeSignup({requestCode,createUser}){
  return async (req,context)=>{
    if(req.method!=='POST')return response(405,'method');
    if(req.headers.get('origin')!==new URL(req.url).origin)return response(403,'origin');
    if(req.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return invalid();
    if(Number(req.headers.get('content-length'))>2048)return invalid();
    let input;
    try {
      const bytes=await req.arrayBuffer();
      if(bytes.byteLength>2048)return invalid();
      input=JSON.parse(new TextDecoder().decode(bytes));
    }catch{return invalid()}
    const email=normalize(input?.email);
    if(email.length>254 || !/^[^\s@,<>;]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email))return invalid();
    const {action,code,name,password}=input;
    if(!['send','verify'].includes(action))return invalid();
    const verify=action==='verify';
    if(verify && (typeof code!=='string'||!/^[0-9]{6}$/.test(code)||
      typeof name!=='string'||!name.trim()||name.length>42||/[\u0000-\u001f\u007f]/.test(name)||
      typeof password!=='string'||password.length<10||new TextEncoder().encode(password).length>72))return invalid();

    try{
      const result=await requestCode(verify?{action,email,code}:{action,email},context);
      if(result.status===429){
        const delay=Number(result.headers.get('retry-after'));
        return response(429,'rate_limited',Number.isInteger(delay)&&delay>0?delay:60);
      }
      if(verify&&result.status===422)return response(422,'invalid_code');
      if(result.status===400)return invalid();
      if(result.status!==200 || (await result.json()).ok!==true)return unavailable();
      if(!verify)return response(200);

      // The server chooses all user metadata. No client-supplied roles or IDs.
      const account=await createUser({email,password,data:{user_metadata:{full_name:name.trim().replace(/\s+/g,' ')}}});
      if(!account?.id||normalize(account.email)!==email||!account.confirmedAt)return unavailable();
      return response(200);
    }catch(error){
      if(verify && [409,422].includes(error?.status))return conflict();
      return unavailable();
    }
  };
}

export default makeSignup({requestCode,createUser});
