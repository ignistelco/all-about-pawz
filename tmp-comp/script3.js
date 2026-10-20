
(()=>{
 const root=document.getElementById('taxonomyShortcuts'); if(!root || root.dataset.ready)return; root.dataset.ready='1';
 const cats=[
 ['Dogs','Dog','https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Cats','Cat','https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Birds','Bird','https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Small Pets','Small Animal','https://images.unsplash.com/photo-1425082661705-1834bfd09dca?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Lizards','Reptiles','https://upload.wikimedia.org/wikipedia/commons/7/72/Curacao_Iguana_iguana_2021_3.jpg'],
 ['Fish','Fish','https://images.unsplash.com/photo-1535591273668-578e31182c4f?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Aquatics','Aquatics','https://images.unsplash.com/photo-1437622368342-7a3d73a34c8f?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Farm & Ranch','Farm','https://images.unsplash.com/photo-1500595046743-cd271d694d30?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Outdoor & Travel','Outdoor','https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Pet Care & Health','Health','https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Toys & Training','Toys','https://images.unsplash.com/photo-1535294435445-d7249524ef2e?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Grooming & Hygiene','Grooming','https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Food & Treats','Food','https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Bedding & Crates','Bedding','https://images.unsplash.com/photo-1541599540903-216a46ca1dc0?auto=format&fit=crop&w=360&h=360&q=85'],
 ['Apparel & Accessories','Apparel','https://images.unsplash.com/photo-1599443015574-be5fe8a05783?auto=format&fit=crop&w=360&h=360&q=85'],
 ['More Categories','More','']
 ];
 root.innerHTML=cats.map(([label,key,src])=>`<button class="animal-shortcut" type="button" data-animal-filter="${key}"><span class="animal-circle">${src?`<img loading="lazy" src="${src}" alt="${label}" onerror="this.alt='Lizard photograph unavailable';this.closest('.animal-circle').classList.add('image-fallback')">`:'<span class="more-dots">•••</span>'}</span><span>${label}</span></button>`).join('');
 root.querySelectorAll('[data-animal-filter]').forEach(link=>link.addEventListener('click',()=>{const key=link.dataset.animalFilter;const match={Dog:'Dog',Cat:'Cat',Bird:'Bird',Reptiles:'Reptiles','Small Animal':'Small Animal',Fish:'Fish'}[key];if(match){const chip=[...document.querySelectorAll('[data-filter]')].find(b=>b.dataset.filter===match);if(chip)chip.click();else filterByAnimal(match)}else if(key==='More'){document.getElementById('taxonomyTree')?.querySelectorAll('.sidebar-category').forEach(b=>b.hidden=false)}document.getElementById('productGrid')?.scrollIntoView({behavior:'smooth',block:'start'});}));
 function filterByAnimal(key){document.querySelectorAll('#productGrid .marketcard').forEach(card=>card.hidden=!(card.dataset.kind||'').toLowerCase().includes(key.toLowerCase()));}
})();
