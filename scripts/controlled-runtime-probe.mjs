// Read-only propagation/authentication checks. No Guesty request, claim or mutation.
export async function waitRuntime({root,mode,transport,token,report=console.log,sleep=ms=>new Promise(r=>setTimeout(r,ms)),clock=Date.now,deadline=Infinity}){
 for(let attempt=1;attempt<=5;attempt++){
  if(clock()+5000>=deadline)throw Error("runtime_probe_window_exhausted");
  let r,j;
  try{r=await transport(root+"/",{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4000)});j=await r.json();}catch{}
  const live=mode==="controlled_release";
  try{if(r?.status===200&&j?.mode===mode&&j.liveWritesEnabled===live&&j.databaseWritesEnabled===live){
   if(live){
    const q=await transport(root+"/internal/inquiry-auth-check",{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4000),headers:{Authorization:"Bearer "+token}});
    if(q.status===401)throw Error("worker_authentication_mismatch");
    if(q.status===200){const x=await q.json();if(x.authenticated===true&&x.writeAuthorized===false&&x.mode===mode){report("PASS: active runtime and authenticated read-only probe");return;}}
   }else{
    const q=await transport(root+"/internal/inquiry-test",{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4000)});
    if(q.status===403&&(await q.json()).code==="ISOLATED_WRITES_DISABLED"){report("PASS: disabled runtime and route");return;}
   }
  }
  }catch(e){if(e?.message==="worker_authentication_mismatch")throw e;}
  report("Read-only runtime propagation check "+attempt+"/5 not ready");
  if(attempt<5)await sleep(2000);
 }
 throw Error("runtime_propagation_not_verified");
}
