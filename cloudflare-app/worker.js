const threshold = 0.45;
const json = (value, status=200) => Response.json(value, {status, headers:{'Cache-Control':'no-store'}});
export function distance(a,b) { return Math.sqrt(a.reduce((sum,x,i)=>sum+(x-b[i])**2,0)); }
export function bestGroup(face, groups, used) {
  let match = null, best = threshold;
  for (const candidate of groups) {
    if (used.has(candidate.id)) continue;
    const d = distance(face, JSON.parse(candidate.descriptor));
    if (d < best) { best = d; match = candidate; }
  }
  return match;
}
function descriptor(value) { return Array.isArray(value) && value.length === 128 && value.every(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 10); }
async function route(request, env, owner, url) {
  const path = url.pathname;
  if (path === '/api/status' && request.method === 'GET') {
    const row = await env.DB.prepare('SELECT COUNT(*) AS count FROM photos WHERE owner=?').bind(owner).first();
    return json({email:owner,count:row.count});
  }
  if (path === '/api/photos' && request.method === 'POST') {
    const form = await request.formData();
    const photo = form.get('photo');
    let faces; try { faces = JSON.parse(form.get('faces')); } catch { return json({error:'Invalid face data.'},400); }
    if (!(photo instanceof File) || !['image/jpeg','image/png','image/webp'].includes(photo.type) || photo.size > 10*1024*1024 || !photo.size || !Array.isArray(faces) || !faces.length || faces.length > 20 || !faces.every(descriptor)) return json({error:'Choose an image under 10 MB with at least one detected face.'},400);
    // A separate crop is supplied per face so each new group has its own thumbnail.
    const thumbs = form.getAll('thumbnails');
    if (thumbs.length !== faces.length || thumbs.some(t => !(t instanceof File) || t.type !== 'image/jpeg' || t.size > 1024*1024)) return json({error:'Invalid face thumbnails.'},400);
    const id=crypto.randomUUID(), key=`photos/${id}`, name=photo.name.slice(0,200);
    const groups=(await env.DB.prepare('SELECT id, descriptor FROM face_groups WHERE owner=?').bind(owner).all()).results;
    const writes=[], groupIds=new Set();
    try {
      await env.PHOTOS.put(key, photo.stream(), {httpMetadata:{contentType:photo.type}}); writes.push(key);
      const statements=[env.DB.prepare('INSERT INTO photos(id,owner,object_key,name,content_type) VALUES(?,?,?,?,?)').bind(id,owner,key,name,photo.type)];
      for (let i=0;i<faces.length;i++) {
        let group=bestGroup(faces[i], groups, groupIds);
        if(!group) {
          const gid=crypto.randomUUID(), thumbKey=`groups/${gid}/thumbnail.jpg`;
          await env.PHOTOS.put(thumbKey, thumbs[i].stream(), {httpMetadata:{contentType:'image/jpeg'}}); writes.push(thumbKey);
          const encoded=JSON.stringify(faces[i]); group={id:gid,descriptor:encoded}; groups.push(group);
          statements.push(env.DB.prepare('INSERT INTO face_groups(id,owner,descriptor,thumbnail_key) VALUES(?,?,?,?)').bind(gid,owner,encoded,thumbKey));
        }
        if(!groupIds.has(group.id)){ const groupKey=`groups/${group.id}/${id}`; await env.PHOTOS.put(groupKey, photo.stream(), {httpMetadata:{contentType:photo.type}}); writes.push(groupKey); groupIds.add(group.id); statements.push(env.DB.prepare('INSERT INTO group_photos(group_id,photo_id) VALUES(?,?)').bind(group.id,id)); }
      }
      await env.DB.batch(statements);
      return json({id,groups:groupIds.size});
    } catch(error) { await Promise.allSettled(writes.map(k=>env.PHOTOS.delete(k))); throw error; }
  }
  if(path === '/api/search' && request.method === 'POST') {
    let body; try { body=await request.json(); } catch { return json({error:'Invalid request.'},400); }
    if(!descriptor(body.face)) return json({error:'Invalid face data.'},400);
    const groups=(await env.DB.prepare('SELECT id, descriptor FROM face_groups WHERE owner=?').bind(owner).all()).results;
    const matches=groups.filter(g=>distance(body.face,JSON.parse(g.descriptor))<threshold);
    const photos=new Map();
    for(const group of matches) {
      const rows=(await env.DB.prepare('SELECT p.id,p.name FROM photos p JOIN group_photos gp ON p.id=gp.photo_id WHERE gp.group_id=? AND p.owner=? ORDER BY p.created_at DESC').bind(group.id,owner).all()).results;
      for(const row of rows) photos.set(row.id,row);
    }
    return json({photos:[...photos.values()]});
  }
  const match=path.match(/^\/api\/photo\/([0-9a-f-]{36})$/);
  if(match && request.method==='GET') {
    const row=await env.DB.prepare('SELECT object_key,content_type FROM photos WHERE id=? AND owner=?').bind(match[1],owner).first();
    if(!row) return json({error:'Not found'},404);
    const object=await env.PHOTOS.get(row.object_key); if(!object) return json({error:'Not found'},404);
    const headers=new Headers({'Content-Type':row.content_type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    if(url.searchParams.has('download')) headers.set('Content-Disposition',`attachment; filename="photo-${match[1]}.${row.content_type==='image/png'?'png':row.content_type==='image/webp'?'webp':'jpg'}"`);
    return new Response(object.body,{headers});
  }
  return json({error:'Not found'},404);
}
export default {async fetch(request,env) {
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
  try {
    const owner='shared';
    if(request.method !== 'GET' && request.headers.get('Origin') !== url.origin) return json({error:'Invalid request origin.'},403);
    return await route(request,env,owner,url);
  } catch(error) { console.error('Request failed',error.message); return json({error:'Request failed. Check your configuration and try again.'},500); }
}};
