
(()=>{
 const grid=document.getElementById('productGrid'); if(!grid)return;
 // Use only images explicitly provided for each product; never substitute another product's image.
 grid.querySelectorAll('.marketcard').forEach(card=>{
   const photo=card.querySelector('.productphoto'); if(!photo)return;
   const imgs=[...photo.querySelectorAll('img')];
   if(imgs.length<2)return;
   photo.setAttribute('aria-label','Swipe to browse product images');
   const dots=document.createElement('div');dots.className='gallery-dots';
   imgs.forEach((img,i)=>{const b=document.createElement('button');b.type='button';b.setAttribute('aria-label','Show product image '+(i+1));if(i===0)b.classList.add('active');b.onclick=e=>{e.preventDefault();e.stopPropagation();photo.scrollTo({left:i*photo.clientWidth,behavior:'smooth'})};dots.appendChild(b)});
   photo.after(dots);photo.addEventListener('scroll',()=>{const i=Math.round(photo.scrollLeft/Math.max(photo.clientWidth,1));[...dots.children].forEach((b,j)=>b.classList.toggle('active',i===j))},{passive:true});
 });
})();
