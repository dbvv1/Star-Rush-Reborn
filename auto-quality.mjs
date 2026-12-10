// Production foreground AutoQuality governor: zero-allocation sliding-window P95
// + severe long-frame budget + dual-threshold hysteresis + failed-upshift latch.
const tiers=['low','medium','high'];

export const AUTO_QUALITY_DEFAULTS=Object.freeze({
 windowSize:90,
 minWindowSamples:30,
 downP95Ms:28.0,
 downMeanMs:23.0,
 downSustainFrames:30,
 upP95Ms:17.5,
 upMeanMs:16.8,
 upSustainFrames:240,
 downshiftCooldownMs:900,
 upshiftCooldownMs:3000,
 longFrameMs:100,
 severeWindowMs:4000,
 severeBudgetMs:1000,
 maxSampleMs:500,
 minSevereFrames:3,
 pauseResetMs:4000,
 recoveryCadenceRatio:.90,
 recoveryPixelRatio:.80,
});

export function pixelRatio(quality,dpr){
 const high=Math.min(Number.isFinite(dpr)&&dpr>0?dpr:1,1.5);
 return quality==='low'?Math.min(1,high):quality==='medium'?Math.min(1.2,high):high;
}

function bufferArea(tier,width,height,dpr){
 if(!Number.isFinite(width)||width<=0||!Number.isFinite(height)||height<=0)return 0;
 const ratio=pixelRatio(tiers[tier],dpr),area=Math.floor(width*ratio)*Math.floor(height*ratio);
 return Number.isFinite(area)?area:0;
}

function lowerBound(arr,len,value){
 let lo=0,hi=len;
 while(lo<hi){const mid=(lo+hi)>>>1;if(arr[mid]<value)lo=mid+1;else hi=mid;}
 return lo;
}

export function isSoftwareWebGLContext(gl){
 if(!gl||typeof gl.getParameter!=='function')return false;
 try{
  const dbg=typeof gl.getExtension==='function'?gl.getExtension('WEBGL_debug_renderer_info'):null;
  const raw=String((dbg&&gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))||(gl.RENDERER!==undefined&&gl.getParameter(gl.RENDERER))||'');
  return /swiftshader|llvmpipe|lavapipe|softpipe|software rasterizer|microsoft basic render/i.test(raw);
 }catch{return false}
}

export function createAutoQualityGovernor(visibility,overrides={}){
 const cfg={...AUTO_QUALITY_DEFAULTS,...overrides};
 const cap=cfg.windowSize,ring=new Float64Array(cap),sorted=new Float64Array(cap);
 const severeCap=64,severeTimes=new Float64Array(severeCap),severeCredits=new Float64Array(severeCap);
 const initTier=overrides.initialTier==='low'||overrides.initialTier===0?0:overrides.initialTier==='medium'||overrides.initialTier===1?1:2;
 let tier=initTier,lastAt=null,lastSwitchAt=-Infinity;
 let ringHead=0,count=0,windowSum=0,recalcCounter=0;
 let severeHead=0,severeCount=0,severeMs=0;
 let slowFrames=0,fastFrames=0,recentFastStreak=0,lastMeanMs=16.7,lastP95Ms=16.7;
 let trialFrom=-1,trialMean=0,trialP95=0,trialUpperArea=0,trialHealthyFrames=0;
 const rejectedMean=[0,0],rejectedP95=[0,0],rejectedUpperArea=[0,0];

 function clearTrial(){trialFrom=-1;trialMean=0;trialP95=0;trialUpperArea=0;trialHealthyFrames=0;}
 function clearSevere(){severeHead=0;severeCount=0;severeMs=0;}
 function clearWindow(){ringHead=0;count=0;windowSum=0;recalcCounter=0;recentFastStreak=0;lastMeanMs=16.7;lastP95Ms=16.7;}
 function resetSamples(){lastAt=null;slowFrames=0;fastFrames=0;trialHealthyFrames=0;clearWindow();clearSevere();}

 function pushWindowSample(sample){
  if(count===cap){
   const old=ring[ringHead];
   const rmIdx=lowerBound(sorted,count,old);
   const idx=rmIdx<count?rmIdx:count-1;
   if(idx<count-1)sorted.copyWithin(idx,idx+1,count);
   count--;
   windowSum-=old;
  }
  ring[ringHead]=sample;
  ringHead=(ringHead+1)%cap;
  const ins=lowerBound(sorted,count,sample);
  if(ins<count)sorted.copyWithin(ins+1,ins,count);
  sorted[ins]=sample;
  count++;
  windowSum+=sample;
  if(++recalcCounter>=cap*8){
   recalcCounter=0;let s=0;for(let i=0;i<count;i++)s+=sorted[i];windowSum=s;
  }
  lastMeanMs=windowSum/count;
  const p95Idx=Math.min(count-1,Math.max(0,Math.ceil(count*.95)-1));
  lastP95Ms=sorted[p95Idx];
 }

 function expireSevere(now){
  while(severeCount>0){
   const age=now-severeTimes[severeHead];
   if(age<=cfg.severeWindowMs)break;
   severeMs-=severeCredits[severeHead];
   severeHead=(severeHead+1)%severeCap;
   severeCount--;
  }
  if(severeCount===0)severeMs=0;
 }

 function pushSevere(now,credit){
  if(severeCount===severeCap){
   severeMs-=severeCredits[severeHead];
   severeHead=(severeHead+1)%severeCap;
   severeCount--;
  }
  const tail=(severeHead+severeCount)%severeCap;
  severeTimes[tail]=now;
  severeCredits[tail]=credit;
  severeCount++;
  severeMs+=credit;
 }

 function downshift(now,width,height,dpr){
  if(tier===0)return false;
  const failedUpperTier=tier,next=tier-1;
  if(trialFrom===next){
   rejectedMean[next]=trialMean;
   rejectedP95[next]=trialP95;
   // Compare same-tier (failedUpperTier) buffer areas so a >=20% upper-tier pixel reduction unlocks recovery.
   rejectedUpperArea[next]=trialUpperArea||bufferArea(failedUpperTier,width,height,dpr);
  }
  clearTrial();
  tier=next;
  lastSwitchAt=now;
  slowFrames=0;
  fastFrames=0;
  clearWindow();
  clearSevere();
  return true;
 }

 function recoveryAllowed(width,height,dpr){
  if(tier===2||severeCount>0)return false;
  const latchedMean=rejectedMean[tier],latchedP95=rejectedP95[tier];
  if(!latchedMean&&!latchedP95)return true;
  if(lastMeanMs<=latchedMean*cfg.recoveryCadenceRatio&&lastP95Ms<=latchedP95*cfg.recoveryCadenceRatio)return true;
  const candidateUpperArea=bufferArea(tier+1,width,height,dpr);
  return candidateUpperArea>0&&rejectedUpperArea[tier]>0&&candidateUpperArea<=rejectedUpperArea[tier]*cfg.recoveryPixelRatio;
 }

 resetSamples();
 visibility?.addEventListener?.('visibilitychange',resetSamples);

 return {
  update(requested,now,width,height,dpr){
   if(requested!=='auto'){resetSamples();return requested;}
   if(visibility?.hidden||!Number.isFinite(now)){resetSamples();return tiers[tier];}
   const interval=lastAt===null?0:now-lastAt;
   lastAt=now;
   if(interval<0||interval>cfg.pauseResetMs){
    resetSamples();
    lastAt=now;
    return tiers[tier];
   }
   if(interval===0)return tiers[tier];

   expireSevere(now);

   if(interval>=cfg.longFrameMs){
    const credit=Math.min(interval,cfg.maxSampleMs);
    fastFrames=0;
    recentFastStreak=0;
    trialHealthyFrames=0;
    pushSevere(now,credit);
    pushWindowSample(credit);
    if(tier>0&&severeCount>=cfg.minSevereFrames&&severeMs>=cfg.severeBudgetMs&&(now-lastSwitchAt>=cfg.downshiftCooldownMs)){
     downshift(now,width,height,dpr);
    }
    return tiers[tier];
   }

   recentFastStreak=interval<cfg.upP95Ms?recentFastStreak+1:0;
   pushWindowSample(interval);

   if(trialFrom!==-1){
    if(severeCount===0&&interval<=cfg.downP95Ms&&(count<cfg.minWindowSamples||(lastP95Ms<=cfg.downP95Ms&&lastMeanMs<=cfg.downMeanMs))){
     trialHealthyFrames++;
     if(count>=cap&&trialHealthyFrames>=cfg.upSustainFrames)clearTrial();
    }else{
     trialHealthyFrames=0;
    }
   }

   const inDownCooldown=now-lastSwitchAt<cfg.downshiftCooldownMs;
   if(!inDownCooldown&&count>=cfg.minWindowSamples&&recentFastStreak<16&&(lastP95Ms>cfg.downP95Ms||lastMeanMs>cfg.downMeanMs)){
    slowFrames++;
    fastFrames=0;
    if(tier>0&&slowFrames>=cfg.downSustainFrames){
     downshift(now,width,height,dpr);
    }
   }else if(count>=cap&&lastP95Ms<cfg.upP95Ms&&lastMeanMs<cfg.upMeanMs&&severeCount===0&&(now-lastSwitchAt>=cfg.upshiftCooldownMs)){
    slowFrames=0;
    fastFrames=recoveryAllowed(width,height,dpr)?fastFrames+1:0;
    if(tier<2&&fastFrames>=cfg.upSustainFrames){
     trialFrom=tier;
     trialMean=lastMeanMs;
     trialP95=lastP95Ms;
     trialUpperArea=bufferArea(tier+1,width,height,dpr);
     trialHealthyFrames=0;
     rejectedMean[tier]=0;
     rejectedP95[tier]=0;
     rejectedUpperArea[tier]=0;
     tier++;
     lastSwitchAt=now;
     fastFrames=0;
     slowFrames=0;
     clearWindow();
    }
   }else{
    // Inside the hysteresis deadband (P95 in [17.5, 28.0] ms and Mean in [16.8, 23.0] ms)
    // or during post-switch cooldown: decay/hold counters to zero, preventing oscillation.
    slowFrames=0;
    fastFrames=0;
   }
   return tiers[tier];
  },
  pixelRatio,
  snapshot(){
   return {
    tier:tiers[tier],
    samples:count,
    meanMs:lastMeanMs,
    p95Ms:lastP95Ms,
    severeFrames:severeCount,
    severeBudgetMs:severeMs,
    slowFrames,
    fastFrames,
    latched:tier<2&&Boolean(rejectedMean[tier]||rejectedP95[tier]),
   };
  },
  dispose(){visibility?.removeEventListener?.('visibilitychange',resetSamples);}
 };
}

export const createVisibleAutoQualityGovernor=createAutoQualityGovernor;
