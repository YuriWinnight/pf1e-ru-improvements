import {zones,atHeight,viewerHeight,roomAt,inside,floorAt,roomsAt} from "./weather-geometry.js";

export const sourceKey="localAtmosphere";
export const kinds={
  bubbles:["Пузырьки","circle-notch","#a7eaff",80,1],
  smoke:["Дым","smog","#625e62",72,0.8],
  fog:["Туман","cloud","#d3dfeb",62,0.45],
  dust:["Пылинки","sun","#ffe5ae",75,0.6],
  sparks:["Искры","fire","#ffac50",95,1],
  lights:["Светлячки","star","#ebff86",90,0.65]
};
export function sources(scene){
  const list=scene?.flags?.["pf1e-ru-improvements"]?.[sourceKey];
  if(!Array.isArray(list))return [];
  return list.map(s=>s?.kind==="steam"?{...s,kind:"fog",name:s.name==="Пар"?"Туман":s.name}:s)
    .filter(s=>s&&Object.hasOwn(kinds,s.kind));
}
let roomCache;
function liveRoom(scene,zone,p){
  const height=viewerHeight(),z=atHeight(zone,height)?height:zone.bottom??(zone.top-0.01);
  const band=floorAt(scene,z),level=band?band.bottom+":"+band.top:z;
  if(!roomCache||roomCache.scene!==scene)roomCache={scene,levels:new Map()};
  // Arbitrary heights outside Levels share one replaceable cache slot.
  const slot=band?level:"custom";
  let floor=roomCache.levels.get(slot);
  if(!floor||floor.level!==level){
    floor={level,faces:roomsAt(scene,z,band),hits:new Map()};
    roomCache.levels.set(slot,floor);
  }
  const key=zone.id+":"+p;
  if(!floor.hits.has(key)){
    const match=roomAt(scene,p,z,true,floor.faces,zone);
    floor.hits.set(key,match?.points??null);
  }
  return floor.hits.get(key);
}
export function footprint(s,scene){
  if(!s.zone)return s;
  const zone=zones(scene).find(z=>z.id===s.zone);
  if(!zone||!s.points)return zone;
  // A moved boundary must never leave the old room's effect outside the roof.
  const anchor=s.roomAnchor??s.point;
  if(!anchor||!inside(zone.points,...anchor))return;
  const points=liveRoom(scene,zone,anchor);
  return points?{...zone,points}:undefined;
}

// Render in map coordinates, before Foundry lighting and vision. The geometry
// itself is the room polygon, so the outdoor depth mask never clips the room
// effect and the effect cannot spill beyond its walls.
const vertex=`
precision highp float;
attribute vec2 aVertexPosition;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform float cell;
uniform vec2 center;
varying vec2 p;
void main(){
  p=(aVertexPosition-center)/cell;
  gl_Position=vec4((projectionMatrix*translationMatrix*vec3(aVertexPosition,1.0)).xy,0.0,1.0);
}`;
const fragment=`
precision highp float;
varying vec2 p;
uniform float time;
uniform float seed;
uniform float opacity;
uniform float sizeFactor;
uniform float density;
uniform float radius;
uniform vec3 tint;
uniform float kind;
uniform sampler2D noiseMap;

float noise(vec2 q){
  vec2 f=fract(q);
  return texture2D(noiseMap,(floor(q)+f*f*(3.0-2.0*f)+0.5)/256.0).r;
}
float clouds(vec2 q){
  mat2 r=mat2(1.63,1.22,-1.22,1.63);
  return 0.53*noise(q)+0.27*noise(r*q)+0.135*noise(r*r*q)+0.065*noise(r*r*r*q);
}
float vapor(vec2 q,float t){
  bool fog=kind>1.5;
  float rate=fog?0.12:0.31;
  q*=fog?vec2(0.86,0.98):vec2(1.85,1.12);
  q+=fog?vec2(-t*rate,t*0.04):vec2(0.07*t,rate*t);
  vec2 swirl=vec2(clouds(q*0.65+0.12*t),clouds(q*0.69-0.09*t+4.0));
  float v=clouds(q+(swirl-0.5)*(fog?1.6:2.55));
  // Density changes the coverage of the cloud field independently of its tint and opacity.
  float coverage=clamp(density,0.0,1.0);
  v+=density<1.0?(density-1.0)*0.32:(density-1.0)*0.13;
  float base=smoothstep(0.19,0.86,v);
  if(fog)return 0.17*coverage+base*0.70;
  float wisps=pow(max(0.0,1.0-abs(v-0.51)*4.0),2.0);
  return base*0.76+wisps*0.18;
}
// Add stable, independently seeded layers above 100%. Keep existing emitters
// in place when changing density and soften the transition at partial counts.
float presence(float sampleValue,float amount){
  return smoothstep(0.96*sampleValue,0.96*sampleValue+0.04,amount);
}
// Stationary emitters in the XY plane. Project height towards the camera,
// increasing the apparent size, spread and glow of each rising ember.
float rising(vec2 q,float t,bool bubble,float amount){
  vec2 id=floor(q);
  vec3 randoms=texture2D(noiseMap,(id+0.5)/256.0).rgb;
  float weight=presence(randoms.b,amount);
  if(weight<=0.0)return 0.0;
  vec2 rnd=randoms.rg;
  float cycle=t*(bubble?0.32:0.74)*(0.72+0.55*rnd.y)+rnd.x;
  float age=fract(cycle);
  vec2 dir=texture2D(noiseMap,(id+floor(cycle)*vec2(13.0,7.0)+0.5)/256.0).rg;
  float theta=6.283185*dir.x;
  vec2 axis=vec2(cos(theta),sin(theta));
  if(!bubble&&radius>0.0)axis=normalize(p+0.65*axis+vec2(0.0001));
  float perspective=1.0/(1.0-0.72*age);
  vec2 drift=axis*(0.045+0.058*dir.y)*(perspective-1.0);
  drift+=vec2(-axis.y,axis.x)*sin(age*5.0+theta)*0.033;
  // Keep the rim within the emitter cell as large bubbles approach the camera.
  vec2 shift=(rnd-0.5)*0.19+drift;
  if(bubble)shift*=1.0-0.4*max(sizeFactor-1.0,0.0);
  vec2 offset=(fract(q)-0.5-shift)/sizeFactor;
  float life=weight*smoothstep(0.0,0.12,age)*(1.0-smoothstep(bubble?0.88:0.65,1.0,age));
  float size=(0.6+0.45*dir.y)*perspective;
  if(bubble){
    float r=0.052*size;
    float d=length(offset);
    float rim=1.0-smoothstep(0.004,0.015,abs(d-r));
    float glint=1.0-smoothstep(0.0,0.024,length(offset+r*vec2(0.44,0.52)));
    return life*(0.62*rim+glint+0.09*(1.0-smoothstep(0.0,r,d)));
  }
  float d=length(offset)/size;
  float core=1.0-smoothstep(0.008,0.038,d);
  float tail=length(offset+axis*clamp(-dot(offset,axis),0.0,0.032*size))/size;
  return life*(core+0.52*exp(-tail*36.0)+0.31*exp(-d*15.0));
}
float particles(vec2 q,float t,float amount){
  bool firefly=kind>4.5;
  q*=firefly?0.9:2.05;
  q.y+=t*0.14;
  vec2 id=floor(q), f=fract(q)-0.5;
  vec3 rand=texture2D(noiseMap,(id+0.5)/256.0).rgb;
  float weight=presence(rand.b,amount);
  if(weight<=0.0)return 0.0;
  float phase=rand.x*31.4+t*(0.6+rand.y);
  f-=0.28*vec2(sin(phase),cos(phase*1.25+rand.y*3.0));
  float d=length(f)/((0.55+0.58*rand.x)*sizeFactor);
  float core=1.0-smoothstep(0.005,firefly?0.034:0.045,d);
  float halo=0.56*exp(-d*(firefly?18.0:25.0));
  return weight*(core+halo)*(0.55+0.45*sin(phase*1.35));
}
float layerAt(vec2 pos,float t,float amount){
  if(kind<0.5)return rising(pos*1.35,t,true,amount);
  if(kind>3.5&&kind<4.5)
    return rising(pos*2.35,t,false,amount)+0.7*rising(pos*1.8+7.5,t*1.22,false,amount);
  return particles(pos,t,amount);
}
void main(){
  float fade=radius>0.0?1.0-smoothstep(0.12,1.0,length(p)/radius):1.0;
  if(fade<=0.0)discard;
  vec2 origin=vec2(seed,seed*0.47);
  float a;
  if(kind>0.5&&kind<2.5)a=vapor(p/sizeFactor+origin,time);
  else{
    vec2 pos=p+origin;
    a=layerAt(pos,time,density);
    if(density>1.0)a+=layerAt(pos+vec2(23.37,16.56),time+5.0,density-1.0);
    if(density>2.0)a+=layerAt(pos+vec2(61.72,47.23),time+11.0,density-2.0);
  }
  a=clamp(a*opacity*fade,0.0,1.0);
  gl_FragColor=vec4(tint*a,a);
}`;

let grain,layer,ticker,frame,preview;
const rendered=new Map();
function noiseMap(){
  if(grain)return grain;
  const pixels=new Uint8Array(256*256*4);
  let seed=8736;
  for(let i=0;i<pixels.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    pixels[i]=i%4===3?255:seed>>>24;
  }
  grain=PIXI.Texture.fromBuffer(pixels,256,256,{scaleMode:PIXI.SCALE_MODES.LINEAR,
    wrapMode:PIXI.WRAP_MODES.REPEAT,mipmap:PIXI.MIPMAP_MODES.OFF});
  return grain;
}
function makeMesh(s,points,cell){
  const vertices=points.flat();
  const indices=PIXI.utils.earcut(vertices);
  const geom=new PIXI.Geometry().addAttribute("aVertexPosition",new Float32Array(vertices),2)
    .addIndex(new Uint16Array(indices));
  const seed=[...s.id].reduce((n,c)=>(n*31+c.charCodeAt(0))%1579,0)/17;
  const uniforms={cell,seed,center:s.point??points[0],time:0,kind:0,radius:0,
    opacity:1,sizeFactor:1,density:1,tint:new Float32Array(3),noiseMap:noiseMap()};
  const mesh=new PIXI.Mesh(geom,PIXI.Shader.from(vertex,fragment,uniforms));
  mesh.eventMode="none";
  mesh.cullable=true;
  return mesh;
}
function remove(row){
  const {mesh}=row,shader=mesh.shader;
  mesh.parent?.removeChild(mesh);
  if(!mesh.destroyed)mesh.destroy();
  shader?.destroy();
}
function tick(){
  const dt=Math.min(100,ticker.deltaMS)/1000;
  for(const {mesh,speed} of rendered.values())mesh.shader.uniforms.time+=dt*speed;
}
function release(){
  if(ticker)ticker.remove(tick);
  ticker=null;
  for(const row of rendered.values())remove(row);
  rendered.clear();
  if(layer&&!layer.destroyed){layer.parent?.removeChild(layer);layer.destroy();}
  layer=null;
  grain?.destroy(true);grain=null;
}
function sync(){
  if(!canvas.ready||!canvas.primary||!canvas.app?.ticker)return;
  const scene=canvas.scene,cell=canvas.dimensions.size,z=viewerHeight();
  const items=sources(scene).filter(s=>s.id!==preview?.id);
  if(preview&&game.user.isGM)items.push(preview);
  const keep=new Set();
  for(const s of items){
    const bounds=footprint(s,scene);
    if(!bounds||bounds.enabled===false||s.enabled===false||!atHeight(bounds,z))continue;
    if(s.mode==="point"&&!s.point)continue;
    const radial=s.mode==="point",r=radial?s.radius*cell:0;
    const [x,y]=s.point??[0,0];
    const points=bounds.points??(radial?[[x-r,y-r],[x+r,y-r],[x+r,y+r],[x-r,y+r]]:null);
    if(!points||points.length<3||points.length>65535)continue;
    keep.add(s.id);
    if(!layer){
      class RoomAtmosphere extends PIXI.Container{static PRIMARY_SORT_ORDER=650;}
      layer=new RoomAtmosphere();
      layer.eventMode="none";layer.interactiveChildren=false;
      canvas.primary.addChild(layer);
      ticker=canvas.app.ticker;ticker.add(tick);
    }
    const key=JSON.stringify([cell,points]);
    let row=rendered.get(s.id);
    if(row?.key!==key){
      if(row)remove(row);
      const mesh=makeMesh(s,points,cell);
      layer.addChild(mesh);
      row={key,mesh};rendered.set(s.id,row);
    }
    const u=row.mesh.shader.uniforms;
    u.center=radial?s.point:points[0];
    u.radius=radial?s.radius:0;
    u.kind=Object.keys(kinds).indexOf(s.kind);
    u.opacity=s.alpha/100;
    u.sizeFactor=(s.scale??100)/100;
    u.density=(s.density??100)/100;
    row.speed=s.speed;
    const color=parseInt(s.color.slice(1),16);
    u.tint.set([(color>>16)/255,((color>>8)&255)/255,(color&255)/255]);
  }
  if(!keep.size)return release();
  for(const [id,row] of rendered)if(!keep.has(id)){remove(row);rendered.delete(id);}
  if(layer.elevation!==z){layer.elevation=z;canvas.primary.sortDirty=true;}
}
function schedule(){
  if(frame!=null)return;
  frame=requestAnimationFrame(()=>{frame=null;sync();});
}
export function previewSource(source){
  preview=source;schedule();
}
for(const event of ["canvasReady","updateScene","controlToken","levelsUiChangeLevel","levelsPerspectiveChanged","closeLevelsUI","renderLevelsUI"])Hooks.on(event,schedule);
Hooks.on("updateToken",(_doc,change)=>{if("elevation" in change)schedule();});
for(const event of ["updateScene","createWall","deleteWall","updateWall"])Hooks.on(event,()=>{
  roomCache=null;schedule();
});
Hooks.on("canvasTearDown",()=>{
  roomCache=null;
  preview=null;
  if(frame!=null)cancelAnimationFrame(frame);
  frame=null;release();
});
