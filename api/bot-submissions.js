const BOT_REVIEW_URL = "http://23.230.3.250:9076/submit";
function json(res,status,body){res.setHeader("Cache-Control","no-store, max-age=0");res.setHeader("Content-Type","application/json; charset=utf-8");return res.status(status).json(body);}
async function readUser(req,url,anon){const h=req.headers.authorization||"";const token=h.startsWith("Bearer ")?h.slice(7):"";if(!token)return null;const r=await fetch(url.replace(/\/$/,"")+"/auth/v1/user",{headers:{apikey:anon,Authorization:"Bearer "+token},signal:AbortSignal.timeout(10000)});return r.ok?r.json():null;}
function discordIdentity(user){const identity=Array.isArray(user.identities)?user.identities.find(x=>x.provider==="discord"):null;const d=identity?.identity_data||{};const id=user.user_metadata?.provider_id||user.user_metadata?.discord_id||user.user_metadata?.sub||d.provider_id||d.sub||d.id||identity?.id;return /^\d{17,20}$/.test(String(id||""))?String(id):null;}
module.exports=async function handler(req,res){
 const url=process.env.SUPABASE_URL,anon=process.env.SUPABASE_ANON_KEY,service=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!anon||!service)return json(res,503,{error:"Falta configurar Supabase en Vercel."});
 if(req.method==="GET"&&String(req.query?.public||"")==="1"){
  const r=await fetch(url.replace(/\/$/,"")+"/rest/v1/bot_submissions?select=id,bot_id,bot_name,avatar_url,short_description,categories,tags,invite_url,website_url,support_url&status=eq.approved&order=published_at.desc",{headers:{apikey:anon,Authorization:"Bearer "+anon}});
  const rows=await r.json().catch(()=>[]);if(!r.ok)return json(res,502,{error:"No se pudieron cargar los bots publicados."});return json(res,200,{bots:rows});
 }
 if(req.method==="GET"){
  const user=await readUser(req,url,anon).catch(()=>null);if(!user)return json(res,401,{error:"Inicia sesión con Discord para consultar tus bots."});
  const r=await fetch(url.replace(/\/$/,"")+"/rest/v1/bot_submissions?select=id,bot_id,bot_name,avatar_url,short_description,categories,status,created_at,updated_at&owner_user_id=eq."+encodeURIComponent(user.id)+"&order=created_at.desc",{headers:{apikey:service,Authorization:"Bearer "+service}});
  const rows=await r.json().catch(()=>[]);if(!r.ok)return json(res,502,{error:"No se pudieron consultar tus publicaciones."});return json(res,200,{submissions:rows});
 }
 if(req.method!=="POST"){res.setHeader("Allow","GET, POST");return json(res,405,{error:"Método no permitido."});}
 const user=await readUser(req,url,anon).catch(()=>null);if(!user)return json(res,401,{error:"Tu sesión de Bottz caducó. Inicia sesión otra vez."});
 const ownerDiscordId=discordIdentity(user);if(!ownerDiscordId)return json(res,403,{error:"No se pudo identificar tu cuenta de Discord vinculada."});
 const b=req.body||{},botId=String(b.botId||"").trim(),providerToken=typeof b.providerToken==="string"?b.providerToken.trim():"";
 if(!/^\d{17,20}$/.test(botId)||!providerToken)return json(res,400,{error:"Falta el bot verificado o el permiso de Discord."});
 try{
  const meR=await fetch("https://discord.com/api/v10/users/@me",{headers:{Authorization:"Bearer "+providerToken},signal:AbortSignal.timeout(10000)}),me=await meR.json().catch(()=>({}));
  if(!meR.ok||String(me.id)!==ownerDiscordId)return json(res,403,{error:"La cuenta de Discord no coincide con tu sesión de Bottz."});
  const ownR=await fetch("https://discord.com/api/v10/applications/"+encodeURIComponent(botId)+"/entitlements?limit=1",{headers:{Authorization:"Bearer "+providerToken,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
  if([401,403,404].includes(ownR.status))return json(res,403,{error:"Discord no confirmó que tu cuenta tenga acceso a administrar esta aplicación."});
  if(!ownR.ok)return json(res,502,{error:"Discord no pudo volver a comprobar la propiedad del bot."});
  const clean={owner_user_id:user.id,owner_discord_id:ownerDiscordId,bot_id:botId,bot_name:String(b.botName||"Bot de Discord").slice(0,100),avatar_url:typeof b.avatarUrl==="string"?b.avatarUrl.slice(0,500):null,short_description:String(b.shortDescription||"").trim().slice(0,150),long_description:String(b.longDescription||"").trim().slice(0,8192),categories:Array.isArray(b.categories)?b.categories.slice(0,12).map(x=>String(x).slice(0,50)):[],commands:Array.isArray(b.commands)?b.commands.slice(0,25):[],permissions:Array.isArray(b.permissions)?b.permissions.slice(0,20):[],tags:Array.isArray(b.tags)?b.tags.slice(0,5).map(x=>String(x).slice(0,32)):[],invite_url:String(b.inviteUrl||"").slice(0,1000),website_url:String(b.websiteUrl||"").slice(0,1000)||null,support_url:String(b.supportUrl||"").slice(0,1000)||null,github_url:String(b.githubUrl||"").slice(0,300)||null,other_links:String(b.otherLinks||"").slice(0,1000)||null,reviewer_note:String(b.reviewerNote||"").slice(0,1000)||null,status:"pending"};
  if(clean.short_description.length<1||clean.long_description.length<100||!clean.categories.length||!clean.commands.length||!/^https:\/\/discord\.com\/oauth2\/authorize/i.test(clean.invite_url))return json(res,400,{error:"Completa la descripción, categorías, comandos y un enlace OAuth2 válido."});
  if(clean.commands.some(x=>!x||!String(x.name||"").trim()||!String(x.description||"").trim()))return json(res,400,{error:"Cada comando necesita nombre y descripción."});
  if(clean.permissions.some(x=>!x||!String(x.name||"").trim()||!String(x.reason||"").trim()))return json(res,400,{error:"Explica para qué necesita cada permiso seleccionado."});
  const base=url.replace(/\/$/,""),insert=await fetch(base+"/rest/v1/bot_submissions",{method:"POST",headers:{apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify(clean),signal:AbortSignal.timeout(12000)}),rows=await insert.json().catch(()=>[]);
  if(!insert.ok||!rows[0]){console.error("bot-submissions insert:",rows);return json(res,502,{error:"No se pudo guardar la solicitud. Comprueba que la tabla bot_submissions esté creada en Supabase."});}
  const submission=rows[0],key=process.env.BOT_REVIEW_API_KEY;
  if(!key){await fetch(base+"/rest/v1/bot_submissions?id=eq."+encodeURIComponent(submission.id),{method:"DELETE",headers:{apikey:service,Authorization:"Bearer "+service}}).catch(()=>{});return json(res,503,{error:"Falta configurar BOT_REVIEW_API_KEY en Vercel."});}
  let review;try{review=await fetch(BOT_REVIEW_URL,{method:"POST",headers:{"Content-Type":"application/json","x-api-key":key},body:JSON.stringify({...clean,submissionId:submission.id}),signal:AbortSignal.timeout(12000)});}catch(_){review=null;}
  if(!review||!review.ok){await fetch(base+"/rest/v1/bot_submissions?id=eq."+encodeURIComponent(submission.id),{method:"DELETE",headers:{apikey:service,Authorization:"Bearer "+service}}).catch(()=>{});return json(res,502,{error:"No se pudo entregar la solicitud al equipo de revisión. Comprueba que el bot esté conectado y escuchando en el puerto 9076."});}
  return json(res,201,{success:true,id:submission.id,status:"pending",message:"Tu bot fue enviado al equipo de revisión."});
 }catch(e){console.error("bot-submissions:",e);return json(res,502,{error:"No se pudo completar el envío del bot. Inténtalo de nuevo."});}
};