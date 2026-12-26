module.exports = async function handler(req,res){
 res.setHeader("Cache-Control","no-store");
 res.setHeader("Content-Type","application/json; charset=utf-8");
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Método no permitido."});}
 const url=process.env.SUPABASE_URL,service=process.env.SUPABASE_SERVICE_ROLE_KEY,bot=process.env.DISCORD_BOT_TOKEN;
 if(!url||!service||!bot)return res.status(503).json({error:"Falta configurar SUPABASE_SERVICE_ROLE_KEY o DISCORD_BOT_TOKEN en Vercel."});
 const bearer=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
 if(!bearer)return res.status(401).json({error:"Sesión requerida."});
 try{
  const meResponse=await fetch("https://discord.com/api/v10/users/@me",{headers:{Authorization:"Bearer "+bearer}});
  if(!meResponse.ok)return res.status(401).json({error:"Sesión de Discord no válida."});
  const me=await meResponse.json();
  const staff=[{guild:"1585537848503832600",role:"1585561020431339590"},{guild:"1585938662984781838",role:"1585940692633657434"}];
  const checks=await Promise.all(staff.map(async item=>{
   const response=await fetch("https://discord.com/api/v10/guilds/"+item.guild+"/members/"+me.id,{headers:{Authorization:"Bot "+bot}});
   if(!response.ok)return false;
   const member=await response.json();
   return Array.isArray(member.roles)&&member.roles.includes(item.role);
  }));
  if(!checks.some(Boolean))return res.status(403).json({error:"No tienes acceso al panel Staff."});
  const base=url.replace(/\/$/,"")+"/auth/v1/admin/users";
  const all=[];
  for(let page=1;page<=100;page++){
   const response=await fetch(base+"?page="+page+"&per_page=1000",{headers:{apikey:service,Authorization:"Bearer "+service}});
   if(!response.ok){const detail=await response.text().catch(()=>"");let message="";try{const parsed=JSON.parse(detail);const candidate=parsed.msg??parsed.message??parsed.error_description??parsed.error??parsed;message=typeof candidate==="string"?candidate:JSON.stringify(candidate);}catch{}throw new Error("Supabase Auth respondió HTTP "+response.status+(message?": "+message:". Revisa SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en Vercel."));}
   const payload=await response.json(),batch=Array.isArray(payload)?payload:(payload.users||[]);
   all.push(...batch);
   if(batch.length<1000)break;
   if(page===100)throw new Error("Hay demasiadas cuentas para completar la consulta.");
  }
  const users=all.map(user=>{
   const metadata=user.user_metadata||{},app=user.app_metadata||{};
   const discord=user.identities?.find(identity=>identity.provider==="discord")?.identity_data||{};
   const username=discord.global_name||discord.username||metadata.global_name||metadata.username||metadata.user_name||metadata.full_name||"Unknown";
   const discordId=discord.sub||discord.id||metadata.provider_id||metadata.sub||null;
   const avatarHash=discord.avatar||metadata.avatar||null;
   const avatarUrl=discordId&&avatarHash?"https://cdn.discordapp.com/avatars/"+discordId+"/"+avatarHash+".png?size=96":(metadata.avatar_url||metadata.picture||null);
   return {id:user.id,username,discord_id:discordId,avatar_url:avatarUrl,plan:app.plan||metadata.plan||"Unknown Plan",created_at:user.created_at||null,last_sign_in_at:user.last_sign_in_at||null};
  }).sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0));
  return res.status(200).json({total:users.length,users});
 }catch(error){return res.status(500).json({error:error.message||"Error interno al consultar usuarios."});}
};
