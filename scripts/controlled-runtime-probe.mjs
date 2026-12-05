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

// V2 stabilization: read-only probes, exact control-plane deployment identity, no invocation retry.
export const STABILIZE_MS=30000,STABLE_SAMPLES=3,STABLE_INTERVAL_MS=5000;
export async function requireStableInquiryRuntime({root,transport,token,traffic,candidate,deploymentId,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),deadline,report=console.log}){
 if(typeof traffic!=="function"||typeof transport!=="function"||typeof token!=="string"||!token||!candidate||!deploymentId||!Number.isFinite(deadline))throw Error("v2_stability_input_invalid");
 const began=clock();let consecutive=0;
 async function exact(){const t=await traffic();if(t.version!==candidate||t.id!==deploymentId)throw Error("v2_stability_deployment_changed");}
 async function pause(ms){if(clock()+ms+10000>=deadline)throw Error("v2_stability_window_exhausted");await sleep(ms);}
 await exact();await pause(STABILIZE_MS);
 for(let i=0;i<9;i++){
 if(clock()+10000>=deadline)throw Error("v2_stability_window_exhausted");
 await exact();
 let ready=false;
 try{
 const r=await transport(root+"/",{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4000),headers:{"Cache-Control":"no-cache"}});
 const j=await r.json();
 if(r.status===200&&j.mode==="controlled_release"&&j.liveWritesEnabled===true&&j.databaseWritesEnabled===true){
 const q=await transport(root+"/internal/inquiry-auth-check",{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4000),headers:{Authorization:"Bearer "+token,"Cache-Control":"no-cache"}});
 if(q.status===401)throw Error("worker_authentication_mismatch");
 const x=await q.json();ready=q.status===200&&x.authenticated===true&&x.writeAuthorized===false&&x.mode==="controlled_release";
 }
 }catch(e){if(e?.message==="worker_authentication_mismatch")throw e;}
 await exact();
 consecutive=ready?consecutive+1:0;
 report("Read-only inquiry stability sample "+(i+1)+"/9; consecutive="+consecutive);
 if(consecutive>=STABLE_SAMPLES&&clock()-began>=STABILIZE_MS+(STABLE_SAMPLES-1)*STABLE_INTERVAL_MS){if(clock()+10000>=deadline)throw Error("v2_stability_window_exhausted");await exact();report("PASS: sustained authenticated readiness and exact deployment identity");return {candidate,deploymentId,verifiedAt:clock()};}
 if(i<8)await pause(STABLE_INTERVAL_MS);
 }
 throw Error("v2_stability_not_verified");
}
