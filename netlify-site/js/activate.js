const API="http://127.0.0.1:3000/api";
document.getElementById("activateForm").addEventListener("submit",async e=>{
 e.preventDefault();const f=new FormData(e.target),p=f.get("password"),c=f.get("confirm"),m=document.getElementById("activateMessage");
 if(p!==c){m.textContent="Passwords do not match.";return;}
 const token=new URLSearchParams(location.search).get("token");if(!token){m.textContent="Activation token is missing.";return;}
 try{const r=await fetch(API+"/auth/activate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,password:p})});const d=await r.json();if(!r.ok)throw new Error(d.error||"Activation failed.");m.textContent=d.message;e.target.reset();}
 catch(x){m.textContent=x.message;}
});
