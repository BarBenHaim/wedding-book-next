'use strict';
(() => {
 const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)]
 const e=document.documentElement.dataset.event
 const here=new URL(location.href)
 for(const anchor of $$('a[data-keep]')){
   const dest=new URL(anchor.href)
   for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id','fbclid','gclid']){
    const val=here.searchParams.get(key);if(val)dest.searchParams.set(key,val)
   }
   anchor.href=dest.href
 }
 if(e==='home')return
 const nav=$('#nav'),toggle=$('.toggle')
 function menu(open){nav.classList.toggle('active',open);toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'סגירת תפריט':'פתיחת התפריט')}
 toggle.addEventListener('click',()=>menu(toggle.getAttribute('aria-expanded')!=='true'))
 document.addEventListener('click',evt=>{if(!toggle.contains(evt.target))menu(false)})
 document.addEventListener('keydown',evt=>{if(evt.key==='Escape'&&nav.classList.contains('active')){menu(false);toggle.focus()}})
 const film=$('.film'),video=$('video',film),gallery=$('.artwork'),magnify=$('.magnify')
 for(const dialog of [film,magnify]){
  $('[data-close]',dialog).onclick=()=>dialog.close()
  dialog.addEventListener('click',ev=>{if(ev.target!==dialog)return;const b=dialog.getBoundingClientRect();if(ev.clientX<b.left||ev.clientX>b.right||ev.clientY<b.top||ev.clientY>b.bottom)dialog.close()})
 }
 for(const trigger of $$('[data-film]'))trigger.onclick=()=>{
  film.showModal();video.play().catch(()=>{})
 }
 film.addEventListener('close',()=>{video.pause()})
 video.addEventListener('ended',()=>{video.currentTime=0})
 const alt={cover:'הכריכה הקדמית',open:$('img',gallery).alt,more:'עיצוב נוסף של כריכה וספר פתוח'}
 const labels={cover:'הכריכה האישית',open:'מתוך ספר הברכות',more:'דוגמה לעיצוב נוסף',stand:'מעמד להמחשה עם קוד לדוגמה'}
 function render(art,view){
  art.dataset.art=view
  const im=$('img',art)
  im.src='../media/'+e+'-'+view+'.webp';im.alt=alt[view];im.loading='eager'
 }
 function select(view){
  render(gallery,view)
  gallery.classList.remove('turning');void gallery.offsetWidth;gallery.classList.add('turning')
  for(const btn of $$('.choices button'))btn.setAttribute('aria-pressed',String(btn.dataset.art===view))
 }
 for(const btn of $$('.choices button'))btn.onclick=()=>select(btn.dataset.art)
 const views=['cover','open','more'];let drag=null,dragged=false
 const showcase=$('.inspect')
 showcase.addEventListener('touchstart',ev=>{drag=ev.touches[0];dragged=false},{passive:true})
 showcase.addEventListener('touchend',ev=>{if(!drag)return;const dx=ev.changedTouches[0].pageX-drag.pageX,dy=ev.changedTouches[0].pageY-drag.pageY;if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5){select(views[(views.indexOf(gallery.dataset.art)+(dx>0?1:2))%3]);dragged=true;setTimeout(()=>dragged=false,300)}drag=null},{passive:true})
 function show(view){
  const big=$('.bigger')
  if(view==='stand'){const img=$('.stand img').cloneNode(true);img.className='large-stand';big.replaceChildren(img)}
  else {const stage=gallery.cloneNode(true);stage.classList.remove('turning');render(stage,view);big.replaceChildren(stage)}
  $('.view-title').textContent=labels[view];magnify.showModal()
 }
 showcase.onclick=()=>{if(!dragged)show(gallery.dataset.art)}
 $('[data-product]').onclick=()=>show(e==='wedding'?'stand':'cover')
 const dock=$('.dock'),actions=$('.actions'),order=$('#order'),footer=$('footer')
 const update=()=>{dock.hidden=window.innerWidth>820||actions.getBoundingClientRect().bottom>0||order.getBoundingClientRect().top<innerHeight||footer.getBoundingClientRect().top<innerHeight}
 document.addEventListener('scroll',update,{passive:true});window.addEventListener('resize',update,{passive:true});update()
})()
