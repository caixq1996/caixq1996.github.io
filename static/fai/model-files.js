// A link grants access to the demo only in this tab. Drop the fragment
// before navigating within the project. No key is saved in browser storage.
const $ = id => document.getElementById(id);
const stripFragment = () => {
  const hash=location.hash;
  if (!hash.startsWith('#key=')) return '';
  history.replaceState(null,'',location.pathname+location.search);
  return hash.slice(5);
};
let incoming=stripFragment();
let payload;
async function readModel(text){
  const code=text.trim().split('#key=').pop();
  if(!/^[A-Za-z0-9_-]{43}$/.test(code))throw Error('format');
  const raw=Uint8Array.from(atob(code.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['decrypt']);
  raw.fill(0);
  if(!payload){
    const response=await fetch('sealed.bin');
    if(!response.ok)throw Error('download');
    payload=new Uint8Array(await response.arrayBuffer());
  }
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:payload.subarray(0,12)},key,payload.subarray(12));
  const header=new DataView(data,0,12);
  const a=12+header.getUint32(0,true);
  const b=a+header.getUint32(4,true);
  if(b+header.getUint32(8,true)!==data.byteLength)throw Error('download');
  payload=null;
  const manifest=JSON.parse(new TextDecoder().decode(new Uint8Array(data,12,a-12)));
  return [manifest,data.slice(a,b),data.slice(b)];
}

export function modelFiles(setup){
  const button=$('unlock'), dialog=$('access'), form=$('entry');
  const key=$('access-key'), error=$('error'), status=$('health');
  const root=document.documentElement;
  const overview=document.querySelector('nav a');
  const jump=document.querySelector('.skip');
  // The public study page has one neutral, illustrative pose. The controller,
  // simulation and prediction only start after successful decryption.
  const portrait=[0,0,.737,.997,0,0,-.077,
    -.55,-.06,.14,.70,-.15,.06,.21,.015,.14,.36,-.46,-.015,
    .26,0,.045,.31,.20,0,.61,0,0,0,-.20,-.20,0,.48,0,0,0];
  let idle=true, loading=false;
  setup.then(scene=>{
    function draw(){
      if(!idle)return;
      if(scene.dirty)scene.draw({q:portrait,n:0,hideHint:true,switched:true,portrait:true});
      requestAnimationFrame(draw);
    }
    draw();
  });
  return new Promise(resolve=>{
    function locked(message){
      root.classList.add('locked');
      status.textContent='Private live demo';
      $('access-status').textContent='Drag to rotate the robot';
      button.disabled=false;
      button.querySelector('span').textContent='Unlock demo';
      error.hidden=!message;
      if(message)error.textContent=message;
      jump.href='#unlock';jump.textContent='Unlock live demo';
      overview.textContent='Overview';
    }
    async function unlock(value){
      if(loading)return;
      loading=true;
      key.value='';
      error.hidden=true;
      form.querySelector('[type=submit]').disabled=button.disabled=true;
      button.querySelector('span').textContent='Opening demo…';
      $('access-status').textContent='Loading model parameters…';
      status.textContent='Loading models';
      try{
        const files=await readModel(value);
        if(dialog.open)dialog.close();
        removeEventListener('hashchange',receive);
        idle=false;
        root.classList.remove('locked');
        overview.textContent='Live demo';
        jump.href='#controls';jump.textContent='Skip to simulation controls';
        resolve(files);
      }catch(e){
        loading=false;
        const wrong=e.message==='format'||e.name==='OperationError';
        locked(wrong?'That link did not unlock this demo. Check that you copied the complete link.':'Could not load the model. Check the connection and try again.');
        if(!dialog.open)dialog.showModal();
        key.focus();
      }finally{
        form.querySelector('[type=submit]').disabled=false;
      }
    }
    function receive(){
      const token=stripFragment();
      if(token)unlock(token);
    }
    button.onclick=()=>dialog.showModal();
    form.addEventListener('submit',e=>{e.preventDefault();unlock(key.value);});
    dialog.addEventListener('close',()=>{key.value='';});
    addEventListener('hashchange',receive);
    locked();
    if(incoming){unlock(incoming);incoming='';}
  });
}
