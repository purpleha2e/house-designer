const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/housePrepared-D5oB70SY.js","assets/three.module-Cw_MMAiF.js","assets/three.core-CpYT6u8q.js","assets/houseReferenceScene-B5x-7JPK.js","assets/MeshBVH-D1ew5K-p.js","assets/bvh_struct_definitions.glsl-CgmBhV-g.js","assets/calibration-BJ7Ertfu.js","assets/houseReference-BZ7Siw0r.js","assets/preload-helper-Czpn1I53.js"])))=>i.map(i=>d[i]);
import{o as e}from"./three.module-Cw_MMAiF.js";import{$a as t,$i as n,A as r,Ar as i,Dt as a,Er as o,Ga as s,Gt as c,Ht as l,Ia as u,Ii as d,Ln as f,Or as p,Qi as m,Qr as h,Rt as g,U as _,Yt as v,an as y,co as b,eo as x,ft as S,gr as C,in as w,ir as T,j as E,jt as D,mt as O,nr as k,rr as A,ua as j}from"./three.core-CpYT6u8q.js";import{t as M}from"./preload-helper-Czpn1I53.js";import{t as N}from"./MeshBVH-D1ew5K-p.js";import{i as P,n as F,r as ee,t as te}from"./bvh_struct_definitions.glsl-CgmBhV-g.js";import{n as ne,r as re,t as I}from"./calibration-BJ7Ertfu.js";/* empty css              */var L=te,R=`
	${ee}
	${F}
`;function ie(e,t,n=3){if(!(t>0)||!Number.isFinite(t))return e;let r=Math.max(1,Math.min(128,Math.floor(e*n/t))),i=Math.max(1,Math.floor(e*.25));return e+Math.sign(r-e)*Math.min(i,Math.abs(r-e))}function ae(e,t,n,r,i,a,o){let s=e.map((e,i)=>{let a=e.centre.reduce((e,t,n)=>e+(t-r[n])**2,0),s=Math.max(1,n-t[i]),c=e.centre[1]-r[1],l=Math.min(e.area,12)/((1+a)*(1+c*c)),u=o?.[i]??!0,d=a<100&&Math.abs(c)<3||o?.[i]===!0&&a<900,f=u&&d&&e.area>=4,p=u?f?3:1:d&&e.area>=.5?.35:0;return{id:i,age:s,priority:(t[i]<0&&d&&u?1e9/(1+a*.1):0)+s*p*Math.max(f?.25:d?.04:1e-4,Math.min(1,l))}}),c=[...s].sort((e,t)=>t.age-e.age);s.sort((e,t)=>t.priority-e.priority);let l=new Set,u=0,d=0;for(let t=0;t<Math.min(i,e.length);t++)if((a+t)%4==0){for(;l.has(c[d].id);)d++;l.add(c[d++].id)}else{for(;l.has(s[u].id);)u++;l.add(s[u++].id)}return[...l]}var oe=`attribute vec2 tileOrigin;attribute float tileBlend,tileSample;varying float updateBlend,updateSample;uniform vec2 atlasSize;uniform float useTiles;
void main(){updateBlend=tileBlend;updateSample=tileSample;vec2 p=position.xy;if(useTiles>.5)p=(tileOrigin+(position.xy*.5+.5)*16.)/atlasSize*2.-1.;gl_Position=vec4(p,0.,1.);}`,se=`
attribute vec2 cacheChart;attribute float cacheDepth,vertexLighting;
uniform vec2 atlasSize;uniform mat3 mapMatrix;
uniform sampler2D vertexCharts;uniform int vertexTextureSize;uniform float paddingPass;
flat out int firstVertex;
varying vec3 worldPoint;varying vec3 worldNormal;varying vec2 finishUV;varying float repairReceiver;
vec2 captureChart(int id){return texelFetch(vertexCharts,ivec2(id%vertexTextureSize,id/vertexTextureSize),0).xy;}
void main(){worldPoint=position;worldNormal=normal;finishUV=(mapMatrix*vec3(uv,1.)).xy;repairReceiver=1.-vertexLighting;
firstVertex=gl_VertexID-gl_VertexID%3;vec2 p=cacheChart;
if(paddingPass>.5){
int corner=gl_VertexID%3;vec2 before=captureChart(firstVertex+(corner+2)%3),after=captureChart(firstVertex+(corner+1)%3);
vec2 e0=normalize(p-before),e1=normalize(after-p);float winding=sign(e0.x*e1.y-e0.y*e1.x);
vec2 n0=vec2(e0.y,-e0.x)*winding,n1=vec2(e1.y,-e1.x)*winding,bisector=n0+n1;
p+=bisector*(.8/max(dot(bisector,n0),.00001));
}
gl_Position=vec4(p/atlasSize*2.-1.,cacheDepth*1.8-.9,1.);}`,ce=`
precision highp usampler2D;
${L}
${R}
uniform BVH bvh;
uniform sampler2D finishMap;uniform vec3 finishColour,emission;uniform float alphaCut,daylightEmitter;
uniform sampler2D captureData,vertexCharts;uniform int captureDataWidth,vertexTextureSize;uniform float paddingPass;uniform mat3 mapMatrix;
flat in int firstVertex;
varying vec3 worldPoint;varying vec3 worldNormal;varying vec2 finishUV;varying float repairReceiver;
layout(location=0) out vec4 receiver;
layout(location=1) out vec4 direction;
layout(location=2) out vec4 albedo;
vec2 captureChart(int id){return texelFetch(vertexCharts,ivec2(id%vertexTextureSize,id/vertexTextureSize),0).xy;}
vec4 captureValue(int id){return texelFetch(captureData,ivec2(id%captureDataWidth,id/captureDataWidth),0);}
vec3 closestWeights(vec2 p,vec2 a,vec2 b,vec2 c){
vec2 ab=b-a,ac=c-a,ap=p-a;float denominator=ab.x*ac.y-ab.y*ac.x;
vec2 yz=vec2(ap.x*ac.y-ap.y*ac.x,ab.x*ap.y-ab.y*ap.x)/denominator;
vec3 weights=vec3(1.-yz.x-yz.y,yz);if(min(min(weights.x,weights.y),weights.z)>=0.)return weights;
float t=clamp(dot(ap,ab)/max(dot(ab,ab),1e-12),0.,1.);vec3 best=vec3(1.-t,t,0.);float distance=length(p-(a+ab*t));
t=clamp(dot(ap,ac)/max(dot(ac,ac),1e-12),0.,1.);float candidate=length(p-(a+ac*t));if(candidate<distance){distance=candidate;best=vec3(1.-t,0.,t);}
vec2 bc=c-b;t=clamp(dot(p-b,bc)/max(dot(bc,bc),1e-12),0.,1.);if(length(p-(b+bc*t))<distance)best=vec3(0.,1.-t,t);
return best;}
vec3 insetReceiver(vec3 p){
vec3 a=captureValue(firstVertex*2).xyz,b=captureValue((firstVertex+1)*2).xyz,c=captureValue((firstVertex+2)*2).xyz;
vec3 ab=b-a,ac=c-a,ap=p-a;float aa=dot(ab,ab),bb=dot(ac,ac),cc=dot(ab,ac),det=aa*bb-cc*cc;
if(det<=1e-12)return p;
float y=(bb*dot(ap,ab)-cc*dot(ap,ac))/det,z=(aa*dot(ap,ac)-cc*dot(ap,ab))/det;
vec3 weights=vec3(1.-y-z,y,z);
// Exact wall/ceiling corners can round into the adjoining solid wall. The
// normal offset alone cannot fix that. Keep receivers 12 mm inside triangle
// edges (less on tiny triangles), including padded boundary samples.
vec3 margin=min(vec3(.1),.012*vec3(length(b-c),length(c-a),length(a-b))/sqrt(det));
weights=max(weights,margin);weights/=weights.x+weights.y+weights.z;
return a*weights.x+b*weights.y+c*weights.z;}
// Finish planes can overlap the wall footprint. An edge texel inside that
// solid sees back faces forever, which interpolation spreads into the room.
// Move only enclosed receivers to the nearest local exit along their plane.
// The transport geometry is unchanged: walls still block every lighting ray.
vec3 exposedReceiver(vec3 p,vec3 n){
vec3 tangent=normalize(cross(abs(n.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),n));
vec3 bitangent=cross(n,tangent),origin=p+n*.012,correction=vec3(0.);float nearest=.15;
for(int i=0;i<8;i++){
float angle=float(i)*.78539816339;vec3 d=tangent*cos(angle)+bitangent*sin(angle);
uvec4 indices=uvec4(0u);vec3 faceNormal=vec3(0.),bary=vec3(0.);float side=1.,distance=1e20;
if(bvhIntersectFirstHit(bvh,origin,d,indices,faceNormal,bary,side,distance)&&side<0.&&distance<nearest){
// Stay on the receiver plane. A sloped or perpendicular exit cannot safely
// relocate this sample without changing which surface it represents.
if(abs(dot(faceNormal,n))<.01){nearest=distance;correction=d*(distance+.012)-faceNormal*.012;}
}
}
return p+correction;}
void main(){vec3 p=worldPoint,n=worldNormal;vec2 uv=finishUV;gl_FragDepth=gl_FragCoord.z;
if(paddingPass>.5){
vec2 a=captureChart(firstVertex),b=captureChart(firstVertex+1),c=captureChart(firstVertex+2);
if(any(notEqual(floor(gl_FragCoord.xy/16.),floor(a/16.))))discard;
vec3 weights=closestWeights(gl_FragCoord.xy,a,b,c);float distance=length(gl_FragCoord.xy-(a*weights.x+b*weights.y+c*weights.z));
if(distance>.8)discard;
p=vec3(0.);n=vec3(0.);uv=vec2(0.);
for(int i=0;i<3;i++){vec4 v=captureValue((firstVertex+i)*2),normal=captureValue((firstVertex+i)*2+1);p+=v.xyz*weights[i];n+=normal.xyz*weights[i];uv+=vec2(v.w,normal.w)*weights[i];}
uv=(mapMatrix*vec3(uv,1.)).xy;
// Genuine covered texels (depth <= .95) always win. Among padded samples,
// prefer the nearest real triangle, never an extrapolated point inside a wall.
gl_FragDepth=.97+distance*.025;
}
vec4 texel=texture(finishMap,uv);if(texel.a<alphaCut)discard;
p=insetReceiver(p);if(repairReceiver>.5)p=exposedReceiver(p,normalize(n));
receiver=vec4(p,1.);direction=vec4(normalize(n),1.);
// Signed coverage distinguishes a luminous daylight opening from reflectance.
// Empty padding stays zero; interpolation preserves the sign at its borders.
albedo=daylightEmitter>.5?vec4(emission,-1.):vec4(finishColour*texel.rgb,1.);}`,z=`
uniform sampler2D receivers,normals,albedos,directCache,historyCache;
uniform vec2 atlasSize;
const float PI=3.14159265359;
vec3 readLight(sampler2D source,vec2 uv){vec4 s=texture(source,uv);return s.rgb/max(s.a,.001);}
vec3 readHistory(vec2 uv){
#ifdef HOUSE_HISTORY_LINEAR
return readLight(historyCache,uv);
#else
vec2 p=uv*atlasSize-.5,f=fract(p);ivec2 b=ivec2(floor(p));
vec4 s=mix(mix(texelFetch(historyCache,b,0),texelFetch(historyCache,b+ivec2(1,0),0),f.x),
mix(texelFetch(historyCache,b+ivec2(0,1),0),texelFetch(historyCache,b+ivec2(1,1),0),f.x),f.y);
return s.rgb/max(s.a,.001);
#endif
}
// Captured albedo has transparent padding around each chart. A nearest sample
// there incorrectly turns a real ray hit black, losing energy on every bounce.
// Reconstruct from covered texels, just as the radiance lookup does. Explicit
// taps also work on GPUs without linear filtering of float32 textures.
vec4 readFinish(vec2 uv){
vec2 p=uv*atlasSize-.5,f=fract(p);ivec2 b=ivec2(floor(p));
vec4 s=mix(mix(texelFetch(albedos,b,0),texelFetch(albedos,b+ivec2(1,0),0),f.x),
mix(texelFetch(albedos,b+ivec2(0,1),0),texelFetch(albedos,b+ivec2(1,1),0),f.x),f.y);
return vec4(s.rgb/max(abs(s.a),.001),s.a);
}
vec2 clampedChart(vec2 pixel,vec2 offset){vec2 tile=floor(pixel/16.);return (tile*16.+clamp(mod(pixel,16.)+offset,vec2(.5),vec2(16.-.5)))/atlasSize;}
`,B=`
precision highp usampler2D;
${L}
${R}
uniform BVH bvh;uniform sampler2D vertexCharts;uniform int vertexTextureSize;
vec2 chartAt(uint index){return texelFetch(vertexCharts,ivec2(int(index)%vertexTextureSize,int(index)/vertexTextureSize),0).xy/atlasSize;}
bool castSurfaceRay(vec3 p,vec3 d,out vec2 uv,out float distance,out float facing,out vec3 hitNormal){
 uvec4 indices=uvec4(0u);vec3 faceNormal=vec3(0.),bary=vec3(0.);float side=1.;distance=1e20;
 bool hit=bvhIntersectFirstHit(bvh,p,d,indices,faceNormal,bary,side,distance);
 uv=chartAt(indices.x)*bary.x+chartAt(indices.y)*bary.y+chartAt(indices.z)*bary.z;facing=side;hitNormal=faceNormal;return hit;
}
bool castRay(vec3 p,vec3 d,out vec2 uv,out float distance,out float facing){vec3 hitNormal;return castSurfaceRay(p,d,uv,distance,facing,hitNormal);}
`,le=`
float visible(vec3 p,vec3 d,float limit){
#ifdef HOUSE_REFERENCE_SHADOWS
vec2 uv;float distance,side;return castRay(p,d,uv,distance,side)&&distance<limit-.015?0.:1.;
#else
limit-=.015;int pointer=0;uint stack[BVH_STACK_DEPTH];stack[0]=0u;
while(pointer>=0&&pointer<BVH_STACK_DEPTH){
uint node=stack[pointer--];float distance;
if(!intersectsBVHNodeBounds(p,d,bvh.bvhBounds,node,distance)||distance>=limit)continue;
uvec2 info=uTexelFetch1D(bvh.bvhContents,node).xy;
if((info.x&0xffff0000u)!=0u){
uint end=info.y+(info.x&0x0000ffffu);
for(uint i=info.y;i<end;i++){
uvec3 indices=uTexelFetch1D(bvh.index,i).xyz;
vec3 a=texelFetch1D(bvh.position,indices.x).xyz,b=texelFetch1D(bvh.position,indices.y).xyz,c=texelFetch1D(bvh.position,indices.z).xyz;
vec3 bary,normal;float side;
if(intersectsTriangle(p,d,a,b,c,bary,normal,distance,side)&&distance<limit)return 0.;
}
}else{
uint left=node+1u,right=node+info.y;bool forward=d[info.x&0x0000ffffu]>=0.;
stack[++pointer]=forward?right:left;stack[++pointer]=forward?left:right;
}
}
return 1.;
#endif
}
`,V=`
uniform int lightCount;
uniform vec3 lightPositions[32],lightColours[32],lightDirections[32];
uniform vec4 lightParameters[32];
uniform vec3 sunDirection,sunColour;
`,ue=z+B+le+V+`
out vec4 colour;
void main(){vec2 uv=gl_FragCoord.xy/atlasSize;vec4 receiver=texture(receivers,uv);if(receiver.a<.5){colour=vec4(0.);return;}
vec3 p=receiver.xyz,n=normalize(texture(normals,uv).xyz);uvec2 mask=uvec2(0u);
for(int i=0;i<lightCount;i++){
vec3 delta=lightPositions[i]-p;float dist=length(delta);vec4 settings=lightParameters[i];vec3 d=delta/max(dist,.001);
if((settings.x>0.&&dist>settings.x)||dot(n,d)<=0.)continue;
if(settings.z>=0.&&dot(-d,lightDirections[i])<=settings.z)continue;
if(visible(p+n*.006,d,dist)>.5)mask[i/16]|=1u<<uint(i%16);
}
float sun=dot(n,sunDirection)>0.?visible(p+n*.006,sunDirection,1000.):0.;
colour=vec4(vec2(mask),sun,1.);
}`,H=V+`
uniform sampler2D visibilityCache;
uniform int activeLightCount,activeLightIndices[32];
float lightVisible(vec4 visibility,int i){uvec2 mask=uvec2(visibility.xy);return (mask[i/16]&(1u<<uint(i%16)))!=0u?1.:0.;}
vec3 directAt(vec3 p,vec3 n,vec2 shadowUV){vec3 sum=vec3(0.);
#ifdef HOUSE_SMOOTH_SHADOWS
// Packed lamp bits cannot be texture-filtered. Decode each neighbouring mask
// first, then interpolate visibility, keeping every tap inside its chart.
vec2 pixel=shadowUV*atlasSize-.5,base=floor(pixel),f=fract(pixel);
vec2 lo=floor(shadowUV*atlasSize/16.)*16.+.5,hi=lo+15.;
vec4 v0=texture2D(visibilityCache,clamp(base+.5,lo,hi)/atlasSize);
vec4 v1=texture2D(visibilityCache,clamp(base+vec2(1.5,.5),lo,hi)/atlasSize);
vec4 v2=texture2D(visibilityCache,clamp(base+vec2(.5,1.5),lo,hi)/atlasSize);
vec4 v3=texture2D(visibilityCache,clamp(base+1.5,lo,hi)/atlasSize);
vec4 weights=vec4((1.-f.x)*(1.-f.y),f.x*(1.-f.y),(1.-f.x)*f.y,f.x*f.y)*vec4(v0.a,v1.a,v2.a,v3.a);
weights/=max(dot(weights,vec4(1.)),.001);
float sunVisibility=dot(weights,vec4(v0.z,v1.z,v2.z,v3.z));
#else
vec4 visibility=texture(visibilityCache,shadowUV);float sunVisibility=visibility.z;
#endif
for(int slot=0;slot<activeLightCount;slot++){int i=activeLightIndices[slot];vec3 delta=lightPositions[i]-p;float dist=length(delta);vec4 settings=lightParameters[i];
#ifdef HOUSE_SMOOTH_SHADOWS
float visible=dot(weights,vec4(lightVisible(v0,i),lightVisible(v1,i),lightVisible(v2,i),lightVisible(v3,i)));
#else
float visible=lightVisible(visibility,i);
#endif
if(visible<=0.)continue;
if(dist>settings.x&&settings.x>0.)continue;vec3 d=delta/max(dist,.001);float facing=max(dot(n,d),0.);
if(facing<=0.||max(max(lightColours[i].r,lightColours[i].g),lightColours[i].b)<=0.)continue;
float attenuation=1./max(pow(dist,settings.y),.01);if(settings.x>0.)attenuation*=pow(max(0.,1.-pow(dist/settings.x,4.)),2.);
if(settings.z>=0.)attenuation*=smoothstep(settings.z,settings.w,dot(-d,lightDirections[i]));
if(attenuation*facing<.0001)continue;
sum+=lightColours[i]*attenuation*facing*visible/PI;
}
float facing=max(dot(n,sunDirection),0.);
if(facing>0.&&dot(sunColour,sunColour)>.0001)sum+=sunColour*facing*sunVisibility/PI;
return sum;}`,de=z+H+`
out vec4 colour;
void main(){vec2 uv=gl_FragCoord.xy/atlasSize;vec4 receiver=texture(receivers,uv);
vec3 p=receiver.xyz,dx=dFdx(p),dy=dFdy(p);
if(receiver.a<.5){colour=vec4(0.);return;}
vec3 n=normalize(texture(normals,uv).xyz);
// Integrate the source over the receiver footprint. A point sample can miss
// the narrow bright patch underneath a lamp, losing energy at every bounce
// when a room-sized chart has only 16 texels. Reuse its cached shadow mask.
// Never extend derivatives across padding or a change in surface orientation.
vec2 ex=vec2(1.,0.)/atlasSize,ey=vec2(0.,1.)/atlasSize;
if(texture(receivers,uv-ex).a<.5||texture(receivers,uv+ex).a<.5||dot(n,texture(normals,uv-ex).xyz)<.99||dot(n,texture(normals,uv+ex).xyz)<.99)dx=vec3(0.);
if(texture(receivers,uv-ey).a<.5||texture(receivers,uv+ey).a<.5||dot(n,texture(normals,uv-ey).xyz)<.99||dot(n,texture(normals,uv+ey).xyz)<.99)dy=vec3(0.);
vec3 sum=directAt(p-dx*.25-dy*.25,n,uv)+directAt(p+dx*.25-dy*.25,n,uv)
  +directAt(p-dx*.25+dy*.25,n,uv)+directAt(p+dx*.25+dy*.25,n,uv);
colour=vec4(sum*.25,1.);
}`,fe=z+B+`
uniform float daylightEnabled,prototypeDaylight;varying float updateBlend,updateSample;uniform int rayCount;uniform vec3 skyColour;
out vec4 colour;
float hash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
void main(){vec2 uv=gl_FragCoord.xy/atlasSize;vec4 receiver=texture(receivers,uv);if(receiver.a<.5){colour=vec4(0.);return;}
vec3 n=normalize(texture(normals,uv).xyz),p=receiver.xyz+n*.012;
vec3 tangent=normalize(cross(abs(n.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),n)),bitangent=cross(n,tangent),sum=vec3(0.);
// Progress through a per-texel R2 sequence on each surface update. A fresh
// random rotation keyed to display time made slow-updating walls flicker.
// Keep sequence arithmetic small enough for float precision, but rotate each
// 256-update block. Repeating the identical short block freezes sampling error
// into the cache, where it can feed back through highly reflective rooms.
float block=floor(updateSample/256.);
vec2 scramble=vec2(hash(vec3(gl_FragCoord.xy,block*17.)),hash(vec3(gl_FragCoord.yx,7.+block*23.)));
for(int i=0;i<rayCount;i++){
float sampleIndex=mod(updateSample,256.)*float(rayCount)+float(i)+.5;
vec3 origin=p,pathNormal=n,pathTangent=tangent,pathBitangent=bitangent,throughput=vec3(1.);
// Trace the next reflection at its real hit point before consulting the cache.
// Projecting immediately onto a room-sized chart loses narrow pools of light
// and repeatedly feeds that missing energy back into dark alcoves.
for(int depth=0;depth<8;depth++){
vec2 sequence=depth==0?vec2(.754877666,.569840296):depth==1?vec2(.414213562,.732050808):depth==2?vec2(.236067978,.645751311):depth==3?vec2(.316624790,.605551275):depth==4?vec2(.123105626,.358898944):depth==5?vec2(.795831523,.385164807):depth==6?vec2(.567764363,.082762530):vec2(.403124237,.557438524);
vec2 sampleUV=fract(scramble+sampleIndex*sequence);float a=sampleUV.x,b=sampleUV.y;
vec3 d=pathTangent*sqrt(a)*cos(2.*PI*b)+pathBitangent*sqrt(a)*sin(2.*PI*b)+pathNormal*sqrt(1.-a);
vec2 hitUV;float dist,side;vec3 hitNormal;
// Clear openings have no glass triangle to hit. Escaped rays still see the
// same sky in window mode, including through open exterior doors.
if(!castSurfaceRay(origin,d,hitUV,dist,side,hitNormal)){sum+=throughput*skyColour;break;}
vec4 finish=readFinish(hitUV);
// The comparison uses the original prototype's two-sided window radiance,
// available immediately from capture, without waiting for outside surfaces.
if(finish.a<0.){sum+=throughput*finish.rgb*daylightEnabled;break;}
// Back faces block rays, but never emit the opposite side's stored lighting.
if(side<0.)break;
// Preserve the authored diffuse reflectance. A blanket .88 ceiling silently
// darkened white ceilings, doors and trim on every inter-room reflection.
throughput*=clamp(finish.rgb,vec3(0.),vec3(1.));
sum+=throughput*readLight(directCache,hitUV);
if(depth==7){sum+=throughput*readHistory(hitUV);break;}
origin+=d*dist+hitNormal*.012;pathNormal=hitNormal;
pathTangent=normalize(cross(abs(hitNormal.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.),hitNormal));pathBitangent=cross(hitNormal,pathTangent);
}
}
vec4 previous=texture(historyCache,uv);
colour=vec4(mix(previous.rgb/max(previous.a,.001),sum/float(rayCount),previous.a<.5?1.:updateBlend),1.);
}`,pe=z+`
uniform sampler2D filterSource;uniform vec2 filterDirection;uniform float filterFootprint;
out vec4 colour;
void main(){vec3 sum=vec3(0.);float total=0.;vec2 centreUV=gl_FragCoord.xy/atlasSize;vec4 centre=texture(receivers,centreUV);
vec3 centreN=texture(normals,centreUV).xyz;
// A large ceiling's grid cells can be almost a metre apart. A fixed 35 cm
// kernel barely joins them, leaving independent noisy bands on screen.
// Reconstruct indirect wall/ceiling light over one local cell footprint.
// Keep floor/countertop and direct-shadow reconstruction unchanged.
float worldSigma=.35;
if(filterFootprint>.5&&centre.a>.5&&centreN.y<.5){
for(int sign=-1;sign<=1;sign+=2){vec2 neighbourUV=clampedChart(gl_FragCoord.xy,filterDirection*float(sign));vec4 neighbour=texture(receivers,neighbourUV);
if(neighbour.a>.5&&dot(centreN,texture(normals,neighbourUV).xyz)>.99)
worldSigma=max(worldSigma,min(1.,length(neighbour.xyz-centre.xyz))*${I});
}
}
for(int i=-3;i<=3;i++){vec2 uv=clampedChart(gl_FragCoord.xy,filterDirection*float(i));vec4 s=texture(filterSource,uv);
if(s.a<.01)continue;float weight=exp(-float(i*i)/(2.*${I}*${I}));
// Preserve edges between differently oriented surfaces in a capture chart.
if(centre.a>.5){
weight*=pow(max(0.,dot(centreN,texture(normals,uv).xyz)),8.);
// Remain local to this chart and limit blending by world-space distance and
// surface orientation, rather than atlas distance alone.
vec3 separation=texture(receivers,uv).xyz-centre.xyz;
weight*=exp(-dot(separation,separation)/(2.*worldSigma*worldSigma));
}
sum+=s.rgb*weight;total+=s.a*weight;}
colour=total>.001?vec4(sum/total,1.):vec4(0.);}`,U=`int surfaceCardId(vec2 chart) {
  ivec2 tile = ivec2(floor(chart / 16.));
  return tile.x + 32 * tile.y;
}`,me=`attribute vec2 cacheChart;uniform vec2 atlasSize;uniform mat3 mapMatrix;
attribute vec2 vertexLightChart;attribute float vertexLighting;
uniform sampler2D displayDirectCache,filteredCache;
varying vec3 vertexDirect,vertexBounce;varying float useVertexLight;
varying vec2 lightUV;varying vec2 finishUV;
varying vec3 surfacePoint,surfaceNormal;
flat out int cardId;
${U}
void main(){lightUV=cacheChart/atlasSize;finishUV=(mapMatrix*vec3(uv,1.)).xy;surfacePoint=position;surfaceNormal=normal;
cardId=surfaceCardId(cacheChart);
useVertexLight=vertexLighting;vertexDirect=vec3(0.);vertexBounce=vec3(0.);
if(vertexLighting>.5){vec2 lookup=vertexLightChart/atlasSize;vec4 direct=texture2D(displayDirectCache,lookup),bounce=texture2D(filteredCache,lookup);vertexDirect=direct.rgb/max(direct.a,.001);vertexBounce=bounce.rgb/max(bounce.a,.001);}
gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,he=`const float PI=3.14159265359;
#define HOUSE_SMOOTH_SHADOWS
uniform vec2 atlasSize;
`+H+`
uniform sampler2D finishMap,displayDirectCache,filteredCache;uniform vec3 finishColour,emission;uniform float alphaCut,indirectEnabled,daylightEmitter,daylightEnabled;
varying vec2 lightUV;varying vec2 finishUV;
varying vec3 vertexDirect,vertexBounce;varying float useVertexLight;
varying vec3 surfacePoint,surfaceNormal;
flat in int cardId;
uniform float showSurfaceCacheCards;
void main(){vec4 texel=texture2D(finishMap,finishUV);if(texel.a<alphaCut)discard;
vec4 bounce=texture2D(filteredCache,lightUV);
// Direct light uses the visible geometry's position and shading normal. Only
// occlusion comes from the coarse scene; decorative normals no longer inherit
// a flat proxy's cosine term. Fixed light slots avoid navigation-time variants.
vec3 direct=vec3(0.);
if(activeLightCount>0||dot(sunColour,sunColour)>.0001)direct=directAt(surfacePoint,normalize(surfaceNormal),lightUV);
vec3 incoming=direct+indirectEnabled*(useVertexLight>.5?vertexBounce:bounce.rgb/max(bounce.a,.001));
gl_FragColor=vec4(finishColour*texel.rgb*incoming+emission*(daylightEmitter>.5?daylightEnabled:1.),1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
if (showSurfaceCacheCards > .5) {
  vec3 tint = .25 + .7 * fract(float(cardId + 1) * vec3(.618034, .414214, .732051));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, tint, .6);
}
}`,ge=`uniform sampler2D historyCache;uniform vec2 atlasSize;out vec4 colour;void main(){colour=texture(historyCache,gl_FragCoord.xy/atlasSize);}`,_e=`attribute vec2 cacheChart;uniform mat3 mapMatrix;varying vec2 finishUV;flat out int cardId;
${U}
void main(){cardId=surfaceCardId(cacheChart)+1;
finishUV=(mapMatrix*vec3(uv,1.)).xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,ve=`uniform sampler2D finishMap;uniform float alphaCut;varying vec2 finishUV;flat in int cardId;out vec4 colour;
void main(){if(texture(finishMap,finishUV).a<alphaCut)discard;colour=vec4(float(cardId%256)/255.,float(cardId/256)/255.,0.,1.);}`,ye=e=>[e%32*16,Math.floor(e/32)*16],W=(e,t)=>e.length?[...e].sort((e,t)=>e-t)[Math.min(e.length-1,Math.floor(e.length*t))]:0,be=class{renderer;camera=new p(65,1,.04,200);scene=new m;frames=[];gpuMs=[];gl;timer;queries=[];lastBudgetFrame=-20;bvh=new P;geometry=new E;displayGeometry=new E;treeGeometry=new E;fullScene=new m;captureScene=new m;feedbackScene=new m;feedbackTarget=new b(128,128,{minFilter:C,magFilter:C});feedbackPixels=new Uint8Array(65536);feedbackDependencies;visibleCards;feedbackPending=!1;feedbackFailed=!1;feedbackCamera=new p;flatCamera=new o(-1,1,1,-1,0,1);plane=new i(2,2);tileGeometry=new y;tileOrigins=new w(new Float32Array(256),2).setUsage(a);tileBlends=new w(new Float32Array(128),1).setUsage(a);tileSamples=new w(new Float32Array(128),1).setUsage(a);quad;gbuffer;direct;visibility;displayDirect;history;scratch;filtered;vertexCharts;captureData;white=new S(new Uint8Array([255,255,255,255]),1,1,h,s);textures=[];materials=[];directMaterial;visibilityMaterial;bounceMaterial;filterMaterial;copyMaterial;uniforms;data;host;visibilityDirty;fullDirectDirty=!0;clearIndirectPending=!1;updated;samples;updatesSinceChange;frame=0;index=0;animation=0;previous=0;tilesPerFrame=16;schedulingCursor=0;viewFrustum=new l;viewProjection=new A;cardSphere=new j;inputKey=``;previousInput;started=performance.now();readyAt=0;firstSweepMs=0;lightChangedAt=0;lightSweepMs=0;disposed=!1;paused=!1;frozenLighting=!1;device;daylightEmitters;constructor(i,a,o){this.host=i,this.data=o,this.daylightEmitters=a.finishes.filter(e=>e.daylightEmitter).length;let s=o.display??o;this.feedbackDependencies=o.cards.map(()=>new Set);for(let e=0;e<s.vertexLighting.length;e++)if(s.vertexLighting[e]>.5){let t=Math.floor(s.chart[e*2]/16)+Math.floor(s.chart[e*2+1]/16)*32,n=Math.floor(s.vertexLightChart[e*2]/16)+Math.floor(s.vertexLightChart[e*2+1]/16)*32;this.feedbackDependencies[t].add(n)}if(this.visibilityDirty=new Set(o.cards.map((e,t)=>t)),this.updated=o.cards.map(()=>-1),this.samples=o.cards.map(()=>0),this.updatesSinceChange=o.cards.map(()=>0),this.renderer=new e({antialias:!0,powerPreference:`high-performance`}),this.renderer.setPixelRatio(window.devicePixelRatio),this.renderer.toneMapping=4,this.renderer.toneMappingExposure=1,i.append(this.renderer.domElement),this.gl=this.renderer.getContext(),!this.gl.getExtension(`EXT_color_buffer_float`))throw Error(`The house experiment needs floating-point WebGL2 targets.`);this.timer=this.gl.getExtension(`EXT_disjoint_timer_query_webgl2`);let l=this.gl.getExtension(`WEBGL_debug_renderer_info`);if(this.device=this.gl.getParameter(l?.UNMASKED_RENDERER_WEBGL??this.gl.RENDERER),o.height>this.renderer.capabilities.maxTextureSize)throw Error(`Surface cache exceeds this GPU texture limit.`);let u=()=>new b(o.width,o.height,{type:v,minFilter:f,magFilter:f,depthBuffer:!1});this.gbuffer=new b(o.width,o.height,{count:3,type:g,minFilter:C,magFilter:C,depthBuffer:!0}),this.visibility=new b(o.width,o.height,{type:g,minFilter:C,magFilter:C,depthBuffer:!1});let d=this.renderer.extensions.has(`OES_texture_float_linear`),p=d?f:C,m=()=>new b(o.width,o.height,{type:g,minFilter:p,magFilter:p,depthBuffer:!1});this.direct=u(),this.displayDirect=u(),this.history=[m(),m()],this.scratch=u(),this.filtered=u(),this.geometry.setAttribute(`position`,new r(o.position,3)),this.geometry.setAttribute(`normal`,new r(o.normal,3)),this.geometry.setAttribute(`uv`,new r(o.uv,2)),this.geometry.setAttribute(`cacheChart`,new r(o.chart,2)),this.geometry.setAttribute(`cacheDepth`,new r(o.depth,1)),this.geometry.setAttribute(`vertexLightChart`,new r(o.vertexLightChart,2)),this.geometry.setAttribute(`vertexLighting`,new r(o.vertexLighting,1));for(let e of o.groups)this.geometry.addGroup(e.start,e.count,e.material);for(let[e,t,n]of[[`position`,`position`,3],[`normal`,`normal`,3],[`uv`,`uv`,2],[`cacheChart`,`chart`,2],[`vertexLightChart`,`vertexLightChart`,2],[`vertexLighting`,`vertexLighting`,1]])this.displayGeometry.setAttribute(e,new r(s[t],n));for(let e of s.groups)this.displayGeometry.addGroup(e.start,e.count,e.material);this.treeGeometry.setAttribute(`position`,new r(o.position,3)),this.bvh.updateFrom(N.deserialize(o.tree,this.treeGeometry));let y=Math.ceil(Math.sqrt(o.position.length/3)),w=new Float32Array(y*y*4);for(let e=0;e<o.chart.length/2;e++)w[e*4]=o.chart[e*2],w[e*4+1]=o.chart[e*2+1];this.vertexCharts=new S(w,y,y,h,g),this.vertexCharts.needsUpdate=!0;let E=2048,D=Math.ceil(o.position.length/3*2/E),O=new Float32Array(E*D*4);for(let e=0;e<o.position.length/3;e++)O.set(o.position.subarray(e*3,e*3+3),e*8),O[e*8+3]=o.uv[e*2],O.set(o.normal.subarray(e*3,e*3+3),e*8+4),O[e*8+7]=o.uv[e*2+1];this.captureData=new S(O,E,D,h,g),this.captureData.needsUpdate=!0,this.white.needsUpdate=!0,this.uniforms={atlasSize:{value:new t(o.width,o.height)},receivers:{value:this.gbuffer.textures[0]},normals:{value:this.gbuffer.textures[1]},albedos:{value:this.gbuffer.textures[2]},bvh:{value:this.bvh},vertexCharts:{value:this.vertexCharts},vertexTextureSize:{value:y},captureData:{value:this.captureData},captureDataWidth:{value:E},paddingPass:{value:0},directCache:{value:this.direct.texture},historyCache:{value:this.history[0].texture},filteredCache:{value:this.filtered.texture},displayDirectCache:{value:this.displayDirect.texture},visibilityCache:{value:this.visibility.texture},filterSource:{value:this.history[0].texture},filterDirection:{value:new t(1,0)},filterFootprint:{value:0},rayCount:{value:8},useTiles:{value:0},indirectEnabled:{value:1},showSurfaceCacheCards:{value:0},daylightEnabled:{value:1},prototypeDaylight:{value:+!!a.prototypeDaylight},lightCount:{value:0},lightPositions:{value:Array.from({length:32},()=>new x)},lightColours:{value:Array.from({length:32},()=>new x)},activeLightCount:{value:0},activeLightIndices:{value:new Int32Array(32)},lightDirections:{value:Array.from({length:32},()=>new x)},lightParameters:{value:new Float32Array(128)},sunDirection:{value:new x(0,1,0)},sunColour:{value:new x},skyColour:{value:new x}};let A=e=>{let t=new n({glslVersion:c,defines:{BVH_STACK_DEPTH:o.bvhStackDepth,...d?{HOUSE_HISTORY_LINEAR:1}:{}},uniforms:this.uniforms,vertexShader:oe,fragmentShader:e,depthTest:!1,depthWrite:!1});return Object.assign(t.defaultAttributeValues,{tileOrigin:[0,0],tileBlend:[1],tileSample:[0]}),this.materials.push(t),t};this.visibilityMaterial=A(ue),this.directMaterial=A(de),this.bounceMaterial=A(fe),this.filterMaterial=A(pe),this.copyMaterial=A(ge),this.tileGeometry.index=this.plane.index,this.tileGeometry.setAttribute(`position`,this.plane.attributes.position),this.tileGeometry.setAttribute(`tileOrigin`,this.tileOrigins),this.tileGeometry.setAttribute(`tileBlend`,this.tileBlends),this.tileGeometry.setAttribute(`tileSample`,this.tileSamples),this.quad=new T(this.plane,this.copyMaterial),this.quad.frustumCulled=!1,this.fullScene.add(this.quad);let j=[],M=[],P=[];for(let e of a.finishes){let t=e.map?.clone()??this.white;t!==this.white&&(t.needsUpdate=!0,this.textures.push(t)),t.updateMatrix();let r={...this.uniforms,finishMap:{value:t},mapMatrix:{value:new k().copy(t.matrix)},finishColour:{value:new x().fromArray(e.colour)},emission:{value:new x().fromArray(e.emission)},alphaCut:{value:e.alphaTest},daylightEmitter:{value:+!!e.daylightEmitter}},i=new n({glslVersion:c,defines:{BVH_STACK_DEPTH:o.bvhStackDepth},uniforms:r,vertexShader:se,fragmentShader:ce,side:2}),a=new n({uniforms:r,vertexShader:me,fragmentShader:he,side:e.side}),s=new n({glslVersion:c,uniforms:r,vertexShader:_e,fragmentShader:ve,side:e.side,toneMapped:!1});j.push(i),M.push(a),P.push(s),this.materials.push(i,a,s)}let F=new T(this.geometry,j);F.frustumCulled=!1,this.captureScene.add(F),this.scene.add(new T(this.displayGeometry,M)),this.scene.background=new _(`#8799b0`),this.feedbackScene.add(new T(this.displayGeometry,P)),this.camera.position.fromArray(a.position),this.camera.quaternion.fromArray(a.quaternion),this.camera.fov=a.fov,this.resize()}resize(){this.renderer.setSize(this.host.clientWidth,this.host.clientHeight),this.camera.aspect=this.host.clientWidth/this.host.clientHeight,this.camera.updateProjectionMatrix()}setIndirect(e){this.uniforms.indirectEnabled.value=+!!e}setSurfaceCacheCardsVisible(e){this.uniforms.showSurfaceCacheCards.value=+!!e}setExposure(e){this.renderer.toneMappingExposure=2**e}setPaused(e){this.paused=e,this.previous=0}setLightingFrozen(e){this.frozenLighting=e,this.gpuMs.length=0,this.frames.length=0}preparedResources(){return{data:this.data,positions:this.gbuffer.textures[0],normals:this.gbuffer.textures[1],geometry:this.displayGeometry}}restoreLiveLight(){this.filterPreparedLight(this.history[this.index].texture)}filterPreparedLight(e){return this.uniforms.filterFootprint.value=1,this.uniforms.filterSource.value=e,this.uniforms.filterDirection.value.set(1,0),this.renderPass(this.filterMaterial,this.scratch),this.uniforms.filterSource.value=this.scratch.texture,this.uniforms.filterDirection.value.set(0,1),this.renderPass(this.filterMaterial,this.filtered),this.renderer.setRenderTarget(null),this.filtered.texture}referenceInput(){return this.previousInput?structuredClone(this.previousInput):void 0}setInput(e){let t=JSON.stringify(e);if(t===this.inputKey)return;this.inputKey=t,this.updatesSinceChange.fill(0),this.lightChangedAt=performance.now(),this.lightSweepMs=0;let n=e.lights.slice(0,32);this.uniforms.lightCount.value=n.length,this.uniforms.activeLightCount.value=0,n.forEach((e,t)=>{this.uniforms.lightPositions.value[t].fromArray(e.position);let n=new _(e.color).multiplyScalar(e.power/(4*Math.PI));this.uniforms.lightColours.value[t].set(n.r,n.g,n.b),Math.max(n.r,n.g,n.b)>0&&(this.uniforms.activeLightIndices.value[this.uniforms.activeLightCount.value++]=t),this.uniforms.lightDirections.value[t].fromArray(e.target).sub(this.uniforms.lightPositions.value[t]).normalize(),this.uniforms.lightParameters.value.set([e.distance,e.falloff,e.kind===`spot`?Math.cos(e.angle):-1,Math.cos(e.angle*(1-e.penumbra))],t*4)}),this.uniforms.sunDirection.value.fromArray(e.sunDirection).normalize(),this.uniforms.sunColour.value.fromArray(e.daylight?e.sunColour:[0,0,0]),this.uniforms.skyColour.value.fromArray(ne).multiplyScalar(e.daylight?3:0),this.uniforms.daylightEnabled.value=+!!e.daylight,this.clearIndirectPending=!e.daylight&&n.every(e=>e.power<=0),this.scene.background.set(e.daylight?`#8799b0`:`#020617`);let r=e=>JSON.stringify([e.sunDirection,e.lights.map(e=>[e.kind,e.position,e.target,e.distance,e.angle,e.penumbra])]);(!this.previousInput||r(e)!==r(this.previousInput))&&this.data.cards.forEach((e,t)=>this.visibilityDirty.add(t)),this.fullDirectDirty=!0,this.previousInput=structuredClone(e)}renderPass(e,t,n){n&&!n.length||(this.quad.material=e,this.renderer.setRenderTarget(t),this.renderer.setScissorTest(!1),this.uniforms.useTiles.value=+!!n,this.quad.geometry=n?this.tileGeometry:this.plane,n&&(n.forEach((e,t)=>this.tileOrigins.setXY(t,...ye(e))),n.forEach((e,t)=>this.tileBlends.setX(t,re(this.updatesSinceChange[e],this.samples[e]))),n.forEach((e,t)=>this.tileSamples.setX(t,this.samples[e]%65536)),this.tileSamples.needsUpdate=!0,this.tileBlends.needsUpdate=!0,this.tileOrigins.needsUpdate=!0,this.tileGeometry.instanceCount=n.length),this.renderer.render(this.fullScene,this.flatCamera))}step(){let e=this.renderer,t=this.frame;this.camera.updateMatrixWorld(),this.viewFrustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse));let n=this.visibleCards&&this.camera.position.distanceToSquared(this.feedbackCamera.position)<.25&&Math.abs(this.camera.quaternion.dot(this.feedbackCamera.quaternion))>.99,r=this.data.cards.map((e,t)=>n?this.visibleCards.has(t):(this.cardSphere.center.fromArray(e.centre),this.cardSphere.radius=e.radius,this.viewFrustum.intersectsSphere(this.cardSphere))),i=ae(this.data.cards,this.updated,t,this.camera.position.toArray(),this.tilesPerFrame,this.schedulingCursor,r);this.schedulingCursor+=i.length;let a=this.history[this.index],o=this.history[1-this.index],s=i.filter(e=>this.visibilityDirty.delete(e));if(e.autoClear=!1,this.clearIndirectPending){let t=e.getClearColor(new _),n=e.getClearAlpha();e.setClearColor(0,0),e.setScissorTest(!1);for(let t of[...this.history,this.scratch,this.filtered])e.setRenderTarget(t),e.clear(!0,!1,!1);e.setClearColor(t,n),this.clearIndirectPending=!1}this.renderPass(this.visibilityMaterial,this.visibility,s);let c=this.fullDirectDirty?void 0:s;this.renderPass(this.directMaterial,this.direct,c),this.fullDirectDirty&&(this.lightSweepMs=performance.now()-this.lightChangedAt),this.uniforms.filterFootprint.value=0,this.uniforms.filterSource.value=this.direct.texture,this.uniforms.filterDirection.value.set(.5,0),this.renderPass(this.filterMaterial,this.scratch,c),this.uniforms.filterSource.value=this.scratch.texture,this.uniforms.filterDirection.value.set(0,.5),this.renderPass(this.filterMaterial,this.displayDirect,c),this.fullDirectDirty=!1,this.renderPass(this.bounceMaterial,o,i);for(let e of i)this.updated[e]=t,this.samples[e]++,this.updatesSinceChange[e]++;this.visibilityDirty.size||(this.firstSweepMs||=performance.now()-this.readyAt,this.lightSweepMs||=performance.now()-this.lightChangedAt),this.index=1-this.index,this.uniforms.historyCache.value=this.history[this.index].texture,this.renderPass(this.copyMaterial,a,i),this.uniforms.filterFootprint.value=1,this.uniforms.filterSource.value=this.history[this.index].texture,this.uniforms.filterDirection.value.set(1,0),this.renderPass(this.filterMaterial,this.scratch,i),this.uniforms.filterSource.value=this.scratch.texture,this.uniforms.filterDirection.value.set(0,1),this.renderPass(this.filterMaterial,this.filtered,i),e.autoClear=!0}requestVisibilityFeedback(){if(this.feedbackPending||this.feedbackFailed)return;this.feedbackPending=!0;let e=this.camera.position.clone(),t=this.camera.quaternion.clone(),n=this.renderer,r=n.getClearColor(new _),i=n.getClearAlpha();n.setClearColor(0,0),n.setRenderTarget(this.feedbackTarget),n.render(this.feedbackScene,this.camera),n.setRenderTarget(null),n.setClearColor(r,i),n.readRenderTargetPixelsAsync(this.feedbackTarget,0,0,128,128,this.feedbackPixels).then(()=>{if(this.disposed)return;let n=new Set;for(let e=0;e<this.feedbackPixels.length;e+=4){let t=this.feedbackPixels[e]+this.feedbackPixels[e+1]*256-1;t<0||t>=this.data.cards.length||(n.add(t),this.feedbackDependencies[t].forEach(e=>n.add(e)))}this.visibleCards=n,this.feedbackCamera.position.copy(e),this.feedbackCamera.quaternion.copy(t)}).catch(()=>{this.feedbackFailed=!0}).finally(()=>{this.feedbackPending=!1})}async start(e,t,n){n(`Preparing GPU programs for the house`);for(let e of[this.copyMaterial,this.visibilityMaterial,this.directMaterial,this.bounceMaterial,this.filterMaterial])if(this.quad.material=e,this.quad.geometry=this.tileGeometry,await this.renderer.compileAsync(this.fullScene,this.flatCamera),(e===this.directMaterial||e===this.filterMaterial)&&(this.quad.geometry=this.plane,await this.renderer.compileAsync(this.fullScene,this.flatCamera)),this.disposed)return;if(await this.renderer.compileAsync(this.captureScene,this.flatCamera),await this.renderer.compileAsync(this.scene,this.camera),await this.renderer.compileAsync(this.feedbackScene,this.camera),this.disposed)return;this.renderer.setClearColor(0,0);for(let e of[this.visibility,this.direct,this.displayDirect,...this.history,this.scratch,this.filtered])this.renderer.setRenderTarget(e),this.renderer.clear();n(`Capturing surface colours and geometry`),this.renderer.setRenderTarget(this.gbuffer),this.renderer.render(this.captureScene,this.flatCamera),this.renderer.autoClear=!1,this.uniforms.paddingPass.value=1,this.renderer.render(this.captureScene,this.flatCamera),this.uniforms.paddingPass.value=0,this.renderer.autoClear=!0,this.renderer.setRenderTarget(null),this.captureData.dispose(),this.captureData.image.data=new Float32Array,this.readyAt=performance.now();let r=n=>{if(this.disposed)return;if(this.animation=requestAnimationFrame(r),document.hidden||this.paused){this.previous=0;return}let i=this.previous?n-this.previous:16.67;if(this.previous=n,e(Math.min(i/1e3,.05)),this.timer){this.gl.getParameter(this.timer.GPU_DISJOINT_EXT)&&(this.queries.forEach(({query:e})=>this.gl.deleteQuery(e)),this.queries.length=0);let e;for(;this.queries.length&&this.gl.getQueryParameter(this.queries[0].query,this.gl.QUERY_RESULT_AVAILABLE);){let{query:t,tiles:n}=this.queries.shift(),r=Number(this.gl.getQueryParameter(t,this.gl.QUERY_RESULT))/1e6;this.gl.deleteQuery(t),this.gpuMs.push(r),this.gpuMs.length>300&&this.gpuMs.shift(),e={milliseconds:r,tiles:n}}e&&this.frame-this.lastBudgetFrame>=20&&(this.tilesPerFrame=ie(this.tilesPerFrame,e.milliseconds*this.tilesPerFrame/e.tiles,i<25?6:3),this.lastBudgetFrame=this.frame)}let a=!this.frozenLighting&&this.timer&&this.queries.length<6?this.gl.createQuery():null;a&&this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT,a),this.frozenLighting||this.step(),!this.frozenLighting&&this.frame%12==0&&this.requestVisibilityFeedback(),a&&(this.gl.endQuery(this.timer.TIME_ELAPSED_EXT),this.queries.push({query:a,tiles:Math.min(this.tilesPerFrame,this.data.cards.length)})),this.renderer.setRenderTarget(null),this.renderer.render(this.scene,this.camera),this.frames.push(i),this.frames.length>300&&this.frames.shift(),this.frame++,t()};this.animation=requestAnimationFrame(r)}stats(){return{frames:this.frame,frozenLighting:this.frozenLighting,cards:this.data.cards.length,triangles:(this.data.display??this.data).position.length/9,daylightMode:this.uniforms.daylightEnabled.value?this.uniforms.prototypeDaylight.value?`windows`:`exterior`:`off`,daylightEmitters:this.daylightEmitters,lightingTriangles:this.data.position.length/9,proxyInstances:this.data.proxyInstances??0,proxyGeometries:this.data.proxyGeometries??0,tileResolution:16,geometryPreparationMs:this.data.preparationMs??0,sharedDetailInstances:this.data.sharedDetailInstances??0,preparedCards:this.samples.filter(Boolean).length,visibleCards:this.visibleCards?.size??0,visibleUnprepared:this.visibleCards?[...this.visibleCards].filter(e=>this.samples[e]===0).length:0,feedbackFailed:this.feedbackFailed,pendingVisibility:this.visibilityDirty.size,pendingDirect:this.fullDirectDirty?this.data.cards.length:0,tilesPerFrame:this.tilesPerFrame,fps:1e3/(W(this.frames,.5)||16.67),frameP95Ms:W(this.frames,.95),lightingGpuMedianMs:this.frozenLighting?0:W(this.gpuMs,.5),lightingGpuP95Ms:this.frozenLighting?0:W(this.gpuMs,.95),startupMs:this.readyAt-this.started,firstSweepMs:this.firstSweepMs,lightSweepMs:this.lightSweepMs,programs:this.renderer.info.programs?.length??0,device:this.device,viewport:{width:this.renderer.domElement.width,height:this.renderer.domElement.height,pixelRatio:this.renderer.getPixelRatio()},cacheMiB:(this.data.width*this.data.height*132+131072)/1048576,bvhStackDepth:this.data.bvhStackDepth,columns:32}}async measureView(e,n){let r=this.data.display??this.data,i=new d;this.camera.updateMatrixWorld(),i.setFromCamera(new t(e,n),this.camera);let a=i.intersectObjects(this.scene.children,!1)[0];if(!a?.face)return null;let o=[a.face.a,a.face.b,a.face.c],s=o.map(e=>new x().fromArray(r.position,e*3)),c=new u(...s).getBarycoord(a.point,new x),l=new t;o.forEach((e,n)=>l.addScaledVector(new t().fromArray(r.chart,e*2),c.getComponent(n)));let f=async(e,t=l)=>{let n=t.x-.5,r=t.y-.5,i=Math.floor(n),a=Math.floor(r),o=n-i,s=r-a,c=e.texture.type===g,u=c?new Float32Array(16):new Uint16Array(16);await this.renderer.readRenderTargetPixelsAsync(e,i,a,2,2,u);let d=[0,0,0,0];for(let e=0;e<2;e++)for(let t=0;t<2;t++){let n=(t?o:1-o)*(e?s:1-s);for(let r=0;r<4;r++){let i=u[(e*2+t)*4+r];d[r]+=(c?i:O.fromHalfFloat(i))*n}}return[...d.slice(0,3).map(e=>e/Math.max(d[3],.001)),d[3]]},p=async e=>{if(o.reduce((e,t,n)=>e+r.vertexLighting[t]*c.getComponent(n),0)<=.5)return f(e);let n=await Promise.all(o.map(n=>f(e,new t().fromArray(r.vertexLightChart,n*2))));return[0,1,2,3].map(e=>n.reduce((t,n,r)=>t+n[e]*c.getComponent(r),0))},m=Math.floor(l.y/16)*32+Math.floor(l.x/16),h=this.scene.children[0].material[a.face.materialIndex];return{point:a.point.toArray(),chart:m,name:this.data.cards[m].name,updates:this.samples[m],normal:a.face.normal.toArray(),colour:h.uniforms.finishColour.value.toArray(),vertexLighting:o.map(e=>r.vertexLighting[e]),direct:await f(this.displayDirect),bounce:await p(this.filtered),history:await p(this.history[this.index])}}dispose(){this.disposed=!0,cancelAnimationFrame(this.animation),this.queries.forEach(({query:e})=>this.gl.deleteQuery(e)),this.materials.forEach(e=>e.dispose()),this.textures.forEach(e=>e.dispose()),this.white.dispose(),this.bvh.dispose(),this.vertexCharts.dispose(),this.captureData.dispose(),[this.gbuffer,this.visibility,this.direct,this.displayDirect,...this.history,this.scratch,this.filtered,this.feedbackTarget].forEach(e=>e.dispose()),this.geometry.dispose(),this.displayGeometry.dispose(),this.treeGeometry.dispose(),this.tileGeometry.dispose(),this.plane.dispose(),this.renderer.dispose(),this.renderer.domElement.remove()}},G=`houseLightingLab.prototypeDaylight`;function xe(e,t){let n=e.get(`prototypeDaylight`);return n===`0`||n===`1`?n===`1`:t!==`0`}var K=new URLSearchParams(location.search),q=null;try{q=localStorage.getItem(G)}catch{}var J=xe(K,q),Y=J||K.get(`daylightOnly`)===`1`;document.title=`House lighting lab`,document.querySelector(`#lab`).innerHTML=`<aside>
<div class="eyebrow">HABRENO · EXPERIMENT</div><h1>House lighting lab</h1>
<p>Compare live lighting, prepared walkthroughs and reference renders using your house geometry.</p>
<label class="switch">Daylight<input id="daylight" type="checkbox" checked></label>
<label class="switch">Prototype window daylight<input id="prototype-daylight" type="checkbox" autocomplete="off"></label>
<p class="note">Uses luminous windows and sky through open exterior doors. Your choice is remembered. Switching reloads this view with room lamps and direct sun off.</p>
<label class="switch">Bounced light<input id="bounce" type="checkbox" checked></label>
<label class="switch">Show surface cache cards<input id="surface-cache-cards" type="checkbox" autocomplete="off" aria-describedby="surface-cache-cards-help"></label>
<p class="note" id="surface-cache-cards-help">Tint visible surfaces by their assigned lighting card in the live view.</p>
<h2>Room lights</h2><div id="lamps"></div>
<h2>View brightness</h2><input id="exposure" aria-label="View brightness" type="range" min="-2" max="3" step=".25" value="0">
<div class="choices"><button id="start-view">Starting view</button><button id="refresh-house">Refresh house snapshot</button></div>
<section><h2>Stable walkthrough</h2>
<p class="note">Prepare prototype daylight once, then walk without lighting updates. Uses full-geometry light paths, with room lamps and direct sun off. Prepare again after house edits. Reflections are approximate away from the starting room.</p>
<label class="reference-option">Preparation quality<select id="prepared-samples"><option value="128">Preview · 128 samples</option><option value="512" selected>High · 512 samples</option><option value="1024">Higher · 1024 samples</option></select></label>
<div class="choices"><button id="prepared-start" disabled>Prepare walkthrough</button><button id="prepared-stop" disabled>Cancel preparation</button></div>
<p class="note" id="prepared-state" role="status" aria-live="polite">Preparation may take several minutes. The completed lighting stays fixed as the camera moves.</p></section>
<section id="reference-controls"><h2>Final still / reference render</h2>
<p class="note">Full geometry and original textures, with many light paths. Uses this camera, daylight and exposure. The live view pauses while it renders.</p>
<label class="reference-option">Image width<select id="reference-width"><option value="640">640 px · preview</option><option value="1280" selected>1280 px</option><option value="1920">1920 px</option><option value="2560">2560 px</option><option value="3840">3840 px</option></select></label>
<label class="reference-option">Texture detail<select id="reference-textures"><option value="512">Standard · 512 px</option><option value="1024" selected>High · 1024 px</option><option value="2048">Higher · 2048 px</option></select></label>
<p class="note">The image keeps this view's proportions. Larger images and higher detail take longer to render. Wait for “HQ render complete”, then save the image.</p>
<label class="switch">Denoise final image<input id="reference-denoise" type="checkbox" checked></label>
<label class="switch">Exterior view and designer sun<input id="reference-exterior" type="checkbox" checked></label>
<p class="note">Clear windows, the designer’s outside view and current sun direction. Keeps the reference sky-light strength. Switch off for the original white-window comparison.</p>
<p class="note">Local GPU denoising preserves detail using surface-colour and normal guides. Requires WebGPU. Switch off for an unfiltered reference.</p>
<label class="reference-option">Materials<select id="reference-materials"><option value="pbr">Authored PBR</option><option value="diffuse">Diffuse comparison</option></select></label>
<label class="reference-option">Samples per pixel<select id="reference-samples"><option>256</option><option selected>512</option><option>1024</option><option>4096</option></select></label>
<label class="reference-option">Maximum bounces<select id="reference-bounces"><option>16</option><option selected>32</option><option>64</option></select></label>
<div class="choices"><button id="reference-start">Render reference</button><button id="reference-stop" disabled>Return to live</button></div>
<p id="reference-state" class="note" role="status" aria-live="polite">No reference rendered yet.</p>
<div class="choices"><button id="reference-image" disabled>Save HQ image</button><button id="reference-compare" disabled>Show raw image</button><button id="reference-data" disabled>Save raw HDR</button></div>
<button id="reference-report" disabled>Save reference settings</button>
<p class="note">Compare at 256, 1024 and 4096 samples to judge convergence. This keeps the prototype sky and glazing assumptions; it is not a measured daylight simulation.</p></section>
<p class="note">Move with WASD or arrows; Q/E move down/up. Drag to look. This view does not edit your house.</p>
<details><summary>Measurements &amp; limits</summary><dl id="measurements"></dl><button id="report">Save performance report</button>
<p class="note">Geometry and finishes are a snapshot; refresh after edits. Light controls affect only this tab. Prototype daylight uses luminous panes and sky through openings. The live experiment approximates diffuse lighting. Prepared walkthroughs use authored materials with fixed surface lighting and one local reflection capture; capture charts still limit shadow detail. Use the reference render for full camera-dependent light paths.</p></details>
</aside><main id="viewport"><div class="hud"><span id="fps" class="pill">Preparing</span><span id="gpu" class="pill">House lighting</span><span id="progress" class="pill"></span><span id="daylight-mode" class="pill"></span></div>
<div class="help">Drag to look · WASD / arrows · Q/E down/up · Shift faster</div><div id="loading">Reading the house snapshot…</div></main>`;var X=e=>document.getElementById(e),Z=e=>{X(`loading`).textContent=e},Q,$;try{let e=window.opener?.houseLightingSource;if(!e)throw Error(`Open your house in the editor, then choose “Open house lighting lab” in the 3D view menu. Keep the editor tab open.`);X(`prototype-daylight`).checked=J;let t=e.snapshot({prototypeDaylight:J});if(J&&t.prototypeDaylight!==!0)throw Error(`The editor could not supply prototype window daylight. Save your project, refresh the main editor tab, then reopen the house lighting lab.`);try{localStorage.setItem(G,J?`1`:`0`)}catch{}try{let e=sessionStorage.getItem(`houseLabComparisonCamera`);if(sessionStorage.removeItem(`houseLabComparisonCamera`),e){let n=JSON.parse(e);n.position?.length===3&&n.quaternion?.length===4&&(t.position=n.position,t.quaternion=n.quaternion)}}catch{}$=new Worker(new URL(`/assets/houseGeometry.worker-Dnb3bA7r.js`,``+import.meta.url),{type:`module`});let n=await new Promise((e,n)=>{$.onmessage=t=>{t.data.error?n(Error(t.data.error)):t.data.result?e(t.data.result):Z(t.data.message)},$.onerror=e=>n(Error(e.message)),$.postMessage(t.parts)});$.terminate(),$=void 0;let r=X(`viewport`),i=new be(r,t,n);Q=i;let a,o=new Map,s=()=>{o.forEach((e,t)=>t.disabled=e),o.clear(),X(`prepared-stop`).disabled=!0,X(`prepared-stop`).textContent=`Cancel preparation`};X(`prepared-start`).addEventListener(`click`,async()=>{if(!t.prototypeDaylight){X(`prepared-state`).textContent=`Enable prototype window daylight first, then prepare the walkthrough.`;return}if(t.finishes.some(e=>!e.daylightEmitter&&!e.referenceMaterial)){X(`prepared-state`).textContent=`Reopen this lab from the updated editor to capture authored materials.`;return}document.querySelectorAll(`aside input, aside button, aside select`).forEach(e=>{o.set(e,e.disabled),e.disabled=!0}),X(`prepared-state`).textContent=`Loading lighting preparation…`;try{let{HousePreparedLighting:e}=await M(async()=>{let{HousePreparedLighting:e}=await import(`./housePrepared-D5oB70SY.js`);return{HousePreparedLighting:e}},__vite__mapDeps([0,1,2,3,4,5,6]));a=new e(i,t,Number(X(`prepared-samples`).value)),Object.assign(window,{housePreparedLighting:a}),X(`prepared-stop`).disabled=!1,await a.prepare(e=>X(`prepared-state`).textContent=e),X(`prepared-stop`).textContent=`Return to live experiment`}catch(e){a=void 0,Object.assign(window,{housePreparedLighting:void 0}),s(),X(`prepared-state`).textContent=e instanceof DOMException&&e.name===`AbortError`?`Preparation cancelled.`:`Preparation failed: ${e instanceof Error?e.message:String(e)}`}}),X(`prepared-stop`).addEventListener(`click`,()=>{if(a){if(!a.stats().ready){a.cancel(),X(`prepared-state`).textContent=`Cancelling preparation…`,X(`prepared-stop`).disabled=!0;return}a.dispose(),a=void 0,Object.assign(window,{housePreparedLighting:void 0}),s(),X(`prepared-state`).textContent=`Live experiment resumed. Prepare again for a stable walkthrough.`}}),Object.assign(window,{houseLightingLab:i});let c=structuredClone(e.lighting()),l=``,u=0,d=0,f=new Map;Y&&c.lights.forEach((e,t)=>f.set(t,!1));let p=()=>i.setInput({...c,daylight:X(`daylight`).checked,sunColour:Y?[0,0,0]:c.sunColour,lights:c.lights.map((e,t)=>({...e,power:f.get(t)===!1?0:f.get(t)===!0&&e.power===0?90:e.power}))}),m=()=>{X(`lamps`).replaceChildren(...c.lights.slice(0,32).map((e,t)=>{let n=document.createElement(`label`);n.className=`switch`,n.textContent=`Light ${t+1} · ${e.position[1].toFixed(1)} m`;let r=document.createElement(`input`);return r.type=`checkbox`,r.checked=f.get(t)??e.power>0,r.dataset.lamp=String(t),r.addEventListener(`change`,()=>{f.set(t,r.checked),p()}),n.append(r),n}))};X(`daylight`).checked=Y||c.daylight,m(),p();let h=!1;X(`prototype-daylight`).addEventListener(`change`,()=>{let e=X(`prototype-daylight`).checked;h=!0;try{localStorage.setItem(G,e?`1`:`0`)}catch{}X(`prototype-daylight`).disabled=!0,X(`loading`).hidden=!1,Z(`Switching daylight mode…`);try{sessionStorage.setItem(`houseLabComparisonCamera`,JSON.stringify({position:i.camera.position.toArray(),quaternion:i.camera.quaternion.toArray()}))}catch{}let t=new URL(location.href);t.searchParams.set(`prototypeDaylight`,e?`1`:`0`),t.searchParams.set(`daylightOnly`,`1`),location.href=t.href}),X(`daylight`).addEventListener(`change`,p),X(`bounce`).addEventListener(`change`,()=>i.setIndirect(X(`bounce`).checked));let g=X(`surface-cache-cards`);g.addEventListener(`change`,()=>i.setSurfaceCacheCardsVisible(g.checked)),X(`exposure`).addEventListener(`input`,()=>i.setExposure(Number(X(`exposure`).value))),X(`refresh-house`).addEventListener(`click`,()=>location.reload()),X(`report`).addEventListener(`click`,()=>{let e=URL.createObjectURL(new Blob([JSON.stringify(i.stats(),null,2)],{type:`application/json`})),t=document.createElement(`a`);t.href=e,t.download=`house-lighting-lab.json`,t.click(),setTimeout(()=>URL.revokeObjectURL(e),1e3)});let _,v=0,y=new Map,b=e=>{X(`reference-state`).textContent!==e&&(X(`reference-state`).textContent=e)},S=()=>{v++,_?.dispose(),_=void 0,Object.assign(window,{houseLightingReference:void 0}),i.setPaused(!1),y.forEach((e,t)=>{t.disabled=e}),y.clear();for(let e of[`reference-stop`,`reference-image`,`reference-compare`,`reference-data`,`reference-report`])X(e).disabled=!0;X(`reference-compare`).textContent=`Show raw image`,b(`Live view resumed. Render again to capture this camera.`)};X(`reference-stop`).addEventListener(`click`,S),X(`reference-start`).addEventListener(`click`,async()=>{let n=++v,a=X(`reference-exterior`).checked,o=i.referenceInput();if(!o)return;if(a){let t=e.lighting();o.sunDirection=[...t.sunDirection],o.sunColour=[...t.sunColour]}let s=a?e.snapshot({referenceExterior:!0}):t;if(a&&!s.exterior){b(`Refresh the main editor and reopen the lab to capture the exterior view.`);return}let c={diffuse:X(`reference-materials`).value===`diffuse`,denoise:X(`reference-denoise`).checked,width:Number(X(`reference-width`).value),textureSize:Number(X(`reference-textures`).value),samples:Number(X(`reference-samples`).value),bounces:Number(X(`reference-bounces`).value)};if(!c.diffuse&&t.finishes.some(e=>!e.daylightEmitter&&!e.referenceMaterial)){b(`Reopen this lab from the updated editor to capture authored PBR materials, or select Diffuse comparison.`);return}document.querySelectorAll(`aside input, aside button, aside select`).forEach(e=>{y.set(e,e.disabled),e.disabled=!0}),X(`reference-stop`).disabled=!1,i.setPaused(!0),b(`Loading the reference renderer…`);try{let{HouseReference:e}=await M(async()=>{let{HouseReference:e}=await import(`./houseReference-BZ7Siw0r.js`);return{HouseReference:e}},__vite__mapDeps([7,1,2,8,3,4,5,6]));if(n!==v)return;_=new e(r,s,o,i.camera,i.renderer.toneMappingExposure,c,e=>{if(n===v&&(b(e),_)){X(`reference-image`).disabled=!_.canSave,X(`reference-image`).textContent=_.hasDenoisedImage&&!_.showingRaw?`Save HQ image`:`Save raw image`,X(`reference-compare`).disabled=!_.hasDenoisedImage;for(let e of[`reference-data`,`reference-report`])X(e).disabled=_.tracer.samples<1}}),Object.assign(window,{houseLightingReference:_}),a&&s.finishes.forEach(e=>e.referenceMaterial?.dispose()),await _.start()}catch(e){if(n!==v)return;S(),b(`Reference failed: ${e instanceof Error?e.message:String(e)}`)}});let C=(e,t)=>{let n=URL.createObjectURL(e),r=document.createElement(`a`);r.href=n,r.download=t,r.click(),setTimeout(()=>URL.revokeObjectURL(n),1e3)};X(`reference-image`).addEventListener(`click`,()=>{let e=_?.renderer.domElement,t=_?.hasDenoisedImage&&!_.showingRaw?`hq`:`raw`;e?.toBlob(n=>{n&&C(n,`house-render-${t}-${e.width}x${e.height}.png`)})}),X(`reference-compare`).addEventListener(`click`,()=>{_?.hasDenoisedImage&&(_.showRaw(!_.showingRaw),X(`reference-compare`).textContent=_.showingRaw?`Show HQ image`:`Show raw image`,X(`reference-image`).textContent=_.showingRaw?`Save raw image`:`Save HQ image`)}),X(`reference-report`).addEventListener(`click`,()=>{_&&C(new Blob([JSON.stringify(_.stats(),null,2)],{type:`application/json`}),`house-reference.json`)}),X(`reference-data`).addEventListener(`click`,async()=>{if(!_)return;let{width:e,height:t,values:n}=await _.pixels(),r=new Float32Array(e*t*3);for(let i=0;i<e*t;i++)r.set(n.subarray(i*4,i*4+3),i*3);C(new Blob([`PF\n${e} ${t}\n-1.0\n`,r.buffer]),`house-reference.pfm`)}),window.addEventListener(`pagehide`,()=>{v++,_?.dispose()},{once:!0});let w=new D(0,0,0,`YXZ`);w.setFromQuaternion(i.camera.quaternion,`YXZ`),X(`start-view`).addEventListener(`click`,()=>{i.camera.position.fromArray(t.position),i.camera.quaternion.fromArray(t.quaternion),w.setFromQuaternion(i.camera.quaternion,`YXZ`)});let T=i.renderer.domElement;T.tabIndex=0;let E=!1;T.addEventListener(`pointerdown`,e=>{E=!0,T.setPointerCapture(e.pointerId),T.focus()}),T.addEventListener(`pointerup`,()=>E=!1),T.addEventListener(`pointercancel`,()=>E=!1),T.addEventListener(`pointermove`,e=>{E&&(w.y-=e.movementX*.003,w.x=Math.max(-1.5,Math.min(1.5,w.x-e.movementY*.003)),i.camera.quaternion.setFromEuler(w))});let O=new Set,k=new Set([`KeyW`,`KeyA`,`KeyS`,`KeyD`,`KeyQ`,`KeyE`,`ArrowUp`,`ArrowDown`,`ArrowLeft`,`ArrowRight`,`ShiftLeft`,`ShiftRight`]);window.addEventListener(`keydown`,e=>{document.activeElement===T&&k.has(e.code)&&(O.add(e.code),e.preventDefault())}),window.addEventListener(`keyup`,e=>O.delete(e.code)),window.addEventListener(`blur`,()=>{O.clear(),E=!1});let A=new x,j=new x,N=new x,P=new ResizeObserver(()=>i.resize());P.observe(r),await i.start(t=>{let n=performance.now();if(!a&&n-u>500){u=n;try{let t=structuredClone(e.lighting()),n=JSON.stringify(t);n!==l&&(l=n,c=t,m(),p())}catch{}}j.set(-Math.sin(w.y),0,-Math.cos(w.y)),N.set(Math.cos(w.y),0,-Math.sin(w.y));let r=Number(O.has(`KeyD`)||O.has(`ArrowRight`))-Number(O.has(`KeyA`)||O.has(`ArrowLeft`)),o=Number(O.has(`KeyW`)||O.has(`ArrowUp`))-Number(O.has(`KeyS`)||O.has(`ArrowDown`));A.copy(j).multiplyScalar(o).addScaledVector(N,r),A.y=Number(O.has(`KeyE`))-Number(O.has(`KeyQ`)),A.lengthSq()&&i.camera.position.addScaledVector(A.normalize(),t*(O.has(`ShiftLeft`)||O.has(`ShiftRight`)?4:1.5))},()=>{let e=performance.now();if(e-d<500)return;d=e;let n=i.stats();h||(X(`loading`).hidden=n.frames>0,X(`prototype-daylight`).checked=t.prototypeDaylight===!0),X(`daylight-mode`).textContent=n.frozenLighting?`Prepared daylight`:n.daylightMode===`off`?`Daylight off`:n.daylightMode===`windows`?n.daylightEmitters?`Prototype daylight`:`Prototype daylight · no window panes`:`Exterior daylight`,X(`fps`).textContent=`${Math.round(n.fps)} FPS`,X(`gpu`).textContent=n.frozenLighting?`Lighting prepared`:`Lighting ${n.lightingGpuMedianMs.toFixed(2)} ms`,X(`progress`).textContent=n.frozenLighting?`Stable walkthrough`:n.pendingDirect?`Updating lights`:n.visibleCards&&!n.visibleUnprepared?`Live lighting`:`Preparing visible surfaces`;let r=n.frozenLighting?[[`Mode`,`Prepared daylight · no lighting updates during navigation`],[`Preparation`,`${a?.stats().samples} samples · 32 bounces`],[`Scene`,`${n.triangles.toLocaleString()} triangles`],[`Frame p95`,`${n.frameP95Ms.toFixed(2)} ms`],[`Reflections`,`One local capture at the preparation viewpoint`],[`Viewport`,`${n.viewport.width} × ${n.viewport.height}`],[`GPU`,n.device]]:[[`Scene`,`${n.triangles.toLocaleString()} triangles · ${n.cards} cards`],[`Cache`,`${n.tileResolution} × ${n.tileResolution} · ${n.cacheMiB.toFixed(1)} MiB targets`],[`Lighting GPU median / p95`,`${n.lightingGpuMedianMs.toFixed(2)} / ${n.lightingGpuP95Ms.toFixed(2)} ms`],[`Frame p95`,`${n.frameP95Ms.toFixed(2)} ms`],[`Work per frame`,`${n.tilesPerFrame} cards`],[`Background surface coverage`,`${Math.round(n.preparedCards/n.cards*100)}% · nearby surfaces update first`],[`Visible surfaces`,`${n.visibleCards-n.visibleUnprepared} / ${n.visibleCards} prepared`],[`Viewport`,`${n.viewport.width} × ${n.viewport.height}`],[`Shader programs`,String(n.programs)],[`GPU`,n.device]];X(`measurements`).replaceChildren(...r.flatMap(([e,t])=>{let n=document.createElement(`dt`),r=document.createElement(`dd`);return n.textContent=e,r.textContent=t,[n,r]}))},Z),X(`prepared-start`).disabled=!1,window.addEventListener(`pagehide`,()=>{a?.cancel(),a?.dispose(),P.disconnect(),i.dispose()},{once:!0})}catch(e){$?.terminate(),Q?.dispose(),Z(`Could not start: ${e instanceof Error?e.message:String(e)}`),console.error(e)}