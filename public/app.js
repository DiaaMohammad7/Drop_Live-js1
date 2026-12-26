'use strict';
const $ = id => document.getElementById(id);
const endpoint = '/api/items';
const paths = {
  moon:'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  heart:'M12 21 3 12C-3 4 7 0 12 6 17 0 27 4 21 12Z',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
  edit:'M3 21l5-1L21 7l-4-4L4 16Z M14 6l4 4',
  remove:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  copy:'M9 9H21V21H9Z M15 6V3H3v12h3'
};
function icon(element,name){
  element.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
}
document.querySelectorAll('[data-icon]').forEach(el=>icon(el,el.dataset.icon));
function read(key,fallback){
  try{return JSON.parse(localStorage.getItem('drop:'+key)) ?? fallback}catch{return fallback}
}
function persist(key,value){
  try{localStorage.setItem('drop:'+key,JSON.stringify(value))}catch{}
}
function theme(dark){
  document.documentElement.classList.toggle('dark',dark);
  icon($('theme'),dark?'sun':'moon');
}
theme(read('dark',matchMedia('(prefers-color-scheme: dark)').matches));
$('theme').onclick=()=>{
  const dark=!document.documentElement.classList.contains('dark');
  theme(dark);
  persist('dark',dark);
};

let items=[], current=null, editing=null, selected=null, previewURL, timer, requestNumber=0;
let busy=false, favoritesOnly=false, loaded=false;
const favorites=new Set(read('favorites',[]));
const editor=$('editor'), viewer=$('viewer'), confirmBox=$('confirm');
const message=dialog=>dialog.querySelector('.feedback');
function notify(text){
  clearTimeout(timer);
  $('toast').textContent=text;
  $('toast').hidden=false;
  timer=setTimeout(()=>$('toast').hidden=true,4200);
}
function button(name,label,action){
  const el=document.createElement('button');
  icon(el,name);
  el.title=label;
  el.setAttribute('aria-label',label);
  el.onclick=action;
  return el;
}
function quote(item){
  return item.extraData?.quote ? '“'+item.extraData.quote+'” — '+item.extraData.author : 'Quote unavailable';
}
function render(){
  const q=$('query').value.toLowerCase().trim();
  const shown=items.filter(i=>(!favoritesOnly || favorites.has(i._id)) &&
    (i.title+' '+i.description).toLowerCase().includes(q));
  shown.sort((a,b)=>{
    if($('sort').value==='az')return a.title.localeCompare(b.title);
    return (Date.parse(a.createdAt)-Date.parse(b.createdAt))*($('sort').value==='old'?1:-1);
  });
  $('count').textContent=shown.length;
  if($('retry').hidden){
    $('info').hidden=shown.length>0;
    $('info').textContent=!loaded?'Loading images…':q?'No matching images.':favoritesOnly?'Tap a heart to save an image on this device.':'No images yet. Share the first one above.';
  }
  const cards=shown.map(item=>{
    const card=document.createElement('article');
    card.innerHTML='<button class="shot"><img loading="lazy" alt=""></button><div class="content"><h3 dir="auto"></h3><p dir="auto"></p><small dir="auto"></small><div class="line"><time></time></div></div>';
    const get=sel=>card.querySelector(sel);
    get('img').src=item.fileUrl;
    get('.shot').setAttribute('aria-label','View '+item.title);
    get('.shot').onclick=()=>openViewer(item);
    get('h3').textContent=item.title;
    get('p').textContent=item.description;
    get('small').textContent=quote(item);
    get('time').textContent=new Date(item.createdAt).toLocaleDateString('en',{month:'short',day:'numeric',year:'numeric'});
    const heart=button('heart','Favorite on this device',()=>{
      if(favorites.has(item._id)) favorites.delete(item._id);
      else favorites.add(item._id);
      persist('favorites',[...favorites]);
      render();
    });
    heart.className='like';
    heart.setAttribute('aria-pressed',favorites.has(item._id));
    card.append(heart);
    get('.line').append(button('copy','Copy link',()=>copyLink(item)),
      button('edit','Edit',()=>openEditor(item)),button('remove','Delete',()=>askDelete(item)));
    return card;
  });
  $('gallery').replaceChildren(...cards);
}
$('saved').onclick=()=>{
  favoritesOnly=!favoritesOnly;
  $('saved').setAttribute('aria-pressed',favoritesOnly);
  render();
};
$('query').oninput=render;
$('sort').onchange=render;

async function sync(){
  const tick=++requestNumber;
  try{
    const response=await fetch(endpoint,{cache:'no-store'});
    if(!response.ok)throw Error();
    const data=await response.json();
    if(tick!==requestNumber)return;
    items=data;
    loaded=true;
    $('retry').hidden=true;
    render();
    if(viewer.open){
      const updated=items.find(i=>i._id===current._id);
      if(updated)openViewer(updated);
      else viewer.close();
    }
  }catch{
    if(tick!==requestNumber)return;
    $('info').hidden=false;
    $('info').textContent='Gallery refresh failed. Check your connection.';
    $('retry').hidden=false;
  }
}
$('retry').onclick=sync;
document.querySelectorAll('.close').forEach(btn=>btn.onclick=()=>btn.closest('dialog').close());
for(const dialog of [editor,viewer,confirmBox]){
  dialog.oncancel=e=>{if(busy)e.preventDefault()};
  dialog.onclick=e=>{
    if(e.target!==dialog || busy)return;
    const rect=dialog.getBoundingClientRect();
    if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)dialog.close();
  };
}
async function copyLink(item){
  try{
    await navigator.clipboard.writeText(item.fileUrl);
    if(viewer.open)message(viewer).textContent='Image link copied';
    else notify('Image link copied');
  }catch{window.prompt('Copy image link',item.fileUrl)}
}
function openViewer(item){
  current=item;
  $('full').src=item.fileUrl;
  $('caption').textContent=item.title;
  $('details').textContent=item.description;
  $('quote').textContent=quote(item);
  if(!viewer.open){
    message(viewer).textContent='';
    viewer.showModal();
  }
}
$('edit').onclick=()=>openEditor(current);
$('remove').onclick=()=>askDelete(current);
$('copy').onclick=()=>copyLink(current);
$('download').onclick=async()=>{
  const item=current;
  try{
    const response=await fetch(item.fileUrl);
    if(!response.ok)throw Error();
    const blob=await response.blob();
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=item.title.replace(/[^\p{L}\p{N} _-]/gu,'_')+'.'+(blob.type.split('/')[1]||'jpg');
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }catch{message(viewer).textContent='Download failed. Right-click or long-press the photo to save it.'}
};

function lock(dialog,value){
  busy=value;
  dialog.querySelectorAll('button,input,textarea').forEach(el=>el.disabled=value);
}
function askDelete(item){
  viewer.close();
  current=item;
  $('question').textContent='“'+item.title+'” will be removed for everyone. This cannot be undone.';
  message(confirmBox).textContent='';
  confirmBox.showModal();
}
$('erase').onclick=async()=>{
  lock(confirmBox,true);
  try{
    const response=await fetch(endpoint+'/'+current._id,{method:'DELETE'});
    const data=await response.json();
    if(!response.ok)throw Error(data.message||'Delete failed');
    confirmBox.close();
    notify(data.cleanupPending?'Removed from gallery. Cloud cleanup pending.':'Image deleted');
    sync();
  }catch(error){message(confirmBox).textContent=error.message}
  finally{lock(confirmBox,false)}
};

function openEditor(item=null){
  viewer.close();
  editing=item;
  selected=null;
  $('form').reset();
  $('title').value=item?.title||'';
  $('description').value=item?.description||'';
  $('heading').textContent=item?'Edit image':'Share an image';
  $('save').textContent=item?'Save changes':'Upload image';
  $('choose').textContent=item?'Replace image':'Choose image';
  $('preview').hidden=!item;
  if(item)$('preview').src=item.fileUrl;
  $('progress').hidden=true;
  message(editor).textContent='';
  editor.showModal();
}
editor.onclose=()=>{
  if(previewURL)URL.revokeObjectURL(previewURL);
  $('preview').removeAttribute('src');
};
function selectFile(files){
  if(!files.length)return;
  const file=files[0];
  const error=files.length!==1?'Select one image at a time.':
    !['image/png','image/jpeg','image/webp'].includes(file.type)?'Choose a JPG, PNG or WebP image.':
    file.size>5*1024*1024?'Image is over 5 MB.':'';
  message(editor).textContent=error;
  if(error){
    $('file').value='';
    selected=null;
    $('preview').hidden=!editing;
    if(editing)$('preview').src=editing.fileUrl;
    $('choose').textContent='Choose another image';
    return;
  }
  if(previewURL)URL.revokeObjectURL(previewURL);
  selected=file;
  previewURL=URL.createObjectURL(file);
  $('preview').src=previewURL;
  $('preview').hidden=false;
  $('choose').textContent='Change image · '+(file.size/1048576).toFixed(2)+' MB';
  if(!$('title').value.trim())$('title').value=file.name.replace(/\.[^.]+$/,'').slice(0,120);
}
$('add').onclick=()=>openEditor();
$('browse').onclick=()=>{openEditor();$('file').click()};
$('file').onchange=e=>selectFile(e.target.files);
document.addEventListener('dragover',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();
  $('drop').classList.add('over');
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').classList.remove('over')});
document.addEventListener('drop',e=>{
  e.preventDefault();
  $('drop').classList.remove('over');
  if(busy||viewer.open||confirmBox.open||!e.dataTransfer.files.length)return;
  if(!editor.open)openEditor();
  selectFile(e.dataTransfer.files);
});

// Progress tracks the browser transfer. Cloud storage finishes on the server.
$('form').onsubmit=e=>{
  e.preventDefault();
  const status=message(editor);
  const title=$('title').value.trim(), description=$('description').value.trim();
  if(!editing&&!selected){status.textContent='Choose an image first.';return}
  if(!title||!description){status.textContent='Enter both a title and description.';return}
  const body=new FormData();
  body.append('title',title);
  body.append('description',description);
  if(selected)body.append('file',selected);
  const xhr=new XMLHttpRequest();
  const bar=$('progress');
  bar.hidden=false;
  bar.value=0;
  lock(editor,true);
  status.textContent='Sending…';
  xhr.upload.onprogress=event=>{
    if(!event.lengthComputable)return;
    bar.value=Math.floor(100*event.loaded/event.total);
    status.textContent=bar.value===100?'Sent. Waiting for the server to save…':'Sending '+bar.value+'%';
  };
  xhr.open(editing?'PATCH':'POST',endpoint+(editing?'/'+editing._id:''));
  xhr.responseType='json';
  xhr.timeout=180000;
  xhr.onloadend=()=>{
    lock(editor,false);
    bar.hidden=true;
    if(xhr.status<200||xhr.status>=300){
      status.textContent=xhr.response?.message||'Could not confirm the save. Check the gallery before retrying.';
      return;
    }
    editor.close();
    notify(xhr.response?.cleanupPending?'Saved. Old image cleanup pending.':editing?'Changes saved':'Image shared');
    sync();
  };
  xhr.send(body);
};

// Refresh after reconnect to recover missed events.
function offline(){
  $('online').className='';
  $('online').textContent='Offline';
}
if(typeof io==='function'){
  const socket=io();
  socket.on('connect',sync);
  socket.on('online_users',n=>{
    $('online').className='live';
    $('online').textContent=n+' online';
  });
  socket.on('disconnect',offline);
  socket.on('connect_error',offline);
  for(const event of ['item_created','item_updated','item_deleted'])socket.on(event,sync);
}else offline();
sync();
