import core from './api-core.cjs';
export default async (request, context) => {
  if (request.method !== 'POST') return Response.json({error:'POST required.'},{status:405,headers:{'Cache-Control':'no-store'}});
  const length=Number(request.headers.get('content-length')||0);
  if(length>1_000_000) return Response.json({error:'Request too large.'},{status:413});
  const body=await request.text();
  if(body.length>1_000_000) return Response.json({error:'Request too large.'},{status:413});
  const result=await core.handler({httpMethod:request.method,body,headers:Object.fromEntries(request.headers),ip:context?.ip||'unknown'});
  return new Response(result.body,{status:result.statusCode,headers:result.headers});
};
