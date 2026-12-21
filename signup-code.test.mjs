import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSignup} from './signup-code.mjs';

const origin = 'https://covehealth.netlify.app';
const email = 'case@example.test';
const form = {action:'verify',email,code:'012345',name:'Case',password:'local-only-password'};
const post = (payload,source=origin) => new Request(origin+'/.netlify/functions/signup-code',{
  method:'POST',headers:{origin:source,'content-type':'application/json'},body:JSON.stringify(payload)
});
const valid = async () => Response.json({ok:true});
const record = async () => ({id:'local',email,confirmedAt:'2026-12-20T10:00:00Z'});

test('mail provider receives no password or profile and the response contains no code',async()=>{
  const requests=[];
  const accounts=[];
  const run=makeSignup({
    requestCode:async input=>{requests.push(input);return Response.json({ok:true,code:'012345'})},
    createUser:async input=>{accounts.push(input);return record()}
  });
  const send=await run(post({...form,action:'send'}),{});
  assert.deepEqual(await send.json(),{ok:true});
  assert.match(send.headers.get('cache-control'),/no-store/);
  assert.equal(accounts.length,0);
  const result=await run(post({...form,role:'admin',data:{app_metadata:{roles:['admin']}}}),{});
  assert.deepEqual(await result.json(),{ok:true});
  assert.deepEqual(requests,[{action:'send',email},{action:'verify',email,code:'012345'}]);
  assert.deepEqual(accounts,[{email,password:form.password,data:{user_metadata:{full_name:'Case'}}}]);
});

test('a blocked, invalid or unavailable verification cannot create an account',async()=>{
  let created=0;
  for (const status of [400,422,429,500,503]){
    const run=makeSignup({
      requestCode:async()=>Response.json({error:'blocked'},{status,headers:{'Retry-After':'62'}}),
      createUser:async()=>{created++;return record()}
    });
    const result=await run(post(form),{});
    assert.equal(result.status,status===500?503:status);
    if(status===429)assert.equal(result.headers.get('retry-after'),'62');
  }
  assert.equal(created,0);
});

test('rejects cross-site submissions, incomplete codes and weak registration input',async()=>{
  let called=0;
  const run=makeSignup({requestCode:async()=>{called++;return valid()},createUser:record});
  assert.equal((await run(post(form,'https://other.test'),{})).status,403);
  for(const fields of [{code:'1234'},{code:123456},{email:'not-an-address'},{password:'short'},{name:'   '},{name:'a'.repeat(47)}]){
    assert.equal((await run(post({...form,...fields}),{})).status,400);
  }
  assert.equal(called,0);
});

test('duplicate account errors and missing confirmation never return signup success',async()=>{
  const duplicate=makeSignup({requestCode:valid,createUser:async()=>{throw Object.assign(Error('taken'),{status:422})}});
  assert.equal((await duplicate(post(form),{})).status,409);
  const pending=makeSignup({requestCode:valid,createUser:async()=>({id:'abc',email})});
  assert.equal((await pending(post(form),{})).status,503);
});
