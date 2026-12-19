const PAYPAL_BASE=process.env.PAYPAL_MODE==="live"?"https://api-m.paypal.com":"https://api-m.sandbox.paypal.com";
const PRODUCTS={
 halo_access:{reference:"halo_access",name:"Acceso anticipado a Haloia",price:"3.00"},
 premium:{reference:"halo_badge_premium",name:"Plan Plus de Haloia con insignia Premium",price:"10.00"},
 verified:{reference:"halo_badge_verified",name:"Insignia Verified de Haloia",price:"10.00"},
 donor:{reference:"halo_badge_donor",name:"Insignia Donor de Haloia",price:"2.00"},
 donation:{reference:"halo_badge_donor",name:"Donación a Haloia e insignia Donor",dynamic:true},
 gifter:{reference:"halo_badge_gifter",name:"Insignia Gifter de Haloia",price:"3.99"},
 image_host:{reference:"halo_badge_image_host",name:"Insignia Image Host de Haloia",price:"4.99"},
 image_host_access:{reference:"halo_image_host_access",name:"Acceso a Imágenes Host de Haloia",price:"6.00"},
 domain_legend:{reference:"halo_badge_domain_legend",name:"Insignia Domain Legend de Haloia",price:"9.99"},
 custom_badge:{reference:"halo_custom_badge",name:"Insignia personalizada de Haloia",price:"10.00"}
};
async function getAccessToken(){const id=process.env.PAYPAL_CLIENT_ID,secret=process.env.PAYPAL_CLIENT_SECRET;if(!id||!secret)throw new Error("Falta configurar PayPal en Vercel.");const auth=Buffer.from(id+":"+secret).toString("base64");const r=await fetch(PAYPAL_BASE+"/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+auth,"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});const d=await r.json();if(!r.ok||!d.access_token){console.error("PayPal OAuth:",r.status,JSON.stringify(d));throw new Error("PayPal no pudo autenticar la aplicación. Comprueba las credenciales y el entorno configurado.");}return d.access_token;}
async function verifiedEmail(req){
 const raw=(req.headers.cookie||"").split(";").map(v=>v.trim()).find(v=>v.startsWith("halo_access="));
 if(raw&&process.env.CODE_SECRET){
  try{
   const token=decodeURIComponent(raw.slice(12)),parts=token.split(".");
   if(parts.length===2){
    const [payload,sig]=parts,crypto=require("node:crypto");
    const expected=crypto.createHmac("sha256",process.env.CODE_SECRET).update(payload).digest("base64url");
    const a=Buffer.from(sig),b=Buffer.from(expected);
    if(a.length===b.length&&crypto.timingSafeEqual(a,b)){
     const data=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
     if(typeof data.email==="string"&&Number.isFinite(data.exp)&&Date.now()<data.exp)return data.email;
    }
   }
  }catch(_){}
 }
 const bearer=String(req.headers.authorization||"").match(/^Bearer\s+(.+)$/i);
 if(bearer&&process.env.SUPABASE_URL&&process.env.SUPABASE_ANON_KEY){
  try{
   const r=await fetch(process.env.SUPABASE_URL.replace(/\/$/,"")+"/auth/v1/user",{headers:{apikey:process.env.SUPABASE_ANON_KEY,Authorization:"Bearer "+bearer[1]}});
   if(r.ok){const user=await r.json();if(typeof user.email==="string")return user.email;}
  }catch(_){}
 }
 return null;
}
module.exports=async function(req,res){res.setHeader("Cache-Control","no-store");if(req.method!=="POST")return res.status(405).json({error:"Método no permitido."});const email=await verifiedEmail(req);if(!email)return res.status(401).json({error:"Verifica tu correo antes de comprar."});const key=req.body&&req.body.product||"halo_access",product=PRODUCTS[key];if(!product)return res.status(400).json({error:"Producto no válido."});let amount=product.price;if(key==="donation"){const raw=Number(req.body&&req.body.amount);if(!Number.isInteger(raw)||raw<3||raw>999999)return res.status(400).json({error:"La donación debe ser de al menos 3 USD y por encima del límite permitido por PayPal."});amount=raw.toFixed(2);}const official=String(process.env.GMAIL_USER||"").trim().toLowerCase();if(key==="halo_access"&&official&&email.trim().toLowerCase()===official)return res.status(200).json({officialAccess:true,message:"Tu acceso oficial está activo. No necesitas pagar."});try{const token=await getAccessToken(),badge=key!=="halo_access",origin="https://www.haloia.lol";const r=await fetch(PAYPAL_BASE+"/v2/checkout/orders",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({intent:"CAPTURE",purchase_units:[{reference_id:product.reference,description:product.name,amount:{currency_code:"USD",value:amount}}],payment_source:{paypal:{experience_context:{brand_name:"Haloia",user_action:"PAY_NOW",return_url:badge?origin+"/?paypal=badge_success&product="+encodeURIComponent(key)+(key==="donation"?"&amount="+encodeURIComponent(amount):""):origin+"/?paypal=success",cancel_url:origin+"/?paypal=cancel"}}}})});const data=await r.json().catch(()=>({}));if(!r.ok){console.error("PayPal create order:",r.status,JSON.stringify(data));return res.status(502).json({error:"PayPal no pudo crear la orden. Revisa la configuración de Checkout."});}const links=Array.isArray(data.links)?data.links:[],link=links.find(x=>x&&["payer-action","approve","approval_url"].includes(String(x.rel||"").toLowerCase())&&typeof x.href==="string"&&/^https:\/\//i.test(x.href));const approvalUrl=link?link.href:(typeof data.id==="string"&&/^[A-Z0-9-]+$/i.test(data.id)?(process.env.PAYPAL_MODE==="live"?"https://www.paypal.com/checkoutnow?token=":"https://www.sandbox.paypal.com/checkoutnow?token=")+encodeURIComponent(data.id):null);if(!approvalUrl){console.error("PayPal missing approval link:",JSON.stringify({id:data.id,status:data.status,links:links.map(x=>({rel:x&&x.rel,href:!!(x&&x.href)}))}));return res.status(502).json({error:"PayPal no devolvió un enlace de pago válido. Revisa la configuración de Checkout."});}return res.status(200).json({approvalUrl,orderId:data.id});}catch(e){console.error("PayPal create:",e.message);return res.status(503).json({error:e.message||"El pago no está disponible."});}};
