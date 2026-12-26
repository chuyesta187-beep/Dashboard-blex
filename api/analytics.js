module.exports = async function handler(req,res){
 res.setHeader("Cache-Control","no-store");
 res.setHeader("Content-Type","application/json; charset=utf-8");
 const url=process.env.SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY, bot=process.env.DISCORD_BOT_TOKEN;
 if(!url||!key)return res.status(503).json({error:"Falta SUPABASE_SERVICE_ROLE_KEY en Vercel."});
 const base=url.replace(/\/$/,"")+"/rest/v1/bottz_analytics";
 const headers={apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"return=minimal"};
 try{
  if(req.method==="POST"){
   const body=req.body||{},source=["website","bot","profile","server"].includes(body.source)?body.source:"website";
   const path=String(body.path||"/").slice(0,160);
   const country=String(req.headers["cf-ipcountry"]||"").toUpperCase().slice(0,2);
   const city=String(req.headers["cf-ipcity"]||"").slice(0,80);
   const r=await fetch(base,{method:"POST",headers,body:JSON.stringify({source,path,country:country==="XX"||country==="T1"?"":country,city:city||null})});
   if(!r.ok)throw new Error("No se pudo guardar la visita.");
   return res.status(200).json({ok:true});
  }
  if(req.method!=="GET"){res.setHeader("Allow","GET, POST");return res.status(405).json({error:"Método no permitido."});}
  if(!bot)return res.status(503).json({error:"Falta DISCORD_BOT_TOKEN."});
  const bearer=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
  if(!bearer)return res.status(401).json({error:"Sesión requerida."});
  const meR=await fetch("https://discord.com/api/v10/users/@me",{headers:{Authorization:"Bearer "+bearer}});
  if(!meR.ok)return res.status(401).json({error:"Sesión de Discord no válida."});
  const me=await meR.json();
  const staff=[{guild:"1585537848503832600",role:"1585561020431339590"},{guild:"1585938662984781838",role:"1585940692633657434"}];
  const checks=await Promise.all(staff.map(async x=>{const r=await fetch("https://discord.com/api/v10/guilds/"+x.guild+"/members/"+me.id,{headers:{Authorization:"Bot "+bot}});if(!r.ok)return false;const m=await r.json();return Array.isArray(m.roles)&&m.roles.includes(x.role);}));
  if(!checks.some(Boolean))return res.status(403).json({error:"No tienes acceso al panel Staff."});
  const since=new Date();since.setDate(since.getDate()-30);since.setHours(0,0,0,0);
  const q=base+"?select=created_at,source,country,city,path&created_at=gte."+encodeURIComponent(since.toISOString())+"&order=created_at.desc&limit=10000";
  const [dataR,totalR]=await Promise.all([fetch(q,{headers:{apikey:key,Authorization:"Bearer "+key}}),fetch(base+"?select=id",{method:"HEAD",headers:{apikey:key,Authorization:"Bearer "+key,Prefer:"count=exact"}})]);
  if(!dataR.ok||!totalR.ok)throw new Error("No se pudieron consultar las analíticas.");
  const rows=await dataR.json(),allTime=Number((totalR.headers.get("content-range")||"*/0").split("/").pop())||0,now=new Date(),start=(days)=>{const d=new Date(now);d.setDate(d.getDate()-days);d.setHours(0,0,0,0);return d;};
  const count=arr=>arr.length,group=(arr,fn)=>{const m={};arr.forEach(x=>{const k=fn(x)||"Desconocido";m[k]=(m[k]||0)+1;});return Object.entries(m).sort((a,b)=>b[1]-a[1]).map(([name,views])=>({name,views}));};
  const today=rows.filter(x=>new Date(x.created_at)>=start(0)),week=rows.filter(x=>new Date(x.created_at)>=start(6)),month=rows;
  const daily=Array.from({length:7},(_,i)=>{const d=start(6-i),key=d.toISOString().slice(0,10);return {date:key,views:rows.filter(x=>x.created_at.slice(0,10)===key).length};});
  const priorWeek=rows.filter(x=>{const t=new Date(x.created_at);return t>=start(13)&&t<start(6);});
  return res.status(200).json({updatedAt:new Date().toISOString(),today:count(today),week:count(week),month:count(month),allTime,previousWeek:count(priorWeek),daily,sources:group(month,x=>x.source),countries:group(month,x=>x.country).slice(0,12),cities:group(month,x=>x.city).slice(0,10)});
 }catch(e){return res.status(500).json({error:e.message||"Error interno de analíticas."});}
};