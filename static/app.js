const $ = id => document.getElementById(id);
let selfie = null, stream = null, matches = [];
function stopCamera(){ if(stream){stream.getTracks().forEach(track=>track.stop());stream=null;} $('video').hidden=true; $('capture').hidden=true; }
function setSelfie(file){selfie=file; stopCamera(); $('selfie-placeholder').hidden=true; $('preview').src=URL.createObjectURL(file); $('preview').hidden=false; $('search').disabled=false; $('search-status').textContent='Selfie ready to search.';}
async function responseJson(response){const data=await response.json();if(!response.ok)throw new Error(data.error || 'Something went wrong.');return data;}
let selectedFiles = [];
for (const id of ['photos', 'folder']) $(id).addEventListener('change', event => {
  selectedFiles = Array.from(event.target.files).filter(file => file.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(file.name));
  $('upload-status').textContent = `${selectedFiles.length} photo(s) selected.`;
});
$('upload').addEventListener('click', async () => {
  if (!selectedFiles.length) { $('upload-status').textContent = 'Choose photos first.'; return; }
  $('upload').disabled = true;
  let added = 0, processed = 0, skipped = [];
  try {
    while (processed < selectedFiles.length) {
      const form = new FormData(); let bytes = 0, count = 0;
      while (processed + count < selectedFiles.length && count < 10) {
        const file = selectedFiles[processed + count];
        if (file.size > 45 * 1024 * 1024) { if (count) break; skipped.push(`${file.name}: exceeds 45 MB`); processed++; continue; }
        if (count && bytes + file.size > 45 * 1024 * 1024) break;
        form.append('photos', file); bytes += file.size; count++;
      }
      if (!count) continue;
      $('upload-status').textContent = `Processing ${processed + 1}–${processed + count} of ${selectedFiles.length}…`;
      const data = await responseJson(await fetch('/api/photos', {method: 'POST', body: form}));
      added += data.added; skipped.push(...data.skipped); processed += count;
    }
    $('upload-status').textContent = `Added ${added} photo(s). ${skipped.join(' · ')}`;
    selectedFiles = []; $('photos').value = ''; $('folder').value = '';
  } catch (e) { $('upload-status').textContent = `Stopped after ${processed} photo(s): ${e.message}`; }
  finally { $('upload').disabled = false; }
});
$('camera').addEventListener('click',async()=>{try{stopCamera();stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});$('video').srcObject=stream;$('video').hidden=false;$('preview').hidden=true;$('selfie-placeholder').hidden=true;$('capture').hidden=false;}catch(e){$('search-status').textContent='Camera unavailable. Allow camera access or upload a selfie.';}});
$('capture').addEventListener('click',()=>{const video=$('video'), canvas=$('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;if(!canvas.width){$('search-status').textContent='Camera is still starting. Try again.';return;}canvas.getContext('2d').drawImage(video,0,0);canvas.toBlob(blob=>{if(blob)setSelfie(new File([blob],'selfie.jpg',{type:'image/jpeg'}));},'image/jpeg',0.92);});
$('selfie-file').addEventListener('change',event=>{if(event.target.files[0])setSelfie(event.target.files[0]);});
$('search').addEventListener('click',async()=>{if(!selfie)return;const form=new FormData();form.append('selfie',selfie);$('search').disabled=true;$('search-status').textContent='Finding your photos…';try{const data=await responseJson(await fetch('/api/search',{method:'POST',body:form}));matches=data.photos;const gallery=$('gallery');gallery.replaceChildren();for(const photo of matches){const card=document.createElement('article'),img=document.createElement('img'),row=document.createElement('div'),name=document.createElement('span'),link=document.createElement('a');img.src=`/photo/${photo.id}`;img.alt=photo.name;name.textContent=photo.name;link.href=`/photo/${photo.id}?download=1`;link.textContent='Download ↓';row.append(name,link);card.append(img,row);gallery.append(card);}$('result-count').textContent=matches.length?`${matches.length} photo(s) found for you.`:'No matches found. Try a clearer selfie or add more photos.';$('download-all').hidden=!matches.length;$('results').hidden=false;$('search-status').textContent='Search complete.';$('results').scrollIntoView({behavior:'smooth'});}catch(e){$('search-status').textContent=e.message;}finally{$('search').disabled=false;}});
$('download-all').addEventListener('click',async()=>{try{const response=await fetch('/api/download',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:matches.map(p=>p.id)})});if(!response.ok)throw new Error((await response.json()).error);const url=URL.createObjectURL(await response.blob()), link=document.createElement('a');link.href=url;link.download='my-photos.zip';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){$('search-status').textContent=e.message;}});
window.addEventListener('pagehide',stopCamera);
