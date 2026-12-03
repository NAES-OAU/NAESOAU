/* Theme is initialized by menu.js, which also inserts the shared toggle on every page. */
(() => {
  const body=document.body,button=document.getElementById("themeToggle");
  if(!button||button.dataset.naesThemeBound)return;
  const key="naes-theme-mode";let saved="light";try{saved=localStorage.getItem(key)||localStorage.getItem("naes-home-theme")||"light";}catch(e){}
  const apply=mode=>{const dark=mode==="dark";body.setAttribute("data-theme",dark?"dark":"light");button.textContent=dark?"☀":"☾";button.setAttribute("aria-pressed",dark?"true":"false");button.setAttribute("aria-label",dark?"Switch to light mode":"Switch to dark mode");button.title=dark?"Switch to light mode":"Switch to dark mode";};
  apply(saved);button.dataset.naesThemeBound="1";button.addEventListener("click",()=>{const next=body.getAttribute("data-theme")==="dark"?"light":"dark";apply(next);try{localStorage.setItem(key,next);}catch(e){}});
})();