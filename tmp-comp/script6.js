
(()=>{const navAI=document.getElementById('navAI');navAI?.addEventListener('click',e=>{e.preventDefault();document.getElementById('menuOpen')?.click()});document.querySelectorAll('.landing-nav a[href^="#"]').forEach(a=>a.addEventListener('click',()=>{document.querySelectorAll('.landing-nav a').forEach(x=>x.classList.toggle('active',x===a))}));})();
