import { tokenRecord,isSuppressed,recordOptout } from '../lib/cdl-marketing-optout.mjs';
function page(status,body){
 return new Response('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preferencias · ConDineroLibre</title><style>body{font:16px/1.6 system-ui;color:#222;max-width:560px;margin:50px auto;padding:0 20px}button{background:#236e40;color:white;border:0;padding:12px 18px;font:inherit;border-radius:6px;cursor:pointer}textarea{width:100%;min-height:90px;font:inherit;box-sizing:border-box}small{color:#555}</style><main><h1>ConDineroLibre</h1>'+body+'</main></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'X-Robots-Tag':'noindex, nofollow'}});
}
const missing=()=>page(404,'<p>El enlace no es válido. Puedes solicitar la baja escribiendo a info@condinerolibre.com.</p>');
function success(token,thanks=false){
 return page(200,'<h2>Tu baja se ha completado correctamente</h2><p>Lamentamos que te vayas. No volverás a recibir comunicaciones comerciales de CDL.</p>'+(thanks?'<p>Gracias por compartir tu opinión.</p>':'<p>Si deseas ayudarnos a mejorar, ¿podrías indicarnos por qué has decidido dejar de recibir nuestras comunicaciones?</p><form method="post" action="?token='+token+'"><input type="hidden" name="action" value="feedback"><label for="reason">Motivo (opcional)</label><textarea id="reason" name="reason" maxlength="300"></textarea><p><button type="submit">Enviar opinión</button></p><small>La baja ya está confirmada; no tienes que responder.</small></form>'));
}
export default async function(request){
 const token=new URL(request.url).searchParams.get('token');
 if(!['GET','POST'].includes(request.method))return page(405,'<p>Método no permitido.</p>');
 try{
  const associated=await tokenRecord(token);if(!associated)return missing();
  const recipient=associated.recipient;
  if(request.method==='GET'){
   if(await isSuppressed(recipient))return success(token);
   return page(200,'<h2>Dejar de recibir comunicaciones</h2><p>Tu cuenta de CDL y tus servicios no se verán afectados.</p><form method="post" action="?token='+token+'"><input type="hidden" name="action" value="unsubscribe"><button type="submit">Darme de baja</button></form>');
  }
  if(Number(request.headers.get('content-length')||0)>4096)return page(413,'<p>Solicitud demasiado grande.</p>');
  const raw=await request.text();if(raw.length>4096)return page(413,'<p>Solicitud demasiado grande.</p>');
  const data=new URLSearchParams(raw);
  if(data.get('action')==='feedback'){
   if(!await isSuppressed(recipient))return page(409,'<p>Confirma tu baja primero.</p>');
   await recordOptout(recipient,data.get('reason')||'');return success(token,true);
  }
  if(data.get('action')==='unsubscribe'||data.get('List-Unsubscribe')==='One-Click'){
   await recordOptout(recipient);return success(token);
  }
  return page(400,'<p>Solicitud no válida.</p>');
 }catch{return page(503,'<p>No se pudo confirmar la baja. No se te pedirá ningún motivo. Puedes intentarlo de nuevo o escribir a info@condinerolibre.com.</p>');}
}
