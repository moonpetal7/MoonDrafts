const area=(k,label,max)=>({k,label,max,type:'area'}), line=(k,label,max)=>({k,label,max,type:'line'});
const check=(k,label)=>({k,label,type:'check'}), pick=(k,label,options)=>({k,label,options,type:'pick'});
const rich=(k,label)=>({k,label,type:'rich'});
const tags=(max)=>({k:'tags',label:'Tags (one per line)',type:'area',tags:max});
const SITES={
 X:[area('text','Text',280),check('ai','AI generated')],
 Pixiv:[line('title','Title',32),rich('caption','Description'),tags(10),pick('age','Age rating',['All ages','R-18','R-18G']),check('ai','AI generated'),pick('visibility','Visibility',['Public','My pixiv','Private'])],
 DeviantArt:[line('title','Title',50),rich('description','Description'),tags(),check('mature','Mature content'),check('ai','Made with AI')],
 Instagram:[area('caption','Caption',2200),check('ai','AI label')],
 Tumblr:[line('title','Title'),rich('text','Text'),tags()],
 Bluesky:[area('text','Text',300),line('alt','Image alt text'),check('adult','Adult content label')]};

const $=id=>document.getElementById(id), view=$('view');
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
const say=t=>$('status').textContent=t;
let draftDir=null, noteDir=null, dir=null, post=null, tab=null, dirty=false;

// remember the folder between visits
const db=()=>new Promise((ok,no)=>{const r=indexedDB.open('moondrafts',1);r.onupgradeneeded=()=>r.result.createObjectStore('k');r.onsuccess=()=>ok(r.result);r.onerror=no});
async function store(value){const d=await db();return new Promise(ok=>{const s=d.transaction('k','readwrite').objectStore('k');const r=value?s.put(value,'dir'):s.get('dir');r.onsuccess=()=>ok(r.result)})}

async function connect(){
  if(!window.showDirectoryPicker) return say('This browser cannot open folders. Use Chrome or Edge.');
  try{
    const old=await store();
    if(!dir&&old&&await old.requestPermission({mode:'readwrite'})==='granted') dir=old;
    else {dir=await showDirectoryPicker({mode:'readwrite'});await store(dir)}
    await ready();
  }catch(e){if(e.name!=='AbortError')say('Could not open the folder: '+e.message)}
}
async function ready(){
  draftDir=await dir.getDirectoryHandle('Saved Drafts',{create:true});
  noteDir=await dir.getDirectoryHandle('Saved Notes',{create:true});
  // move files saved by the earlier version into their folders
  const old=[];
  for await(const h of dir.values())if(h.kind==='file'&&/^(draft|note)_.*\.json$/.test(h.name))old.push(h);
  for(const h of old){
    const target=h.name.startsWith('draft_')?draftDir:noteDir;
    try{await target.getFileHandle(h.name);continue}catch(e){if(e.name!=='NotFoundError')throw e} // never overwrite
    const w=await(await target.getFileHandle(h.name,{create:true})).createWritable();
    await w.write(await h.getFile());await w.close();await dir.removeEntry(h.name);
  }
  $('folder').textContent='Folder: '+dir.name;say('Folder connected.');
}

// weighted length for X: links count 23, Japanese and emoji count 2
function xLength(text){
  let n=0;text=text.replace(/https?:\/\/\S+/g,()=>{n+=23;return''});
  for(const {segment} of new Intl.Segmenter().segment(text.normalize())){
    const c=segment.codePointAt(0);
    n+=/\p{Extended_Pictographic}/u.test(segment)?2:(c<=4351||(c>=8192&&c<=8205)||(c>=8208&&c<=8223)||(c>=8242&&c<=8247))?1:2;
  }
  return n;
}
function length(site,text){return site==='X'?xLength(text):[...new Intl.Segmenter().segment(text)].length}

const okToLeave=()=>!dirty||confirm('Discard unsaved changes?');
function newPost(){post={id:Date.now(),images:[],sites:{},note:''};tab=null;dirty=false;draw()}
const change=()=>{dirty=true};
function shrink(src){return new Promise(ok=>{const i=new Image();i.onload=()=>{const s=Math.min(1,240/Math.max(i.width,i.height)),c=el('canvas',{width:i.width*s,height:i.height*s});c.getContext('2d').drawImage(i,0,0,c.width,c.height);ok(c.toDataURL('image/webp'))};i.onerror=()=>ok('');i.src=src})}
const read=file=>new Promise(ok=>{const r=new FileReader();r.onload=()=>ok(r.result);r.readAsDataURL(file)});

function draw(){
  view.replaceChildren();
  view.append(el('label',{textContent:'Images'}),el('input',{type:'file',accept:'image/*',multiple:true,onchange:async e=>{
    for(const f of e.target.files)post.images.push({name:f.name,data:await read(f)});
    change();draw()}}));
  view.append(el('div',{className:'thumbs'},...post.images.map((im,i)=>el('div',{},el('img',{src:im.data,alt:im.name}),el('br'),
    el('button',{textContent:'Remove',onclick:()=>{post.images.splice(i,1);change();draw()}})))));
  view.append(el('label',{textContent:'Sites'}),el('div',{className:'row'},...Object.keys(SITES).map(s=>el('button',{textContent:s,className:post.sites[s]?'on':'',onclick:()=>{
    if(!post.sites[s]){post.sites[s]={};tab=s}
    else if(tab!==s)tab=s;
    else if(confirm('Remove '+s+' from this post?')){delete post.sites[s];tab=Object.keys(post.sites)[0]}
    change();draw()}}))));
  if(tab&&post.sites[tab])view.append(form(tab,post.sites[tab]));
  view.append(el('div',{className:'row',style:'margin-top:16px'},el('button',{textContent:'Save post',className:'on',onclick:save}),
    ...(post.file?[el('button',{textContent:'Delete post',className:'danger',onclick:remove})]:[])));
}
function form(site,values){
  const box=el('section',{},el('h2',{textContent:site}));
  for(const f of SITES[site]){
    if(f.type==='check'){box.append(el('label',{className:'check'},el('input',{type:'checkbox',checked:!!values[f.k],onchange:e=>{values[f.k]=e.target.checked;change()}}),' '+f.label));continue}
    if(f.type==='rich'){
      const h=f.k+'Html';
      const {box:text,bar}=editor(values[h]!=null?clean(values[h]):fromPlain(values[f.k]||''),f.label);
      text.oninput=()=>{values[h]=clean(text.innerHTML);values[f.k]=text.innerText;change()};
      box.append(el('label',{textContent:f.label}),bar,text,el('button',{textContent:'Copy '+f.label.toLowerCase(),onclick:()=>copyRich(text)}));
      continue}
    const input=f.type==='pick'?el('select',{},...f.options.map(o=>el('option',{textContent:o}))):el(f.type==='area'?'textarea':'input',f.type==='area'?{rows:4}:{type:'text'});
    input.value=values[f.k]??(f.options?f.options[0]:'');
    const count=el('div',{className:'count'});
    const update=()=>{
      const v=input.value;let n,max;
      if(f.tags){n=v.split('\n').filter(t=>t.trim()).length;max=f.tags}
      else if(f.max){n=length(site,v);max=f.max}
      if(max){count.textContent=n+' / '+max;count.classList.toggle('over',n>max)}
      if(site==='Instagram'){const h=(v.match(/#[^\s#]+/g)||[]).length;count.textContent+=', '+h+' / 5 hashtags';if(h>5)count.classList.add('over')}
    };
    input.oninput=()=>{values[f.k]=input.value;change();update()};update();
    box.append(el('label',{textContent:f.label}),input,count);
    if(f.type!=='pick')box.append(el('button',{textContent:'Copy '+f.label.split(' (')[0].toLowerCase(),onclick:()=>navigator.clipboard.writeText(input.value).then(()=>say('Copied.'))}));
  }
  box.append(el('label',{className:'check'},el('input',{type:'checkbox',checked:!!values.posted,onchange:e=>{values.posted=e.target.checked;change()}}),' Posted on '+site));
  return box;
}
async function save(){
  if(!dir)return say('Choose a folder first, then save.');
  if(!Object.keys(post.sites).length)return say('Pick at least one site.');
  try{
    post.file??=`draft_${post.id}.json`;
    post.thumb=post.images[0]?await shrink(post.images[0].data):'';
    const w=await(await draftDir.getFileHandle(post.file,{create:true})).createWritable();
    await w.write(JSON.stringify(post));await w.close();
    dirty=false;draw();say('Post saved.');
  }catch(e){say('Not saved: '+e.message)}
}
async function remove(){
  if(!confirm('Delete this saved post?'))return;
  try{await draftDir.removeEntry(post.file);newPost();await list();say('Post deleted.')}catch(e){say('Not deleted: '+e.message)}
}
async function list(){
  if(!dir)return say('Choose your folder first.');
  view.replaceChildren();
  const posts=[];
  for await(const h of draftDir.values()){
    if(h.kind!=='file'||!h.name.startsWith('draft_')||!h.name.endsWith('.json'))continue;
    try{const p=JSON.parse(await(await h.getFile()).text());p.file=h.name;posts.push(p)}catch{say('Could not read '+h.name)}
  }
  if(!posts.length)view.append(el('p',{textContent:'No saved posts yet. Use “Make new post” to start one.'}));
  for(const p of posts.sort((a,b)=>b.id-a.id)){
    const first=Object.values(p.sites)[0]||{};
    view.append(el('div',{className:'post row'},el('img',{src:p.thumb||'icon.svg',alt:''}),
      el('div',{style:'flex:1'},el('strong',{textContent:first.title||first.text||first.caption||p.images[0]?.name||'Untitled'}),
        el('div',{textContent:Object.entries(p.sites).map(([s,v])=>(v.posted?'✓ ':'')+s).join(', ')})),
      el('button',{textContent:'Open',onclick:()=>{if(!okToLeave())return;post=p;tab=Object.keys(p.sites)[0];dirty=false;draw()}})));
  }
}
// keep only formatting from pasted text: no scripts or other active content
const KEEP=new Set('P DIV BR HR B STRONG I EM U S STRIKE A H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE SPAN CENTER SUB SUP IMG PRE CODE'.split(' '));
function clean(html){
  const copy=(from,to)=>{for(const n of from.childNodes){
    if(n.nodeType===3){to.append(n.textContent);continue}
    if(n.nodeType!==1||/^(SCRIPT|STYLE|IFRAME|OBJECT|TEMPLATE|SVG|MATH)$/i.test(n.tagName))continue;
    if(!KEEP.has(n.tagName)){copy(n,to);continue}
    const e=document.createElement(n.tagName);
    for(const p of ['textAlign','fontWeight','fontStyle','textDecoration'])if(n.style[p])e.style[p]=n.style[p];
    if(n.getAttribute('align'))e.style.textAlign=n.getAttribute('align');
    for(const a of ['href','src']){const v=n.getAttribute(a);if(v&&/^https?:/i.test(v))e.setAttribute(a,v)}
    if(n.getAttribute('alt'))e.alt=n.getAttribute('alt');
    copy(n,e);to.append(e);
  }};
  const out=document.createElement('div');
  copy(new DOMParser().parseFromString(html,'text/html').body,out);
  return out.innerHTML;
}
const fromPlain=t=>el('div',{textContent:t}).innerHTML.replace(/\r?\n/g,'<br>');

// a text box with formatting, used by notes and post descriptions
function editor(html,label){
  const box=el('div',{className:'rich',contentEditable:'true',ariaLabel:label});
  box.innerHTML=html;
  box.onpaste=e=>{e.preventDefault();const d=e.clipboardData,h=d.getData('text/html');
    document.execCommand('insertHTML',false,h?clean(h):fromPlain(d.getData('text/plain')))};
  const tool=(name,command)=>el('button',{textContent:name,onmousedown:e=>e.preventDefault(),
    onclick:()=>{box.focus();document.execCommand(command)}});
  const bar=el('div',{className:'row'},tool('Bold','bold'),tool('Italic','italic'),tool('Left','justifyLeft'),tool('Center','justifyCenter'),tool('Line','insertHorizontalRule'));
  return{box,bar};
}
const copyRich=box=>navigator.clipboard.write([new ClipboardItem({
  'text/html':new Blob([clean(box.innerHTML)],{type:'text/html'}),
  'text/plain':new Blob([box.innerText],{type:'text/plain'})})]).then(()=>say('Copied.'),()=>say('Could not copy.'));

// each note is its own file, saved as soon as you leave a box
async function writeNote(note){
  try{
    const w=await(await noteDir.getFileHandle(note.file,{create:true})).createWritable();
    await w.write(JSON.stringify({id:note.id,title:note.title,html:note.html,color:note.color}));await w.close();say('Note saved.');
  }catch(e){say('Note not saved: '+e.message)}
}
const COLORS={Pink:'#f2a7c3',Green:'#4caf7d',Blue:'#3d8bfd',Orange:'#f08c3a',Purple:'#9b6dff',Red:'#e5534b',Yellow:'#e6c23a',Gray:'#8a8fa8'};
function noteCard(note){
  note.color=COLORS[note.color]?note.color:'Pink';
  const heading=el('summary',{textContent:note.title||'Untitled note'});
  const title=el('input',{type:'text',value:note.title,placeholder:'Name, e.g. Tumblr Tags',ariaLabel:'Note name'});
  const {box:text,bar}=editor(note.html!=null?clean(note.html):fromPlain(note.text||''),'Note text');
  note.html??=text.innerHTML;
  const color=el('select',{ariaLabel:'Note color'},...Object.keys(COLORS).map(c=>el('option',{textContent:c})));
  color.value=note.color;
  const card=el('details',{className:'post'});
  const paint=()=>card.style.borderLeftColor=COLORS[note.color];
  title.onchange=()=>{note.title=title.value;heading.textContent=title.value||'Untitled note';writeNote(note)};
  color.onchange=()=>{note.color=color.value;paint();writeNote(note)};
  let changed=false;
  text.oninput=()=>changed=true;
  text.onblur=()=>{if(changed){changed=false;note.html=clean(text.innerHTML);writeNote(note)}};
  card.append(heading,title,el('label',{textContent:'Color'}),color,bar,text,el('div',{className:'row'},
    el('button',{textContent:'Copy',onclick:()=>copyRich(text)}),
    el('button',{textContent:'Delete note',className:'danger',onclick:async()=>{
      if(!confirm('Delete “'+(title.value||'this note')+'”?'))return;
      try{await noteDir.removeEntry(note.file)}catch(e){if(e.name!=='NotFoundError')return say('Not deleted: '+e.message)}
      card.remove();say('Note deleted.')}})));
  paint();
  return card;
}
async function notes(){
  if(!dir)return say('Choose your folder first.');
  const all=[];
  for await(const h of noteDir.values()){
    if(h.kind!=='file'||!h.name.startsWith('note_')||!h.name.endsWith('.json'))continue;
    try{const n=JSON.parse(await(await h.getFile()).text());n.file=h.name;all.push(n)}catch{say('Could not read '+h.name)}
  }
  const cards=el('div',{},...all.sort((a,b)=>(a.color||'Pink').localeCompare(b.color||'Pink')||a.title.localeCompare(b.title)).map(noteCard));
  view.replaceChildren(el('button',{textContent:'Add note',className:'on',onclick:()=>{
    const id=Date.now();const card=noteCard({id,title:'',html:'',file:`note_${id}.json`});card.open=true;cards.prepend(card)}}),cards);
}
$('new').onclick=()=>okToLeave()&&newPost();
$('saved').onclick=list;
$('current').onclick=draw;
$('notes').onclick=notes;
$('folder').onclick=connect;
window.onbeforeunload=()=>dirty||undefined;
store().then(async h=>{if(!h)return;if(await h.queryPermission({mode:'readwrite'})==='granted'){dir=h;await ready()}else $('folder').textContent='Reconnect folder'}).catch(()=>{});
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js');
newPost();
