const $ = id => document.getElementById(id);
const MODEL_URL = 'https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@0.22.2/weights';
let models, selected=[], selfie=null, stream=null, previewUrl=null, matches=[];
const selectedResults = new Set();
function updateSelection(){ $('clear-selected').disabled = selectedResults.size === 0; $('download-selected').disabled = selectedResults.size === 0; }
function loadModels(){return models ||= Promise.all([faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)]);}
async function api(path,options){const response=await fetch(path,options);if(!response.ok){let message='Request failed';try{message=(await response.json()).error || message;}catch{}throw Error(message);}return response.json();}
async function refresh(){const data=await api('/api/status');$('count').textContent=data.count;$('account').textContent='SHARED LIBRARY';}
function stop(){if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}$('video').hidden=true;$('capture').hidden=true;}
function setSelfie(file){selfie=file;stop();if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=URL.createObjectURL(file);$('preview').src=previewUrl;$('preview').hidden=false;$('selfie-placeholder').hidden=true;$('search').disabled=false;}
async function image(file){return await faceapi.bufferToImage(file);}
async function detect(img){await loadModels();return faceapi.detectAllFaces(img,new faceapi.SsdMobilenetv1Options({minConfidence:0.6})).withFaceLandmarks().withFaceDescriptors();}
async function crop(img,box){const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');const margin=Math.max(box.width,box.height)*.3;const x=Math.max(0,box.x-margin),y=Math.max(0,box.y-margin),w=Math.min(img.width-x,box.width+2*margin),h=Math.min(img.height-y,box.height+2*margin);canvas.width=160;canvas.height=160;ctx.drawImage(img,x,y,w,h,0,0,160,160);return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.85));}
for(const id of ['photos','folder']) $(id).addEventListener('change',e=>{selected=Array.from(e.target.files).filter(f=>['image/jpeg','image/png','image/webp'].includes(f.type));$('upload-status').textContent=`${selected.length} photo(s) selected.`;});
$('upload').addEventListener('click',async()=>{if(!selected.length){$('upload-status').textContent='Choose photos first.';return;} $('upload').disabled=true;let added=0,replaced=0,errors=[];for(let i=0;i<selected.length;i++){const file=selected[i];$('upload-status').textContent=`Processing ${i+1} of ${selected.length}…`;try{if(file.size>10*1024*1024)throw Error('over 10 MB');const img=await image(file);if(img.width*img.height>40000000)throw Error('image dimensions too large');const found=await detect(img);if(!found.length)throw Error('no face detected');if(found.length>20)throw Error('more than 20 faces');const form=new FormData();form.append('photo',file);form.append('faces',JSON.stringify(found.map(f=>Array.from(f.descriptor))));for(const f of found)form.append('thumbnails',await crop(img,f.detection.box),'face.jpg');const result=await api('/api/photos',{method:'POST',body:form});added++;replaced+=result.replaced || 0;if(result.cleanupWarning)errors.push(`${file.name}: old storage copies could not all be removed`);}catch(e){errors.push(`${file.name}: ${e.message}`);}}$('upload-status').textContent=`Added ${added} of ${selected.length}; replaced ${replaced} exact duplicate(s). ${errors.join(' · ')}`;selected=[];$('upload').disabled=false;try{await refresh();}catch{}});
$('camera').addEventListener('click',async()=>{try{stop();stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'}});$('video').srcObject=stream;$('video').hidden=false;$('preview').hidden=true;$('selfie-placeholder').hidden=true;$('capture').hidden=false;}catch{$('search-status').textContent='Camera unavailable. Allow camera access or upload a selfie.';}});
$('capture').addEventListener('click',()=>{let v=$('video'),c=$('canvas');if(!v.videoWidth)return;c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);c.toBlob(b=>{if(b)setSelfie(new File([b],'selfie.jpg',{type:'image/jpeg'}));},'image/jpeg',.9);});
$('selfie').addEventListener('change',e=>{if(e.target.files[0])setSelfie(e.target.files[0]);});
$('search').addEventListener('click',async()=>{if(!selfie)return;$('search').disabled=true;$('search-status').textContent='Finding your photos…';try{const found=await detect(await image(selfie));if(found.length!==1)throw Error('Use a clear selfie with exactly one face.');const data=await api('/api/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({face:Array.from(found[0].descriptor)})});matches=data.photos;selectedResults.clear();updateSelection();$('download-all').hidden=!matches.length;const gallery=$('gallery');gallery.replaceChildren();for(const p of data.photos){const card=document.createElement('article'),img=document.createElement('img'),row=document.createElement('div'),name=document.createElement('span'),link=document.createElement('a'),selectLabel=document.createElement('label'),checkbox=document.createElement('input'),previewButton=document.createElement('button');card.dataset.photoId=p.id;checkbox.type='checkbox';checkbox.setAttribute('aria-label',`Select ${p.name}`);checkbox.addEventListener('change',()=>{if(checkbox.checked)selectedResults.add(p.id);else selectedResults.delete(p.id);updateSelection();});selectLabel.className='select-photo';selectLabel.append(checkbox,document.createTextNode(' Select'));img.src=`/api/photo/${p.id}`;img.alt=p.name;previewButton.type='button';previewButton.className='preview-button';previewButton.setAttribute('aria-label',`Preview ${p.name}`);previewButton.textContent='⌕';previewButton.addEventListener('click',()=>{const dialog=$('image-dialog');$('dialog-image').src=`/api/photo/${p.id}`;$('dialog-image').alt=p.name;dialog.showModal();});name.textContent=p.name;link.href=`/api/photo/${p.id}?download=1`;link.textContent='Download ↓';row.append(name,link);card.append(img,previewButton,selectLabel,row);gallery.append(card);}$('result-count').textContent=data.photos.length?`${data.photos.length} photo(s) found.`:'No matches found. Try a clearer selfie.';$('results').hidden=false;$('search-status').textContent='Search complete.';$('results').scrollIntoView({behavior:'smooth'});}catch(e){$('search-status').textContent=e.message;}finally{$('search').disabled=false;}});
window.addEventListener('pagehide',stop);
refresh().catch(e=>{$('upload-status').textContent=e.message;$('upload').disabled=true;});

async function downloadPhotos(photos, button){
  if(!photos.length)return;
  const original=button.textContent;button.disabled=true;
  try{
    const zip=new JSZip();
    for(let i=0;i<photos.length;i++){
      button.textContent=`Preparing ${i+1}/${photos.length}…`;
      const res=await fetch(`/api/photo/${photos[i].id}`);
      if(!res.ok)throw Error('Could not download a photo.');
      const type=res.headers.get('Content-Type'),ext=type==='image/png'?'png':type==='image/webp'?'webp':'jpg';
      zip.file(`photo-${photos[i].id}.${ext}`,await res.blob());
    }
    const url=URL.createObjectURL(await zip.generateAsync({type:'blob'}));
    const a=document.createElement('a');a.href=url;a.download='my-photos.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
  }catch(e){$('result-count').textContent=e.message;}
  finally{button.textContent=original;button.disabled=false;updateSelection();}
}
$('download-all').addEventListener('click',()=>downloadPhotos(matches,$('download-all')));
$('download-selected').addEventListener('click',()=>downloadPhotos(matches.filter(photo=>selectedResults.has(photo.id)),$('download-selected')));
$('close-preview').addEventListener('click',()=>$('image-dialog').close());
$('image-dialog').addEventListener('close',()=>{ $('dialog-image').removeAttribute('src'); });

$('clear-selected').addEventListener('click',()=>{
  matches=matches.filter(photo=>!selectedResults.has(photo.id));
  for(const card of $('gallery').querySelectorAll('article')) if(selectedResults.has(card.dataset.photoId)) card.remove();
  selectedResults.clear(); updateSelection();
  $('result-count').textContent=matches.length?`${matches.length} photo(s) in these results.`:'No photos in these results.';
  $('download-all').hidden=!matches.length;
});
$('clear-all').addEventListener('click',()=>{
  matches=[]; selectedResults.clear(); updateSelection(); $('gallery').replaceChildren(); $('results').hidden=true;
  stop(); selfie=null; $('selfie').value=''; $('preview').hidden=true; $('preview').removeAttribute('src');
  if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}
  $('selfie-placeholder').hidden=false; $('search').disabled=true; $('search-status').textContent='';
});
