module.exports=async function handler(req,res){
 res.setHeader("Cache-Control","no-store, max-age=0");res.setHeader("Content-Type","application/json; charset=utf-8");
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Método no permitido."});}
 const expected=process.env.BOT_REVIEW_API_KEY||"",supplied=String(req.headers["x-api-key"]||"");
 const crypto=require("node:crypto");if(!expected||supplied.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))return res.status(401).json({error:"No autorizado."});
 const url=process.env.SUPABASE_URL,service=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!service)return res.status(503).json({error:"Falta la configuración administrativa de Supabase."});
 const b=req.body||{},id=String(b.submissionId||""),status=String(b.status||""),reason=String(b.reason||"").trim().slice(0,1000);
 if(!/^[0-9a-f-]{36}$/i.test(id)||!["in_test","approved","rejected"].includes(status))return res.status(400).json({error:"Decisión inválida."});
 if(status==="rejected"&&reason.length<3)return res.status(400).json({error:"Debes indicar el motivo del rechazo."});
 try{
  const base=url.replace(/\/$/,""),r=await fetch(base+"/rest/v1/bot_submissions?id=eq."+encodeURIComponent(id)+"&select=id,owner_discord_id,bot_id,bot_name,avatar_url,short_description,long_description,categories,commands,permissions,tags,invite_url,website_url,support_url,github_url,other_links",{method:"PATCH",headers:{apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({status,review_reason:status==="rejected"?reason:null,reviewed_by:String(b.reviewerId||"").slice(0,32),updated_at:new Date().toISOString(),...(status==="approved"?{published_at:new Date().toISOString()}:{})})});
  const rows=await r.json().catch(()=>[]);if(!r.ok||!rows[0])return res.status(404).json({error:"No se encontró la solicitud."});
  return res.status(200).json({success:true,submission:rows[0]});
 }catch(e){console.error("bot-review-decision:",e);return res.status(502).json({error:"No se pudo guardar la decisión."});}
};