// Netlify Function. Only forward this site's session to the Cove Worker.
const origin = 'https://cove-member-api.cove-health.workers.dev';
const privateHeaders = {
  'Cache-Control':'private, no-store',
  'Netlify-CDN-Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff'
};
function reject(status,error) {
  return Response.json({error},{status,headers:privateHeaders});
}
export default async function handle(req, context) {
  const url = new URL(req.url);
  const id = url.searchParams.get('receipt');
  if(id !== null && !/^\d{5}$/.test(id)) return reject(400,'receipt');
  if(req.method!=='GET' && (id!==null || req.method!=='PUT')) return reject(405,'method');
  if((req.method==='PUT'||req.headers.has('Origin')) && req.headers.get('Origin')!==url.origin) {
    return reject(403,'origin');
  }
  const jwt = context.cookies.get('nf_jwt');
  if(!jwt) return reject(401,'login_required');
  const account = req.headers.get('X-Cove-User');
  if(!account) return reject(403,'account_changed');
  // The Worker validates the token against this site's Netlify Identity service.
  const headers = {'Authorization':'Bearer '+jwt, 'X-Cove-User':account};
  let body;
  if(req.method==='PUT'){
    if(req.headers.get('content-type')!=='application/json')return reject(415,'type');
    if(Number(req.headers.get('Content-Length'))>32768) return reject(413,'limit');
    body = await req.arrayBuffer();
    if(body.byteLength>32768)return reject(413,'limit');
    headers['Content-Type']='application/json';
    headers['If-Match']=req.headers.get('If-Match')||'';
  }
  try{
    const upstream=await fetch(origin+(id?'/receipts/'+id:'/activity'),{
      method:req.method,headers,body,redirect:'error',signal:AbortSignal.timeout(15000)
    });
    if(!upstream.ok) return reject(upstream.status,'activity_error');
    const out=new Headers(privateHeaders);
    for(const key of ['Content-Type','Content-Disposition','X-Cove-Version','ETag']){
      if(upstream.headers.has(key))out.set(key,upstream.headers.get(key));
    }
    return new Response(upstream.body,{headers:out});
  }catch{
    return reject(503,'unavailable');
  }
}
