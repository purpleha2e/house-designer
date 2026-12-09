import{o as e}from"./three.module-Cw_MMAiF.js";import{$a as t,$i as n,Ar as r,Er as i,Ln as a,Or as o,Qi as s,Qr as c,Rt as l,U as u,Yt as d,ar as f,co as p,da as m,eo as h,ft as g,gr as _,ir as v,jt as y,mt as b,rr as x}from"./three.core-CpYT6u8q.js";import{i as S,n as C,t as w}from"./calibration-BJ7Ertfu.js";/* empty css              */var T=new h(.85,1.35,.85),E=new h(-1.3,T.y/2,0);function D(){let e=[],t=(t,n,r,i,a=0,o=[.72,.7,.65])=>{e.push({name:t,centre:new h(...n),u:new h(...r),v:new h(...i),colour:new h(...o),kind:a})};for(let e of[-2,2]){let n=e<0?`Left`:`Right`;t(`${n} floor`,[e,0,0],[2,0,0],[0,0,-3],1,[.39,.29,.19]),t(`${n} ceiling`,[e,3,0],[2,0,0],[0,0,3]),t(`${n} front wall`,[e,1.5,3],[-2,0,0],[0,1.5,0]),t(`${n} below window`,[e,.45,-3],[2,0,0],[0,.45,0]),t(`${n} above window`,[e,2.7,-3],[2,0,0],[0,.3,0]);for(let r of[-1.55,1.55])t(`${n} window side`,[e+r,1.65,-3],[.45,0,0],[0,.75,0]);t(`${n} sky`,[e,1.65,-3.01],[1.1,0,0],[0,.75,0],3,[...C])}t(`Left side wall`,[-4,1.5,0],[0,0,-3],[0,1.5,0]),t(`Right side wall`,[4,1.5,0],[0,0,3],[0,1.5,0]);for(let e of[-1,1]){for(let n of[-1.9,1.9])t(`Partition`,[e*.06,1.5,n],[0,0,-e*1.1],[0,1.5,0]);t(`Door header`,[e*.06,2.6,0],[0,0,-e*.8],[0,.4,0])}t(`Door jamb`,[0,1.1,-.8],[.06,0,0],[0,1.1,0]),t(`Door jamb`,[0,1.1,.8],[-.06,0,0],[0,1.1,0]),t(`Door soffit`,[0,2.2,0],[.06,0,0],[0,0,.8]);let n=e.length,{x:r,y:i,z:a}=T.clone().multiplyScalar(.5);t(`Cabinet right`,[r,0,0],[0,0,-a],[0,i,0],2,[.32,.19,.09]),t(`Cabinet left`,[-r,0,0],[0,0,a],[0,i,0],2,[.32,.19,.09]),t(`Cabinet top`,[0,i,0],[r,0,0],[0,0,-a],2,[.32,.19,.09]),t(`Cabinet base`,[0,-i,0],[r,0,0],[0,0,a],2,[.32,.19,.09]),t(`Cabinet front`,[0,0,a],[r,0,0],[0,i,0],2,[.32,.19,.09]),t(`Cabinet back`,[0,0,-a],[-r,0,0],[0,i,0],2,[.32,.19,.09]);let o=e.slice(n).map(e=>e.centre.clone()),s=t=>e.slice(n).forEach((e,n)=>e.centre.copy(o[n]).add(t));if(s(E),e.length>48)throw Error(`Surface-card capacity exceeded`);return{cards:e,cabinetStart:n,moveCabinet:s}}var O=`varying vec2 vUv;
void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}`,k=`
uniform sampler2D cardData;
uniform sampler2D directCache;
uniform sampler2D historyCache;
uniform vec2 atlasSize;
uniform int cardCount;
uniform vec3 rugColour;
uniform vec3 cabinet;
uniform vec2 lamps;
uniform float sky;
const float PI=3.14159265359;
const float TILE=32.0;
const float COLS=8.0;
struct Card {vec3 p;vec3 u;vec3 v;vec3 n;vec3 colour;float kind;};
Card cardAt(int id){
  vec4 a=texelFetch(cardData,ivec2(0,id),0),b=texelFetch(cardData,ivec2(1,id),0);
  vec4 c=texelFetch(cardData,ivec2(2,id),0),d=texelFetch(cardData,ivec2(3,id),0);
  return Card(a.xyz,b.xyz,c.xyz,normalize(cross(b.xyz,c.xyz)),d.xyz,d.w);
}
vec2 atlasUV(int id,vec2 uv){
  vec2 tile=vec2(mod(float(id),COLS),floor(float(id)/COLS))*TILE;
  return (tile+clamp(uv*TILE,vec2(.5),vec2(TILE-.5)))/atlasSize;
}
vec3 albedo(Card c,vec3 p){
  if(c.kind==1.0){
    if(p.x> -3.5&&p.x< -.5&&p.z> -1.5&&p.z<1.3)return rugColour;
    float board=step(.025,fract(p.x*3.0));
    return c.colour*mix(.65,1.0,board);
  }
  return c.colour;
}
bool boxHit(vec3 p,vec3 d,float limit,vec3 lo,vec3 hi){
  vec3 inv=sign(d+vec3(1e-8))/max(abs(d),vec3(1e-8));
  vec3 a=(lo-p)*inv,b=(hi-p)*inv;
  float near=max(max(min(a.x,b.x),min(a.y,b.y)),min(a.z,b.z));
  float far=min(min(max(a.x,b.x),max(a.y,b.y)),max(a.z,b.z));
  return far>max(near,.002)&&near<limit-.004;
}
float visibility(vec3 p,vec3 d,float distance){
  if(boxHit(p,d,distance,vec3(-.06,0.,-3.),vec3(.06,3.,-.8)))return 0.;
  if(boxHit(p,d,distance,vec3(-.06,0.,.8),vec3(.06,3.,3.)))return 0.;
  if(boxHit(p,d,distance,vec3(-.06,2.2,-.8),vec3(.06,3.,.8)))return 0.;
  if(boxHit(p,d,distance,cabinet-vec3(.425,.675,.425),cabinet+vec3(.425,.675,.425)))return 0.;
  return 1.;
}
vec3 directLight(Card c,vec3 p){
  if(c.kind==3.0)return c.colour*sky*${3 .toFixed(1)};
  vec3 irradiance=vec3(0.);
  for(int i=0;i<2;i++){
    vec3 delta=vec3(i==0?-2.:2.,2.65,0.)-p;
    float r2=max(dot(delta,delta),.04),dist=sqrt(r2);
    vec3 d=delta/dist;
    float power=i==0?lamps.x:lamps.y;
    irradiance+=vec3(1.,.91,.77)*power/(4.*PI*r2)*max(dot(c.n,d),0.)*visibility(p+c.n*.004,d,dist);
  }
  return albedo(c,p)*irradiance/PI;
}
int trace(vec3 p,vec3 d,out vec2 uv){
  float nearest=100.;int hit=-1;
  for(int i=0;i<48;i++){
    if(i>=cardCount)break;
    Card c=cardAt(i);
    float denominator=dot(c.n,d);
    if(abs(denominator)<.00001)continue;
    float t=dot(c.n,c.p-p)/denominator;
    if(t<.003||t>=nearest)continue;
    vec3 q=p+d*t-c.p;
    vec2 xy=vec2(dot(q,c.u)/dot(c.u,c.u),dot(q,c.v)/dot(c.v,c.v));
    if(any(greaterThan(abs(xy),vec2(1.00001))))continue;
    nearest=t;hit=i;uv=xy*.5+.5;
  }
  return hit;
}
`,A=k+`
void main(){
  ivec2 tile=ivec2(gl_FragCoord.xy/TILE);
  int id=tile.y*8+tile.x;
  if(id>=cardCount){gl_FragColor=vec4(0.);return;}
  vec2 uv=mod(gl_FragCoord.xy,TILE)/TILE;
  Card c=cardAt(id);
  vec3 p=c.p+c.u*(uv.x*2.-1.)+c.v*(uv.y*2.-1.);
  gl_FragColor=vec4(directLight(c,p),1.);
}`,j=k+`
uniform float frame;
uniform float blend;
float hash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
void main(){
  ivec2 tile=ivec2(gl_FragCoord.xy/TILE);int id=tile.y*8+tile.x;
  if(id>=cardCount){gl_FragColor=vec4(0.);return;}
  Card c=cardAt(id);
  if(c.kind==3.0){gl_FragColor=vec4(0.);return;}
  vec2 uv=mod(gl_FragCoord.xy,TILE)/TILE;
  vec3 p=c.p+c.u*(uv.x*2.-1.)+c.v*(uv.y*2.-1.)+c.n*.006;
  vec3 sum=vec3(0.);
  // Cosine-weighted hemisphere sampling integrates E / pi. The reflected
  // radiance at a hit is direct + albedo * previous incoming light.
  float rotation=hash(vec3(gl_FragCoord.xy,frame));
  for(int sampleIndex=0;sampleIndex<8;sampleIndex++){
    float a=(float(sampleIndex)+hash(vec3(gl_FragCoord.yx,frame+7.)))/8.;
    float b=fract(float(sampleIndex)*.61803398875+rotation);
    vec3 d=normalize(c.u)*sqrt(a)*cos(2.*PI*b)+normalize(c.v)*sqrt(a)*sin(2.*PI*b)+c.n*sqrt(1.-a);
    vec2 hitUV;int hit=trace(p,d,hitUV);
    if(hit<0)continue;
    Card h=cardAt(hit);
    if(dot(h.n,-d)<=0.)continue;
    vec2 lookup=atlasUV(hit,hitUV);
    vec3 hp=h.p+h.u*(hitUV.x*2.-1.)+h.v*(hitUV.y*2.-1.);
    sum+=texture2D(directCache,lookup).rgb+albedo(h,hp)*texture2D(historyCache,lookup).rgb;
  }
  vec3 old=texture2D(historyCache,atlasUV(id,uv)).rgb;
  gl_FragColor=vec4(mix(old,sum/8.,blend),1.);
}`,M=`varying vec3 worldPosition;varying vec2 surfaceUV;
void main(){surfaceUV=uv;vec4 world=modelMatrix*vec4(position,1.);worldPosition=world.xyz;gl_Position=projectionMatrix*viewMatrix*world;}`,N=k+`
uniform sampler2D filterSource;
uniform vec2 filterDirection;
void main(){
  ivec2 tile=ivec2(gl_FragCoord.xy/TILE);int id=tile.y*8+tile.x;
  if(id>=cardCount){gl_FragColor=vec4(0.);return;}
  vec2 uv=mod(gl_FragCoord.xy,TILE)/TILE;
  vec3 sum=vec3(0.);
  float total=0.;
  for(int offset=-3;offset<=3;offset++){
    float weight=exp(-float(offset*offset)/(2.*${w}*${w}));
    // atlasUV clamps to texel centres in this card, including the tile border.
    // Filtering must never borrow light from the neighbouring surface tile.
    sum+=texture2D(filterSource,atlasUV(id,uv+filterDirection*float(offset)/TILE)).rgb*weight;
    total+=weight;
  }
  gl_FragColor=vec4(sum/total,1.);
}`,P=k+`
uniform int surfaceId;
uniform float indirectEnabled;
uniform sampler2D filteredCache;
varying vec3 worldPosition;varying vec2 surfaceUV;
void main(){
  Card c=cardAt(surfaceId);
  vec3 radiance=directLight(c,worldPosition);
  if(c.kind!=3.){
    // Only incoming bounce is smoothed; albedo and direct shadows stay sharp.
    vec3 incoming=texture2D(filteredCache,atlasUV(surfaceId,surfaceUV)).rgb;
    radiance+=indirectEnabled*albedo(c,worldPosition)*incoming;
  }
  gl_FragColor=vec4(radiance,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,F=(e,t)=>e.length?[...e].sort((e,t)=>e-t)[Math.min(e.length-1,Math.floor(e.length*t))]:null,I={neutral:[.62,.59,.52],red:[.68,.035,.025],blue:[.035,.12,.64]},L=class{renderer;scene=new s;camera=new o(65,1,.04,50);geometry=D();cabinet=E.clone();settings={lamps:[!0,!0],rug:`red`,daylight:!0,indirect:!0};cardPixels=new Float32Array(768);cardTexture=new g(this.cardPixels,4,48,c,l);width=256;height=Math.ceil(this.geometry.cards.length/8)*32;targets=[this.target(),this.target()];direct=this.target();filterScratch=this.target();filtered=this.target();fullscreen=new s;flatCamera=new i(-1,1,1,-1,0,1);plane=new r(2,2);shared={cardData:{value:this.cardTexture},directCache:{value:this.direct.texture},historyCache:{value:this.targets[0].texture},filteredCache:{value:this.filtered.texture},filterSource:{value:this.targets[0].texture},filterDirection:{value:new t(1,0)},atlasSize:{value:new t(this.width,this.height)},cardCount:{value:this.geometry.cards.length},rugColour:{value:new h(...I.red)},cabinet:{value:this.cabinet},lamps:{value:new t(90,90)},sky:{value:1},frame:{value:0},blend:{value:.15},indirectEnabled:{value:1}};directMaterial=new n({vertexShader:O,fragmentShader:A,uniforms:this.shared,depthTest:!1,depthWrite:!1});bounceMaterial=new n({vertexShader:O,fragmentShader:j,uniforms:this.shared,depthTest:!1,depthWrite:!1});filterMaterial=new n({vertexShader:O,fragmentShader:N,uniforms:this.shared,depthTest:!1,depthWrite:!1});copyMaterial=new n({vertexShader:O,depthTest:!1,depthWrite:!1,fragmentShader:`uniform sampler2D historyCache;varying vec2 vUv;void main(){gl_FragColor=texture2D(historyCache,vUv);}`,uniforms:this.shared});quad=new v(this.plane,this.copyMaterial);surfaces=[];bulbs=[];lastUpdated=this.geometry.cards.map(()=>-100);histories=this.geometry.cards.map(()=>0);gpuQueries=[];gpuSamples=[];frameTimes=[];cpuTimes=[];changes=[];gl;timer;index=0;directDirty=!0;frame=0;previousTime=0;lastBudgetChange=0;budgetMs=2;tilesPerFrame=8;started=!1;readyAt=0;startedAt=performance.now();animation=0;host;onFrame;device;constructor(t,r){if(this.host=t,this.onFrame=r,this.renderer=new e({antialias:!0,alpha:!1,powerPreference:`high-performance`}),this.renderer.setPixelRatio(window.devicePixelRatio),this.renderer.toneMapping=4,this.renderer.toneMappingExposure=1,this.renderer.setClearColor(new u(`#10141a`)),t.append(this.renderer.domElement),this.gl=this.renderer.getContext(),!this.gl.getExtension(`EXT_color_buffer_float`))throw Error(`This prototype requires floating-point WebGL2 render targets.`);this.timer=this.gl.getExtension(`EXT_disjoint_timer_query_webgl2`);let i=this.gl.getExtension(`WEBGL_debug_renderer_info`);this.device={renderer:i?this.gl.getParameter(i.UNMASKED_RENDERER_WEBGL):this.gl.getParameter(this.gl.RENDERER),vendor:i?this.gl.getParameter(i.UNMASKED_VENDOR_WEBGL):this.gl.getParameter(this.gl.VENDOR),timerQueries:!!this.timer},this.cardTexture.minFilter=this.cardTexture.magFilter=_,this.uploadCards(),this.fullscreen.add(this.quad),this.geometry.cards.forEach((e,t)=>{let r=new n({vertexShader:M,fragmentShader:P,uniforms:{...this.shared,surfaceId:{value:t}}}),i=new v(this.plane,r);i.name=e.name,i.matrixAutoUpdate=!1,this.surfaces.push(i),this.scene.add(i)}),this.syncSurfaces();for(let e of[-2,2]){let t=new v(new m(.07,16,8),new f({color:`#fff3c7`}));t.position.set(e,2.65,0),this.bulbs.push(t),this.scene.add(t)}this.camera.position.set(-2.7,1.55,2.2),this.camera.lookAt(.25,1.2,-.5),this.resize()}target(){return new p(this.width,this.height,{type:d,minFilter:a,magFilter:a,depthBuffer:!1})}uploadCards(){this.geometry.cards.forEach((e,t)=>{this.cardPixels.set([...e.centre.toArray(),0,...e.u.toArray(),0,...e.v.toArray(),0,...e.colour.toArray(),e.kind],t*16)}),this.cardTexture.needsUpdate=!0}syncSurfaces(){this.geometry.cards.forEach((e,t)=>{let n=new h().crossVectors(e.u,e.v).normalize();this.surfaces[t].matrix.copy(new x().makeBasis(e.u,e.v,n).setPosition(e.centre)),this.surfaces[t].matrixWorldNeedsUpdate=!0})}resize(){this.renderer.setSize(this.host.clientWidth,this.host.clientHeight),this.camera.aspect=this.host.clientWidth/this.host.clientHeight,this.camera.updateProjectionMatrix()}changed(e){this.directDirty=!0,this.histories.fill(0),this.changes.push({kind:e,at:performance.now(),pending:new Set(this.geometry.cards.map((e,t)=>t))}),this.changes.length>30&&this.changes.shift()}setLamp(e,t){this.settings.lamps[e]=t,this.shared.lamps.value.set(this.settings.lamps[0]?90:0,this.settings.lamps[1]?90:0),this.bulbs[e].material.color.set(t?`#fff3c7`:`#333333`),this.changed(`lamp-${e}-${t?`on`:`off`}`)}setRug(e){this.settings.rug=e,this.shared.rugColour.value.fromArray(I[e]),this.changed(`rug-${e}`)}setDaylight(e){this.settings.daylight=e,this.shared.sky.value=+!!e,this.changed(`daylight-${e}`)}setIndirect(e){this.settings.indirect=e,this.shared.indirectEnabled.value=+!!e}setCabinet(e){this.cabinet.x=Math.max(-3.3,Math.min(3.3,e)),this.geometry.moveCabinet(this.cabinet),this.uploadCards(),this.syncSurfaces(),this.changed(`cabinet`)}pollTimers(){if(this.timer){if(this.gl.getParameter(this.timer.GPU_DISJOINT_EXT)){this.gpuQueries.forEach(({query:e})=>this.gl.deleteQuery(e)),this.gpuQueries.length=0;return}for(;this.gpuQueries.length&&this.gl.getQueryParameter(this.gpuQueries[0].query,this.gl.QUERY_RESULT_AVAILABLE);){let e=this.gpuQueries.shift(),t=Number(this.gl.getQueryParameter(e.query,this.gl.QUERY_RESULT))/1e6;if(this.gl.deleteQuery(e.query),this.gpuSamples.push({kind:e.kind,ms:t,tiles:e.tiles}),this.gpuSamples.length>600&&this.gpuSamples.shift(),e.kind===`lighting`&&this.frame-this.lastBudgetChange>30&&t>0){let n=Math.max(1,Math.min(16,Math.floor(e.tiles*this.budgetMs/t)));this.tilesPerFrame+=Math.sign(n-this.tilesPerFrame),this.lastBudgetChange=this.frame}}}}beginTimer(e){if(!this.timer||this.gpuQueries.length>=8)return null;let t=this.gl.createQuery();return this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT,t),{query:t,kind:e,tiles:this.tilesPerFrame}}endTimer(e){!e||!this.timer||(this.gl.endQuery(this.timer.TIME_ELAPSED_EXT),this.gpuQueries.push(e))}lightingStep(){let e=this.renderer;this.directDirty&&=(this.quad.material=this.directMaterial,e.setRenderTarget(this.direct),e.render(this.fullscreen,this.flatCamera),!1);let t=this.targets[1-this.index];this.quad.material=this.copyMaterial,e.setRenderTarget(t),e.render(this.fullscreen,this.flatCamera);let n=this.geometry.cards.map((e,t)=>{let n=Math.max(0,3-e.centre.distanceTo(this.camera.position)*.35);return{id:t,priority:this.frame-this.lastUpdated[t]+n}}).sort((e,t)=>t.priority-e.priority).slice(0,this.tilesPerFrame);e.setScissorTest(!0),this.quad.material=this.bounceMaterial;for(let{id:t}of n){this.shared.frame.value=this.frame,this.shared.blend.value=S(this.histories[t]),this.histories[t]++===0&&this.frame<10&&(this.shared.blend.value=1);let n=e.getPixelRatio();e.setScissor(t%8*32/n,Math.floor(t/8)*32/n,32/n,32/n),e.render(this.fullscreen,this.flatCamera),this.lastUpdated[t]=this.frame;for(let e of this.changes)e.pending.delete(t)&&(e.firstUpdateMs??=performance.now()-e.at,e.pending.size||(e.fullSweepMs=performance.now()-e.at))}e.setScissorTest(!1),this.index=1-this.index,this.shared.historyCache.value=this.targets[this.index].texture,this.quad.material=this.filterMaterial,this.shared.filterSource.value=this.targets[this.index].texture,this.shared.filterDirection.value.set(1,0),e.setRenderTarget(this.filterScratch),e.render(this.fullscreen,this.flatCamera),this.shared.filterSource.value=this.filterScratch.texture,this.shared.filterDirection.value.set(0,1),e.setRenderTarget(this.filtered),e.render(this.fullscreen,this.flatCamera)}async start(e){for(let e of[...this.targets,this.direct,this.filterScratch,this.filtered])this.renderer.setRenderTarget(e),this.renderer.setClearColor(0,0),this.renderer.clear();for(let e of[this.copyMaterial,this.directMaterial,this.bounceMaterial,this.filterMaterial])this.quad.material=e,await this.renderer.compileAsync(this.fullscreen,this.flatCamera);this.renderer.setRenderTarget(null),await this.renderer.compileAsync(this.scene,this.camera),this.readyAt=performance.now(),this.started=!0;let t=n=>{if(this.animation=requestAnimationFrame(t),document.hidden){this.previousTime=0;return}let r=this.previousTime?n-this.previousTime:16.67;this.previousTime=n,e(Math.min(r/1e3,.05)),this.camera.updateMatrixWorld(),this.pollTimers();let i=performance.now(),a=this.frame%4==0,o=this.beginTimer(a?`frame`:`lighting`);this.lightingStep(),a||this.endTimer(o),this.renderer.setRenderTarget(null),this.renderer.render(this.scene,this.camera),a&&this.endTimer(o),this.frameTimes.push(r),this.cpuTimes.push(performance.now()-i),this.frameTimes.length>600&&(this.frameTimes.shift(),this.cpuTimes.shift()),this.frame++,this.onFrame()};this.animation=requestAnimationFrame(t)}stats(){let e=e=>this.gpuSamples.filter(t=>t.kind===e).map(e=>e.ms),t=F(this.frameTimes,.5);return{ready:this.started,frames:this.frame,startupMs:this.readyAt-this.startedAt,fps:t?1e3/t:null,frameMedianMs:t,frameP95Ms:F(this.frameTimes,.95),frameMaxMs:Math.max(0,...this.frameTimes),cpuP95Ms:F(this.cpuTimes,.95),lightingGpuMedianMs:F(e(`lighting`),.5),lightingGpuP95Ms:F(e(`lighting`),.95),frameGpuMedianMs:F(e(`frame`),.5),frameGpuP95Ms:F(e(`frame`),.95),viewport:{width:this.renderer.domElement.width,height:this.renderer.domElement.height,pixelRatio:this.renderer.getPixelRatio()},cards:this.geometry.cards.length,tileResolution:32,raysPerTexel:8,tilesPerFrame:this.tilesPerFrame,lightingBudgetMs:this.budgetMs,programs:this.renderer.info.programs?.length??0,device:this.device,settings:{...this.settings,cabinetX:this.cabinet.x},changes:this.changes.map(({kind:e,firstUpdateMs:t,fullSweepMs:n,pending:r})=>({kind:e,firstUpdateMs:t,fullSweepMs:n,pendingCards:r.size}))}}resetMeasurements(){this.frameTimes.length=0,this.cpuTimes.length=0,this.gpuSamples.length=0,this.changes.length=0}async measureCard(e,t=`indirect`,n={x:8,y:4,width:8,height:6}){let r=this.geometry.cards.findIndex(t=>t.name===e);if(r<0)throw Error(`Unknown surface: ${e}`);let{x:i,y:a,width:o,height:s}=n,c=new Uint16Array(o*s*4),l=t===`direct`?this.direct:t===`filtered`?this.filtered:this.targets[this.index];await this.renderer.readRenderTargetPixelsAsync(l,r%8*32+i,Math.floor(r/8)*32+a,o,s,c);let u=[0,0,0];for(let e=0;e<c.length;e+=4)for(let t=0;t<3;t++)u[t]+=b.fromHalfFloat(c[e+t])/(o*s);let d=(e,t)=>{let n=(t*o+e)*4;return b.fromHalfFloat(c[n])*.2126+b.fromHalfFloat(c[n+1])*.7152+b.fromHalfFloat(c[n+2])*.0722},f=0,p=0;for(let e=1;e<s-1;e++)for(let t=1;t<o-1;t++){let n=d(t,e)-(d(t-1,e)+d(t+1,e)+d(t,e-1)+d(t,e+1))/4;f+=n*n,p++}return{name:e,kind:t,rgb:u,roughness:p?Math.sqrt(f/p):0}}dispose(){cancelAnimationFrame(this.animation),this.gpuQueries.forEach(({query:e})=>this.gl.deleteQuery(e)),this.targets.forEach(e=>e.dispose()),this.direct.dispose(),this.filterScratch.dispose(),this.filtered.dispose(),this.cardTexture.dispose(),this.plane.dispose(),this.surfaces.forEach(e=>e.material.dispose()),this.bulbs.forEach(e=>{e.geometry.dispose(),e.material.dispose()}),this.directMaterial.dispose(),this.bounceMaterial.dispose(),this.filterMaterial.dispose(),this.copyMaterial.dispose(),this.renderer.dispose()}};document.querySelector(`#lab`).innerHTML=`
<aside>
  <div class="eyebrow">HABRENO · EXPERIMENT</div>
  <h1>Live lighting lab</h1>
  <p>Two rooms. Changing light. Watch reflections of colour spread from the rug onto the walls.</p>
  <h2>Lights</h2>
  <label class="switch">Room lights<input id="room-lights" type="checkbox" checked></label>
  <label class="switch">Left room<input id="left-lamp" type="checkbox" checked></label>
  <label class="switch">Right room<input id="right-lamp" type="checkbox" checked></label>
  <label class="switch">Daylight<input id="daylight" type="checkbox" checked></label>
  <label class="switch">Bounced light<input id="indirect" type="checkbox" checked></label>
  <h2>Rug colour</h2>
  <div class="choices rug"><button data-rug="neutral" style="--swatch:#c4baa3" aria-pressed="false">Neutral</button><button data-rug="red" style="--swatch:#e05c48" aria-pressed="true">Red</button><button data-rug="blue" style="--swatch:#719eea" aria-pressed="false">Blue</button></div>
  <h2>Move the cabinet</h2>
  <input id="cabinet" type="range" min="-3.2" max="3.2" value="-1.3" step=".05" aria-label="Cabinet position">
  <div class="range-caption"><span>Left room</span><span>Right room</span></div>
  <h2>Look around</h2>
  <div class="choices"><button data-view="left">Left room</button><button data-view="door">Doorway</button><button data-view="right">Right room</button></div>
  <details><summary>Measurements &amp; limits</summary><dl id="measurements"></dl>
  <button id="save-report">Save performance report</button>
  <p class="note">GPU surface-cache experiment, not Unreal Lumen. Simple planar surfaces and one box; no imported house, hardware ray tracing, or screen-space probes. Lighting converges over several frames. Full-resolution viewport throughout.</p></details>
</aside>
<main id="viewport"><div class="hud"><span id="fps" class="pill">Starting…</span><span id="gpu" class="pill">Preparing lighting</span><span class="pill">Full-resolution view</span></div><div class="help">Drag to look · WASD / arrows to move · Shift for faster movement</div><div id="loading"><strong>Preparing the lighting experiment</strong><p>Preparing GPU programs once before interaction.</p></div></main>`;var R=document.querySelector(`#viewport`),z=e=>document.getElementById(e),B=e=>e===null?`Unavailable`:`${e.toFixed(2)} ms`,V=0,H;try{H=new L(R,()=>{let e=performance.now();if(e-V<500)return;V=e;let t=H.stats();z(`fps`).textContent=`${Math.round(t.fps??0)} FPS`,z(`gpu`).textContent=t.lightingGpuMedianMs===null?`GPU timing unavailable`:`Lighting ${B(t.lightingGpuMedianMs)}`;let n=[[`Frame cadence · median / p95`,`${B(t.frameMedianMs)} / ${B(t.frameP95Ms)}`],[`Whole-frame GPU · median / p95`,`${B(t.frameGpuMedianMs)} / ${B(t.frameGpuP95Ms)}`],[`Lighting GPU · median / p95`,`${B(t.lightingGpuMedianMs)} / ${B(t.lightingGpuP95Ms)}`],[`CPU submission · p95`,B(t.cpuP95Ms)],[`Lighting work target`,`${t.lightingBudgetMs} ms · ${t.tilesPerFrame} cards/frame`],[`Surface cache`,`${t.cards} cards · ${t.tileResolution} × ${t.tileResolution} texels/card · 8 rays/texel/update`],[`Viewport`,`${t.viewport.width} × ${t.viewport.height} · fixed ${t.viewport.pixelRatio}× pixel ratio`],[`Shader programs`,String(t.programs)],[`Renderer`,t.device.renderer]];z(`measurements`).replaceChildren(...n.flatMap(([e,t])=>{let n=document.createElement(`dt`),r=document.createElement(`dd`);return n.textContent=e,r.textContent=t,[n,r]}))});let e=new Set,t=new y(0,0,0,`YXZ`),n=()=>t.setFromQuaternion(H.camera.quaternion,`YXZ`);n();let r=H.renderer.domElement;r.tabIndex=0;let i=!1;r.addEventListener(`pointerdown`,e=>{i=!0,r.setPointerCapture(e.pointerId),r.focus()}),r.addEventListener(`pointerup`,()=>i=!1),r.addEventListener(`pointercancel`,()=>i=!1),r.addEventListener(`pointermove`,e=>{i&&(t.y-=e.movementX*.003,t.x=Math.max(-1.4,Math.min(1.4,t.x-e.movementY*.003)),H.camera.quaternion.setFromEuler(t))});let a=new Set([`KeyW`,`KeyA`,`KeyS`,`KeyD`,`ArrowUp`,`ArrowDown`,`ArrowLeft`,`ArrowRight`,`ShiftLeft`,`ShiftRight`]);window.addEventListener(`keydown`,t=>{document.activeElement===r&&a.has(t.code)&&(e.add(t.code),t.preventDefault())}),window.addEventListener(`keyup`,t=>e.delete(t.code)),window.addEventListener(`blur`,()=>{e.clear(),i=!1});let o=new h,s=new h,c=new h,l=new ResizeObserver(()=>H.resize());l.observe(R);let u=(e,t)=>z(e).addEventListener(`change`,e=>t(e.currentTarget.checked)),d=z(`room-lights`),f=[`left-lamp`,`right-lamp`].map(e=>z(e)),p=()=>{d.checked=H.settings.lamps.some(Boolean),d.indeterminate=d.checked&&!H.settings.lamps.every(Boolean)};u(`room-lights`,e=>{f.forEach((t,n)=>{t.checked=e,H.setLamp(n,e)}),p()}),f.forEach((e,t)=>u(e.id,e=>{H.setLamp(t,e),p()})),u(`daylight`,e=>H.setDaylight(e)),u(`indirect`,e=>H.setIndirect(e)),document.querySelectorAll(`[data-rug]`).forEach(e=>e.addEventListener(`click`,()=>{H.setRug(e.dataset.rug),document.querySelectorAll(`[data-rug]`).forEach(t=>t.setAttribute(`aria-pressed`,String(t===e)))})),z(`cabinet`).addEventListener(`input`,e=>H.setCabinet(Number(e.currentTarget.value)));let m={left:[[-2.7,1.55,2.2],[.25,1.2,-.5]],door:[[-1.8,1.55,.3],[2.7,1.3,-1]],right:[[2.7,1.55,2.2],[-.25,1.2,-.5]]};document.querySelectorAll(`[data-view]`).forEach(e=>e.addEventListener(`click`,()=>{let[t,r]=m[e.dataset.view];H.camera.position.fromArray(t),H.camera.lookAt(new h().fromArray(r)),n()})),z(`save-report`).addEventListener(`click`,()=>{let e=new Blob([JSON.stringify({version:1,date:new Date().toISOString(),...H.stats()},null,2)],{type:`application/json`}),t=URL.createObjectURL(e),n=document.createElement(`a`);n.href=t,n.download=`lighting-lab-report.json`,n.click(),setTimeout(()=>URL.revokeObjectURL(t),1e3)}),Object.assign(window,{lightingLab:H}),await H.start(n=>{o.set(-Math.sin(t.y),0,-Math.cos(t.y)),s.set(Math.cos(t.y),0,-Math.sin(t.y));let r=Number(e.has(`KeyD`)||e.has(`ArrowRight`))-Number(e.has(`KeyA`)||e.has(`ArrowLeft`)),i=Number(e.has(`KeyW`)||e.has(`ArrowUp`))-Number(e.has(`KeyS`)||e.has(`ArrowDown`));if(c.copy(o).multiplyScalar(i).addScaledVector(s,r),!c.lengthSq())return;let a=H.camera.position.x;H.camera.position.addScaledVector(c.normalize(),n*(e.has(`ShiftLeft`)||e.has(`ShiftRight`)?3:1.5)),H.camera.position.x=Math.max(-3.85,Math.min(3.85,H.camera.position.x)),H.camera.position.z=Math.max(-2.85,Math.min(2.85,H.camera.position.z)),Math.abs(H.camera.position.z)>.65&&Math.abs(H.camera.position.x)<.2&&(H.camera.position.x=a<0?-.2:.2)}),z(`loading`).hidden=!0,window.addEventListener(`pagehide`,()=>{l.disconnect(),H.dispose()},{once:!0})}catch(e){z(`loading`).textContent=`Could not start the lighting experiment: ${e instanceof Error?e.message:String(e)}`,z(`loading`).classList.add(`error`),console.error(e)}