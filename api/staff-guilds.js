module.exports = async function handler(req,res){
 res.setHeader("Cache-Control","no-store");
 res.setHeader("Content-Type","application/json; charset=utf-8");
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Método no permitido."});}
 const url=process.env.SUPABASE_URL,anon=process.env.SUPABASE_ANON_KEY,bot=process.env.DISCORD_BOT_TOKEN;
 if(!url||!anon||!bot)return res.status(503).json({error:"Faltan SUPABASE_URL, SUPABASE_ANON_KEY o DISCORD_BOT_TOKEN en Vercel."});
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
  const base=url.replace(/\/$/,"")+"/rest/v1/servers";
  const published=await fetch(base+"?select=guild_id,guild_name,icon_hash,category,created_at&status=eq.published&order=created_at.desc&limit=1000",{headers:{apikey:anon,Authorization:"Bearer "+anon}});
  if(!published.ok)throw new Error("Supabase no pudo consultar los servidores publicados.");
  const rows=await published.json();
  const guilds=await Promise.all(rows.map(async row=>{
   let memberCount=null;
   try{
    const response=await fetch("https://discord.com/api/v10/guilds/"+encodeURIComponent(row.guild_id)+"?with_counts=true",{headers:{Authorization:"Bot "+bot}});
    if(response.ok){const guild=await response.json();if(Number.isFinite(Number(guild.approximate_member_count)))memberCount=Number(guild.approximate_member_count);}
   }catch{}
   return {...row,member_count:memberCount,icon_url:row.icon_hash?"https://cdn.discordapp.com/icons/"+row.guild_id+"/"+row.icon_hash+".png?size=128":null};
  }));
  return res.status(200).json({total:guilds.length,guilds});
 }catch(error){return res.status(500).json({error:error.message||"Error interno al cargar los servidores."});}
};
