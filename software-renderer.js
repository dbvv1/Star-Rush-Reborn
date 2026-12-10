// Compatibility path for browsers without WebGL 2. The same course, vehicles,
// race state and controls are projected into perspective with Canvas 2D.
// Stable road-distance identities; the player only selects the visible window.
// Circuit anchors restart at the same physical seam, not at an unwrapped lap grid.
function softwareHouseAnchors(s,length,closed){
 const anchors=[];
 if(closed){
  const u=((s%length)+length)%length;
  for(let anchor=0;anchor<length;anchor+=40){
   let ds=anchor-u;ds-=Math.round(ds/length)*length;
   if(ds>=-40&&ds<210)anchors.push({s:anchor,ds});
  }
 }else{
  for(let anchor=Math.ceil((s-40)/40)*40;anchor<s+210;anchor+=40)anchors.push({s:anchor,ds:anchor-s});
 }
 return anchors;
}
const softwareSignColors=new WeakMap();
// Only existing directional sign meshes, using their actual scene transforms.
// This is a bounded compatibility consumer, not a general mesh renderer.
function softwareSignboards(items,meshes,project,w,h,eye){
 const selected=[];
 for(const item of items){
  if(!meshes.includes(item.mesh))continue;
  const q=project(transform(item.m,[0,2.28,0]));
  if(!q||q[2]>150||q[0]<-q[3]*3||q[0]>w+q[3]*3||q[1]<-q[3]*3||q[1]>h+q[3]*3)continue;
  selected.push({item,q});
 }
 return selected.sort((a,b)=>a.q[2]-b.q[2]).slice(0,6).map(({item,q})=>{
  const mesh=item.mesh,data=mesh.sourceData,indices=mesh.sourceIndices,points=[];
  const front=dot(sub(eye,transform(item.m,[0,2.28,0])),[item.m[8],item.m[9],item.m[10]])>=0;
  // Pinned signBoard order: one CY8 pole, panel, then six CY8 arrow bars.
  // Keep the panel from covering arrow fragments at oblique viewing angles.
  const arrowStart=indices.length-6*CY8.i.length;
  for(let i=0;i<data.length;i+=10)points.push(project(transform(item.m,[data[i],data[i+1],data[i+2]])));
  let colors=softwareSignColors.get(mesh);
  if(!colors){colors=[];for(let i=0;i<indices.length;i+=3){const at=indices[i]*10+6;colors.push('rgb('+[0,1,2].map(j=>Math.round(Math.pow(data[at+j],1/2.2)*255)).join(',')+')')}softwareSignColors.set(mesh,colors)}
  const triangles=[];
  for(let i=0;i<indices.length;i+=3){
   const p=[points[indices[i]],points[indices[i+1]],points[indices[i+2]]];
   // Match the existing near-plane policy: do not draw a partially invalid face.
   if(p.some(v=>!v))continue;
   const layer=i<CY8.i.length?0:i>=arrowStart?(front?2:1):(front?1:2);
   triangles.push({p,color:colors[i/3],layer,depth:(p[0][2]+p[1][2]+p[2][2])/3});
  }
  triangles.sort((a,b)=>a.layer-b.layer||b.depth-a.depth);
  return {kind:'sign',q,triangles};
 });
}
function drawSoftwareSign(ctx,sign){
 for(const {p,color} of sign.triangles){ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(p[0][0],p[0][1]);for(let i=1;i<p.length;i++)ctx.lineTo(p[i][0],p[i][1]);ctx.closePath();ctx.fill()}
}
// Narrow candidate-only consumer of the same fixed street/foundation meshes
// sent to Three. Unlike the compatibility house icons, these are real source
// triangles, colors and scene matrices. Canvas still has no terrain/shadows.
const softwareStreetColors=new WeakMap();
function softwareCoastStreet(items,project,w,h,eye=null){
 const faces=[];
 for(const item of items){
  if(!item.mesh.coastStreet)continue;
  const q=project(transform(item.m,[0,2.5,0]));
  if(!q||q[2]>210||q[0]<-q[3]*12||q[0]>w+q[3]*12||q[1]<-q[3]*12||q[1]>h+q[3]*12)continue;
  const {sourceData:data,sourceIndices:indices}=item.mesh,points=[],worldPoints=[];
  for(let j=0;j<data.length;j+=10){const p=transform(item.m,[data[j],data[j+1],data[j+2]]);worldPoints.push(p);points.push(project(p));}
  let colors=softwareStreetColors.get(item.mesh);
  if(!colors){colors=[];for(let j=0;j<indices.length;j+=3){const at=indices[j]*10+6;colors.push('rgb('+[0,1,2].map(k=>Math.round(Math.pow(data[at+k],1/2.2)*255)).join(',')+')')}softwareStreetColors.set(item.mesh,colors);}
  for(let j=0;j<indices.length;j+=3){
   // Visibility follows triangle winding, as Three FrontSide does. Source
   // normals can be smoothed across edges and must not decide face visibility.
   const a=worldPoints[indices[j]],b=worldPoints[indices[j+1]],c=worldPoints[indices[j+2]];
   if(eye&&dot(cross(sub(b,a),sub(c,a)),sub(eye,a))<=0)continue;
   const p=[points[indices[j]],points[indices[j+1]],points[indices[j+2]]];
   if(p.some(v=>!v))continue;
   if(p.every(v=>v[0]<0)||p.every(v=>v[0]>w)||p.every(v=>v[1]<0)||p.every(v=>v[1]>h))continue;
   const depth=(p[0][2]+p[1][2]+p[2][2])/3;
   faces.push({kind:'street',q:[0,0,depth],triangles:[{p,color:colors[j/3],depth}]});
  }
 }
 return faces.sort((a,b)=>b.q[2]-a.q[2]);
}
// Keep the established complete road painter order, including around bends
// whose sample depths fold back. Insert depth-sorted scenery between those
// atomic road groups; never let a road shoulder reorder across its asphalt.
function softwareDecorationOrder(decorations,roadGroups){
 const sorted=decorations.sort((a,b)=>b.q[2]-a.q[2]);
 if(!roadGroups.length)return sorted;
 const ordered=[];let at=0;
 for(const group of roadGroups){
  while(at<sorted.length&&sorted[at].q[2]>=group.q[2])ordered.push(sorted[at++]);
  ordered.push(group);
 }
 return ordered.concat(sorted.slice(at));
}
function drawSoftware(view){
 const ctx=softwareContext,w=canvas.width,h=canvas.height;ctx.setTransform(1,0,0,1,0,0);
 const gradient=ctx.createLinearGradient(0,0,0,h);gradient.addColorStop(0,'#96c8ee');gradient.addColorStop(.62,'#f2e6ee');gradient.addColorStop(.63,'#cbd8c1');gradient.addColorStop(1,'#bdcdb8');ctx.fillStyle=gradient;ctx.fillRect(0,0,w,h);
 const eye=view.eye,target=view.target,z=norm(sub(target,eye)),right=norm(cross(z,[0,1,0])),up=cross(right,z),f=h/(2*Math.tan(cameraFov*Math.PI/360));
 const project=p=>{const d=sub(p,eye),depth=dot(d,z);if(depth<.25)return null;return [w/2+dot(d,right)*f/depth,h/2-dot(d,up)*f/depth,depth,f/depth]};
 const streetActive=typeof coastalSpaceEnabled==='function'&&coastalSpaceEnabled();
 const roadFaces=[];let pendingRoad=null;
 const surface=(pts,col)=>{const q=pts.map(project);if(q.some(x=>!x))return;if(pendingRoad){pendingRoad.push({p:q,color:col});return;}ctx.fillStyle=col;ctx.beginPath();q.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.closePath();ctx.fill()};
 const absolute=p=>sub(p,view.origin),quads=[];
 for(let ds=-40;ds<240;ds+=5){const ss=player.s+ds,r0=road(ss),r1=road(ss+5);quads.push({d:ds,a:r0,b:r1})}
 for(const q of quads.reverse()){
  if(streetActive)pendingRoad=[];
  const pt=(r,l,y)=>absolute(add(add(r.p,mul(r.R,l)),[0,y,0])),kerb=(Math.floor((player.s+q.d)/5)&1)?'#f4e7cf':'#e2684e';
  surface([pt(q.a,-10,.0),pt(q.a,10,0),pt(q.b,10,0),pt(q.b,-10,0)],'#e3dce5');
  surface([pt(q.a,-7,.05),pt(q.a,7,.05),pt(q.b,7,.05),pt(q.b,-7,.05)],'#7b829a');
  for(const side of [-1,1]){const l0=Math.min(side*7,side*7.68),l1=Math.max(side*7,side*7.68);surface([pt(q.a,l0,.055),pt(q.a,l1,.055),pt(q.b,l1,.055),pt(q.b,l0,.055)],kerb)}
  if(Math.floor(q.d/5)%2===0)for(const l of [-2.3,2.3])surface([pt(q.a,l-.04,.06),pt(q.a,l+.04,.06),pt(q.b,l+.04,.06),pt(q.b,l-.04,.06)],'#e9edf1');
  for(const side of [-1,1])surface([pt(q.a,side*8.1,.4),pt(q.a,side*8.1,.8),pt(q.b,side*8.1,.8),pt(q.b,side*8.1,.4)],'#c0cfe2');
  if(pendingRoad?.length){
   const center=absolute(mul(add(q.a.p,q.b.p),.5)),depth=dot(sub(center,eye),z);
   roadFaces.push({kind:'road',q:[0,0,depth],triangles:pendingRoad});
  }
  pendingRoad=null;
 }
 const replaced=s=>streetActive&&coastalStreetReplaces(((s%CIRCUIT_LENGTH)+CIRCUIT_LENGTH)%CIRCUIT_LENGTH);
 const street=streetActive&&typeof drawList!=='undefined'?softwareCoastStreet(drawList,project,w,h,eye):[];
 const signs=typeof drawList!=='undefined'&&typeof scenicCache!=='undefined'?softwareSignboards(drawList,[scenicCache.get('left'),scenicCache.get('right')],project,w,h,eye):[];
 if(typeof softwareHouseAnchorsEnabled!=='undefined'&&softwareHouseAnchorsEnabled){
 const decorations=[...signs,...street];for(let ds=0;ds<210;ds+=20)for(const side of [-1,1]){if(replaced(Math.floor((player.s+ds)/20)*20))continue;const pos=atRoad(Math.floor((player.s+ds)/20)*20,side*12,0),q=project(absolute(pos));if(q)decorations.push({q,side,ds,pos,kind:'tree'})}
 for(const anchor of softwareHouseAnchors(player.s,CIRCUIT_LENGTH,raceMode==='circuit'))for(const side of [-1,1]){if(replaced(anchor.s))continue;const q=project(absolute(atRoad(anchor.s,side*20,0)));if(q)decorations.push({q,kind:'house'})}
 for(const x of softwareDecorationOrder(decorations,roadFaces)){if(x.kind==='sign'||x.kind==='street'||x.kind==='road'){drawSoftwareSign(ctx,x);continue}const [px,py,,sc]=x.q;if(x.kind==='tree'){ctx.fillStyle='#a78a95';ctx.fillRect(px-sc*.12,py-sc*3.5,sc*.24,sc*3.5);for(let j=0;j<4;j++){ctx.fillStyle=j%2?'#ffdaeb':'#efbbd4';ctx.beginPath();ctx.ellipse(px+Math.sin(j*2)*sc,py-sc*(3.3+j*.3),sc*1.6,sc*1.1,0,0,TAU);ctx.fill()}}else{const p=x.q;ctx.fillStyle='#f3e9dc';ctx.fillRect(p[0]-p[3]*3,p[1]-p[3]*5,p[3]*6,p[3]*5);ctx.fillStyle='#90a1c2';ctx.beginPath();ctx.moveTo(p[0]-p[3]*3.5,p[1]-p[3]*5);ctx.lineTo(p[0],p[1]-p[3]*6.3);ctx.lineTo(p[0]+p[3]*3.5,p[1]-p[3]*5);ctx.fill();ctx.fillStyle='#b1d9e5';for(let j=0;j<3;j++)ctx.fillRect(p[0]+(j-1.2)*p[3]*1.5,p[1]-p[3]*3.9,p[3],p[3]*1.2)}}
 }else{
 const decorations=[...signs,...street];for(let ds=0;ds<210;ds+=20)for(const side of [-1,1]){if(replaced(Math.floor((player.s+ds)/20)*20))continue;const pos=atRoad(Math.floor((player.s+ds)/20)*20,side*12,0),q=project(absolute(pos));if(q)decorations.push({q,side,ds,pos})}
 for(const x of softwareDecorationOrder(decorations,roadFaces)){if(x.kind==='sign'||x.kind==='street'||x.kind==='road'){drawSoftwareSign(ctx,x);continue}const [px,py,,sc]=x.q;ctx.fillStyle='#a78a95';ctx.fillRect(px-sc*.12,py-sc*3.5,sc*.24,sc*3.5);for(let j=0;j<4;j++){ctx.fillStyle=j%2?'#ffdaeb':'#efbbd4';ctx.beginPath();ctx.ellipse(px+Math.sin(j*2)*sc,py-sc*(3.3+j*.3),sc*1.6,sc*1.1,0,0,TAU);ctx.fill()}if(x.ds%40===0&&!replaced(player.s+x.ds)){const p=project(absolute(atRoad(player.s+x.ds,x.side*20,0)));if(p){ctx.fillStyle='#f3e9dc';ctx.fillRect(p[0]-p[3]*3,p[1]-p[3]*5,p[3]*6,p[3]*5);ctx.fillStyle='#90a1c2';ctx.beginPath();ctx.moveTo(p[0]-p[3]*3.5,p[1]-p[3]*5);ctx.lineTo(p[0],p[1]-p[3]*6.3);ctx.lineTo(p[0]+p[3]*3.5,p[1]-p[3]*5);ctx.fill();ctx.fillStyle='#b1d9e5';for(let j=0;j<3;j++)ctx.fillRect(p[0]+(j-1.2)*p[3]*1.5,p[1]-p[3]*3.9,p[3],p[3]*1.2)}}}
 }
 for(const mark of skids)if(mark.life>0){const q=project(absolute(mark.p));if(q){ctx.fillStyle='#414957';ctx.fillRect(q[0],q[1],Math.max(1,q[3]*.12),Math.max(2,q[3]*mark.length))}}
 for(const ch of chunks.values())for(const e of ch.entities.concat(ch.roadsideProps||[])){if(Math.abs(courseDelta(e.s,player.s))>170)continue;const q=project(absolute(atRoad(e.s+(e.ds||0),e.l+(e.dl||0),.2)));if(!q||e.kind==='coin'&&e.hitLap===Math.max(0,Math.floor(player.s/CIRCUIT_LENGTH)))continue;const [x,y,,sc]=q;if(e.kind==='coin'){ctx.fillStyle='#ffe2a0';ctx.beginPath();ctx.ellipse(x,y-sc*.8,sc*.25,sc*.38,0,0,TAU);ctx.fill()}else if(e.kind==='pad'){const r=road(e.s),p=(ds,l)=>absolute(atRoad(e.s+ds,e.l+l,.07));surface([p(-1.2,-1.5),p(1.2,-1.5),p(1.2,1.5),p(-1.2,1.5)],'#92e3e5')}else if(e.kind==='ramp'){const p=(ds,l,y)=>absolute(atRoad(e.s+ds,e.l+l,y));surface([p(-1.4,-1.5,.08),p(1.4,-1.5,.85),p(1.4,1.5,.85),p(-1.4,1.5,.08)],'#bfa9e3')}else if(e.kind==='cone'){ctx.fillStyle='#eebd92';ctx.beginPath();ctx.moveTo(x,y-sc*.8);ctx.lineTo(x-sc*.35,y);ctx.lineTo(x+sc*.35,y);ctx.fill()}else if(e.kind==='barrier'){ctx.fillStyle='#edacbb';ctx.fillRect(x-sc,y-sc*.7,sc*2,sc*.7)}}
 const karts=[],paintKart=(s,l,yaw,jump,col,alpha=1,{braking=false,steer=0}={},pos0=null,q0=null)=>{
  const rr=road(s),jh=Number.isFinite(jump)?jump:0,yw=Number.isFinite(yaw)?yaw:0,pos=pos0||atRoad(s,l,.05+jh),q=q0||project(absolute(pos));
  if(!q)return;
  if(alpha>=.9){
   const air=Math.max(0,jh),qs=project(absolute(atRoad(s,l,.055)));
   if(qs){const shrink=1/(1+air*.38);ctx.globalAlpha=alpha*(.34/(1+air*.75));ctx.fillStyle='#273145';ctx.beginPath();ctx.ellipse(qs[0],qs[1],Math.max(.5,qs[3]*1.38*shrink),Math.max(.25,qs[3]*.54*shrink),0,0,TAU);ctx.fill()}
  }
  ctx.globalAlpha=alpha;
  const st=Math.max(-1,Math.min(1,Number(steer)||0)),roll=-st*.085,cy=Math.cos(yw),sy=Math.sin(yw);
  const point=(x,y,z0,tilt=1)=>{const ang=roll*tilt,cr=Math.cos(ang),sr=Math.sin(ang),dy=y-.35,zr=z0*cr-dy*sr,yr=.35+z0*sr+dy*cr;return absolute(add(pos,add(mul(rr.T,x*cy-zr*sy),add(mul(rr.R,x*sy+zr*cy),[0,yr,0]))))};
  const rearFacing=dot(sub(eye,absolute(pos)),add(mul(rr.T,cy),mul(rr.R,sy)))<=0;
  const paintTail=()=>{
   surface([point(-1.61,.32,-.76),point(-1.61,.32,.76),point(-1.61,.64,.76),point(-1.61,.64,-.76)],col);
   for(const side of [-1,1]){
    const z0=Math.min(side*.36,side*.68),z1=Math.max(side*.36,side*.68);
    if(braking){const g=project(point(-1.63,.51,side*.52));if(g){ctx.globalAlpha=alpha*.32;ctx.fillStyle='#ff2e55';ctx.beginPath();ctx.ellipse(g[0],g[1],Math.max(.4,g[3]*.26),Math.max(.25,g[3]*.16),0,0,TAU);ctx.fill();ctx.globalAlpha=alpha}}
    surface([point(-1.63,.44,z0),point(-1.63,.44,z1),point(-1.63,.58,z1),point(-1.63,.58,z0)],braking?'#ff2e55':'#9e526b');
    if(braking){const c0=Math.min(side*.43,side*.61),c1=Math.max(side*.43,side*.61);surface([point(-1.64,.48,c0),point(-1.64,.48,c1),point(-1.64,.54,c1),point(-1.64,.54,c0)],'#ffd8e1')}
   }
  };
  if(!rearFacing)paintTail();
  surface([point(-1.6,.3,-.8),point(1.6,.3,-.8),point(1.6,.7,.8),point(-1.6,.7,.8)],col);
  surface([point(-1.6,.65,-.8),point(1.6,.65,-.8),point(1.6,.65,.8),point(-1.6,.65,.8)],'#eef1f7');
  if(rearFacing)paintTail();
  for(const x of [-1,1])for(const z0 of [-.87,.87]){const qp=project(point(x,.35,z0,0));if(qp){ctx.fillStyle='#3c4357';ctx.beginPath();ctx.ellipse(qp[0],qp[1],q[3]*.24,q[3]*.34,0,0,TAU);ctx.fill()}}
  const head=project(point(-.3,1.6,0,.6));if(head){ctx.fillStyle='#f3d2be';ctx.beginPath();ctx.arc(head[0],head[1],q[3]*.33,0,TAU);ctx.fill();ctx.fillStyle='#a9abe4';ctx.beginPath();ctx.ellipse(head[0],head[1]-q[3]*.18,q[3]*.36,q[3]*.20,0,Math.PI,TAU);ctx.fill()}
  ctx.globalAlpha=1;
 };
 const drawKart=(s,l,yaw,jump,col,alpha=1,opts={})=>{const jh=Number.isFinite(jump)?jump:0,pos=atRoad(s,l,.05+jh),q=project(absolute(pos));if(q)karts.push({depth:q[2],draw:()=>paintKart(s,l,yaw,jh,col,alpha,opts,pos,q)})};
 if(settings.line&&state==='running')for(let i=8;i>=0;i--){const s=player.s+12+i*9,r=road(s),l=clamp(r.curv*80,-2.1,2.1),p=(ds,dl)=>absolute(atRoad(s+ds,l+dl,.09));surface([p(-.6,-.4),p(.3,0),p(-.6,.4),p(-.2,0)],routeArrowNeedsBrake(r.curv,player.speed)?'#f0b7c3':'#a5dbe6')}
 if(ghostPose&&state==='running')drawKart(ghostPose.s,ghostPose.l,ghostPose.yaw,ghostPose.jump,'#b8e9e6',.35)
 if(typeof raceBots!=='undefined')for(const bot of raceBots)drawKart(bot.s,bot.l,bot.yaw||0,bot.jump||0,bot.color,1,{braking:Boolean(bot.braking),steer:bot.roadSteer||0});
 if(typeof net!=='undefined'&&net.room)for(const peer of net.peers.values())if(peer.position)drawKart(peer.position.s,peer.position.l,peer.position.yaw,peer.position.jump,'#eab5ce',1,{braking:Boolean(peer.position.braking),steer:peer.position.steer||0});
 if(player.mini>0||player.nitroTime>0||player.pad>0){const p=project(absolute(atRoad(player.s-2,player.l,.4+(Number.isFinite(player.jump)?player.jump:0))));if(p)karts.push({depth:p[2],draw:()=>{ctx.fillStyle=player.nitroTime>0?'#bcb2ff99':'#95edff99';ctx.beginPath();ctx.ellipse(p[0],p[1],p[3]*.7,p[3]*.45,0,0,TAU);ctx.fill()}})}
 drawKart(player.s,player.l,player.yaw,player.jump,typeof profile!=='undefined'?profile.paint:'#8ccde4',1,{braking:typeof input!=='undefined'&&Boolean(input?.brake)&&state==='running',steer:typeof steering!=='undefined'?steering:0});
 karts.sort((a,b)=>b.depth-a.depth);
 for(const k of karts)k.draw();
}
