import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, {distance, bestGroup} from './worker.js';

test('face distance compares all descriptor dimensions',()=>{
  assert.equal(distance([0,0,0],[0,3,4]),5);
  assert.equal(distance([1,2],[1,2]),0);
});
test('API rejects cross-origin uploads',async()=>{
  const response=await worker.fetch(new Request('https://example.com/api/photos',{method:'POST',headers:{Origin:'https://other.example'}}),{});
  assert.equal(response.status,403);
});

test('faces in the same photo cannot reuse a group',()=>{
  const first={id:'first',descriptor:JSON.stringify([0,0])};
  const second={id:'second',descriptor:JSON.stringify([0.1,0])};
  assert.equal(bestGroup([0,0],[first,second],new Set()).id,'first');
  assert.equal(bestGroup([0,0],[first,second],new Set(['first'])).id,'second');
  assert.equal(bestGroup([0,0],[first],new Set(['first'])),null);
});

test('a two-face upload is returned in full for both searches', async()=>{
  const groups=[], photos=[], links=[], objects=new Map();
  const DB={prepare(sql){return {bind(...args){return {sql,args,async all(){
    if(sql.startsWith('SELECT id, descriptor')) return {results:groups};
    if(sql.startsWith('SELECT p.id,p.name')) return {results:links.filter(l=>l[0]===args[0]).map(l=>photos.find(p=>p.id===l[1]))};
    throw Error(sql);
  },async first(){if(sql.startsWith('SELECT object_key')) return photos.find(p=>p.id===args[0]); throw Error(sql);}};} };},async batch(statements){for(const s of statements){if(s.sql.startsWith('INSERT INTO photos'))photos.push({id:s.args[0],name:s.args[3],object_key:s.args[2],content_type:s.args[4]});else if(s.sql.startsWith('INSERT INTO face_groups'))groups.push({id:s.args[0],descriptor:s.args[2]});else if(s.sql.startsWith('INSERT INTO group_photos'))links.push(s.args);}}};
  const PHOTOS={async put(key,body){objects.set(key,await new Response(body).arrayBuffer());},async get(key){return objects.has(key)?{body:objects.get(key)}:null;},async delete(key){objects.delete(key);}};
  const env={DB,PHOTOS}, faceA=Array(128).fill(0),faceB=Array(128).fill(.1);
  const form=new FormData();form.append('photo',new File(['complete image'],'group.jpg',{type:'image/jpeg'}));form.append('faces',JSON.stringify([faceA,faceB]));for(let i=0;i<2;i++)form.append('thumbnails',new File(['crop'],'face.jpg',{type:'image/jpeg'}));
  const upload=await worker.fetch(new Request('https://example.com/api/photos',{method:'POST',headers:{Origin:'https://example.com'},body:form}),env);
  assert.equal(upload.status,200);const {id}=await upload.json();assert.equal(links.length,2);
  for(const face of [faceA,faceB]){
    const response=await worker.fetch(new Request('https://example.com/api/search',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({face})}),env);
    assert.equal((await response.json()).photos[0].id,id);
    const photo=await worker.fetch(new Request(`https://example.com/api/photo/${id}`),env);
    assert.equal(await photo.text(),'complete image');
  }
});
