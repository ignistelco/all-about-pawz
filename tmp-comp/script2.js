
(()=>{
 const $=(sel,root=document)=>root.querySelector(sel);
 const $$=(sel,root=document)=>[...root.querySelectorAll(sel)];
 const sellerNames=['Pawz Trail Supply','Whisker & Wild','The Everyday Pet Co.','Little Habitat Shop','Good Paws Collective','Pawz Home & Travel','Kindred Pet Goods','Wildwood Pet Supply'];
 const sellerFor=(id)=>sellerNames[Math.abs([...String(id)].reduce((a,c)=>a+c.charCodeAt(0),0))%sellerNames.length];
 const decorateCards=()=>{
  $$('#productGrid .marketcard').forEach(card=>{
   if(card.dataset.socialReady)return;card.dataset.socialReady='1';
   const btn=card.querySelector('[data-detail]');const id=btn?.dataset.detail||card.dataset.id||card.querySelector('h3')?.textContent||'item';
   const info=card.querySelector('.productinfo');if(!info)return;
   const seller=document.createElement('div');seller.className='seller-line';seller.innerHTML=`<span class="seller-avatar">${sellerFor(id).charAt(0)}</span><span>Shop <strong>${sellerFor(id)}</strong></span>`;info.append(seller);
   const social=document.createElement('div');social.className='social-line';social.innerHTML=`<button type="button" class="card-like" aria-label="Like this product" aria-pressed="false">♡ <span>Like</span></button><button type="button" class="card-comment">＋ <span>Discuss</span></button>`;info.append(social);
   const like=$('.card-like',social);like.addEventListener('click',e=>{e.stopPropagation();const liked=like.getAttribute('aria-pressed')!=='true';like.setAttribute('aria-pressed',String(liked));like.classList.toggle('liked',liked);like.innerHTML=`${liked?'♥':'♡'} <span>${liked?'Liked':'Like'}</span>`;});
   $('.card-comment',social).addEventListener('click',e=>{e.stopPropagation();if(btn&&typeof window.openProduct==='function')window.openProduct(id);setTimeout(()=>$('#productCommunity')?.scrollIntoView({behavior:'smooth',block:'center'}),250)});
  });
 };
 // Enhance the product detail template after it is rendered, preserving the existing product and checkout flow.
 const observer=new MutationObserver(()=>{
  const body=$('#pdpBody');if(!body||!$('.pdpinfo',body)||body.dataset.modernized)return;body.dataset.modernized='1';
  const name=$('.pdpinfo h1',body)?.textContent||'Shop';
  const sellerName=sellerFor(name);
  const gallery=$('.pdpgallery',body);
  if(gallery){
   const hint=document.createElement('div');hint.className='pdp-gallery-hint';hint.textContent='Swipe through product media · Tap an image to zoom';gallery.after(hint);
   const strip=document.createElement('div');strip.className='pdp-media-strip';strip.innerHTML=`<div class="pdp-video-box" role="group" aria-label="Product video"><div><div class="playmark">▶</div><small>Product video slot<br>Seller video appears here when supplied</small></div><span class="videolabel">VIDEO</span></div><div class="pdp-video-box" role="group" aria-label="Customer media"><div><div class="playmark">▧</div><small>Customer photos and clips<br>Community media appears here</small></div><span class="videolabel">COMMUNITY</span></div>`;hint.after(strip);
  }
  const info=$('.pdpinfo',body);if(info){const seller=document.createElement('div');seller.className='pdp-seller';seller.innerHTML=`<span class="seller-avatar">${sellerName.charAt(0)}</span><div class="seller-meta"><strong>${sellerName}</strong><small>Marketplace shop · Seller details shown on shop profile</small></div><button type="button" class="follow-shop">Follow shop +</button>`;const social=$('.product-social',info);if(social)social.before(seller);else info.insertBefore(seller,$('.pdpdivider',info));$('.follow-shop',seller).addEventListener('click',e=>{const b=e.currentTarget;b.classList.toggle('following');b.textContent=b.classList.contains('following')?'Following ✓':'Follow shop +'});}
  const comments=$('#productComments',body);if(comments){comments.id='productCommunity';comments.classList.add('pdp-community');const h=$('h3',comments);if(h)h.textContent='Community';const p=$('p',comments);if(p)p.textContent='Ask a question or join the conversation about this product.';const form=$('#commentForm',comments);if(form){form.classList.add('pdp-community-form');const toggle=document.createElement('div');toggle.className='pdp-community-head';toggle.innerHTML='<h3>Questions & conversation</h3><button type="button" aria-label="Write a comment">+</button>';comments.insertBefore(toggle,form);$('button',toggle).addEventListener('click',()=>{form.classList.toggle('open');if(form.classList.contains('open'))$('#commentText',form)?.focus()});}}
 });
 const pdp=$('#productPage');if(pdp)observer.observe(pdp,{subtree:true,childList:true});
 decorateCards();const grid=$('#productGrid');if(grid)new MutationObserver(decorateCards).observe(grid,{childList:true,subtree:true});
})();
