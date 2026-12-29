const EPS = 1e-7;
const cross = (x,y,u,v) => x*v-y*u;
const round = v => Math.round(v*1000)/1000;
const coord = (x,y) => [round(x),round(y)];
const between = n => n >= -EPS && n <= 1+EPS;
const limit = (n, fallback) => n == null || n === "" || !Number.isFinite(Number(n)) ? fallback : Number(n);

export const atHeight = (zone,z) => z >= limit(zone.bottom,-Infinity) && z < limit(zone.top,Infinity);
export function wallRange(wall) {
  const h = wall.flags?.["wall-height"], levels = wall.flags?.levels;
  return {bottom:limit(h?.bottom ?? levels?.rangeBottom,null),top:limit(h?.top ?? levels?.rangeTop,null)};
}
// Levels 4 saves [bottom, top, name] as strings and may list floors
// from the roof down. Identical height bands share one set of walls.
export function sceneFloors(scene){
  const rows=scene?.flags?.levels?.sceneLevels;
  if(!Array.isArray(rows))return [];
  const bands=new Map();
  for(const row of rows){
    if(!Array.isArray(row))continue;
    const bottom=limit(row[0],null),top=limit(row[1],null);
    if(bottom==null||top==null||top<=bottom)continue;
    const key=bottom+":"+top;
    if(!bands.has(key))bands.set(key,{bottom,top,name:String(row[2]??"")});
  }
  return [...bands.values()].sort((a,b)=>a.bottom-b.bottom||b.top-a.top);
}
function uiFloor(scene,floors){
  const ui=globalThis.CONFIG?.Levels?.UI;
  if(!ui?.rangeEnabled||globalThis.canvas?.scene!==scene)return;
  return floors.find(f=>f.bottom===limit(ui.range?.[0],null)&&f.top===limit(ui.range?.[1],null));
}
export function floorAt(scene,z,floors=sceneFloors(scene)){
  const selected=uiFloor(scene,floors);
  if(selected&&atHeight(selected,z))return selected;
  return floors.find(f=>atHeight(f,z));
}
export function viewerHeight() {
  const levels = globalThis.CONFIG?.Levels;
  const token = canvas.tokens?.controlled?.[0];
  const selected=uiFloor(canvas.scene,sceneFloors(canvas.scene));
  if(selected&&game.user.isGM&&canvas.drawings?.active)return selected.bottom;
  return limit(token?.document?.elevation ??
    (selected?.bottom ?? levels?.currentToken?.document?.elevation) ??
    (!game.user.isGM ? canvas.tokens?.placeables?.find(t=>t.isVisible && t.actor?.isOwner)?.document?.elevation : null),
    limit(canvas.scene?.flags?.levels?.backgroundElevation,0));
}
export function zones(scene) {
  const rows = scene?.flags?.["pf1e-ru-improvements"]?.weatherZones;
  return Array.isArray(rows) ? rows.filter(r=>r?.points?.length>=3) : [];
}
export function inside(points,x,y) {
  let yes=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const [a,b]=points[i], [c,d]=points[j];
    if ((b>y)!==(d>y) && x<(c-a)*(y-b)/(d-b)+a) yes=!yes;
  }
  return yes;
}
export function area(points){
  return points.reduce((s,p,i)=>s+cross(...p,...points[(i+1)%points.length]),0)/2;
}

function edge([x,y],[u,v]) {
  return {x,y,dx:u-x,dy:v-y,minX:Math.min(x,u),maxX:Math.max(x,u),
    minY:Math.min(y,v),maxY:Math.max(y,v),cuts:[0,1]};
}
function cut(a,b){
  const x=b.x-a.x,y=b.y-a.y,det=cross(a.dx,a.dy,b.dx,b.dy);
  if(Math.abs(det)>EPS){
    const t=cross(x,y,b.dx,b.dy)/det,u=cross(x,y,a.dx,a.dy)/det;
    if(!between(t)||!between(u))return false;
    a.cuts.push(t);b.cuts.push(u);return true;
  }
  if(Math.abs(cross(x,y,a.dx,a.dy))>EPS)return false;
  let hit=false;
  for(const [v,w] of [[a,b],[b,a]])for(const i of [0,1]){
    const t=v.dx?(w.x+i*w.dx-v.x)/v.dx:(w.y+i*w.dy-v.y)/v.dy;
    if(between(t)){v.cuts.push(t);hit=true;}
  }
  return hit;
}
export function validPolygon(points){
  if(points.length<3||Math.abs(area(points))<1||new Set(points.map(String)).size!==points.length)return false;
  const sides=points.map((p,i)=>edge(p,points[(i+1)%points.length]));
  for(let i=0;i<sides.length;i++)for(let j=i+2;j<sides.length;j++){
    if(i===0&&j===sides.length-1)continue;
    if(cut(sides[i],sides[j]))return false;
  }
  return true;
}
export function signature(points){
  const corners=points.filter(([x,y],i)=>{
    const [a,b]=points[(i+points.length-1)%points.length], [c,d]=points[(i+1)%points.length];
    return Math.abs(cross(x-a,y-b,c-x,d-y))>EPS;
  });
  return corners.map(String).sort().join(";");
}

// A wall or lintel may start slightly above the floor. Use the actual
// vertical overlap, excluding walls which only touch the adjacent storey.
export function roomsAt(scene,z,floor=floorAt(scene,z)){
  if(!floor)return rooms(scene.walls,z,joinTolerance(scene));
  const walls=[];
  for(const wall of scene.walls){
    const {bottom,top}=wallRange(wall);
    if(Math.max(bottom??-Infinity,floor.bottom)<Math.min(top??Infinity,floor.top))
      walls.push({c:wall.c});
  }
  return rooms(walls,floor.bottom,joinTolerance(scene));
}

// Split crossings, T junctions and collinear walls first. Traverse each
// directed edge once, always taking the next clockwise turn at its endpoint.
export function rooms(walls,z,tolerance=0,outer=null){
  const lines=[];
  for(const wall of walls){
    if(!wall.c||!atHeight(wallRange(wall),z))continue;
    const [x,y,u,v]=wall.c;
    if(x===u&&y===v)continue;
    lines.push(edge([x,y],[u,v]));
  }
  // Wall endpoints can miss a sloped wall by several map pixels. Join only
  // dangling ends, without moving or extending the actual Foundry documents.
  if(tolerance>0){
    const tips=new Map();
    for(const l of lines)for(const t of [0,1]){
      const p=[l.x+t*l.dx,l.y+t*l.dy],k=String(p);
      tips.set(k,tips.has(k)?null:{p,l});
    }
    const links=[];
    for(const tip of tips.values()){
      if(!tip)continue;
      const {p,l}=tip;
      let best=tolerance,hit;
      for(const b of lines){
        if(l===b||p[0]<b.minX-best||p[0]>b.maxX+best||p[1]<b.minY-best||p[1]>b.maxY+best)continue;
        const q=project(p,[b.x,b.y],[b.x+b.dx,b.y+b.dy]);
        const d=Math.hypot(p[0]-q[0],p[1]-q[1]);
        if(d<=best){best=d;hit=q;}
      }
      if(hit&&best>EPS)links.push(edge(p,hit));
    }
    lines.push(...links);
  }
  lines.sort((a,b)=>a.minX-b.minX);
  const graph=new Map();
  function connect(p,q){
    const key=String(p);
    if(!graph.has(key))graph.set(key,{p,links:new Map()});
    graph.get(key).links.set(String(q),Math.atan2(q[1]-p[1],q[0]-p[0]));
  }
  for(const [i,line] of lines.entries()){
    for(let j=i+1;j<lines.length&&lines[j].minX<=line.maxX;j++){
      const b=lines[j];
      if(b.maxY>=line.minY&&b.minY<=line.maxY)cut(line,b);
    }
    let prev;
    for(const t of line.cuts.sort((a,b)=>a-b)){
      const p=coord(line.x+line.dx*t,line.y+line.dy*t);
      if(prev&&String(prev)!==String(p)){connect(prev,p);connect(p,prev);}
      prev=p;
    }
  }
  for(const v of graph.values()){
    const keys=[...v.links.keys()].sort((a,b)=>v.links.get(a)-v.links.get(b));
    v.turn=new Map(keys.map((k,i)=>[k,keys[(i+keys.length-1)%keys.length]]));
  }
  const found=[],seen=new Set();
  for(const [key,v] of graph)for(const next of v.links.keys()){
    let a=key,b=next;
    const path=[],positions=new Map();
    while(!seen.has(a+"|"+b)){
      seen.add(a+"|"+b);
      if(positions.has(a)){
        while(path.at(-1)!==a)positions.delete(path.pop());
      }else{positions.set(a,path.length);path.push(a);}
      [a,b]=[b,graph.get(b).turn.get(a)];
    }
    const poly=path.map(k=>graph.get(k).p);
    if(poly.length>=3&&area(poly)>1)found.push(poly);
    else if(outer&&poly.length>=3&&area(poly)<-1)outer.push(poly.reverse());
  }
  return found.sort((a,b)=>area(a)-area(b));
}
function project([x,y],[a,b],[c,d]){
  const dx=c-a,dy=d-b;
  const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
  return [a+t*dx,b+t*dy];
}
const perimeter=points=>points.map((a,i)=>[a,points[(i+1)%points.length]]);
const edges=lines=>lines.map(([p,q])=>({c:[...p,...q]}));
export function joinTolerance(scene){
  return Math.max(3,Math.min(32,(scene.grid?.size||globalThis.canvas?.dimensions?.size||100)*0.14));
}
export function attachPoint(zone,p,tolerance){
  let nearest=null;
  for(const [a,b] of [...perimeter(zone.points),...(zone.dividers??[])]){
    const q=project(p,a,b),d=Math.hypot(q[0]-p[0],q[1]-p[1]);
    if(d<=tolerance){nearest=q;tolerance=d;}
  }
  return nearest;
}
export function sections(zone){
  return rooms(edges([...perimeter(zone.points),...(zone.dividers??[])]),0,0.01);
}

// Split repeated interior edges out of a traced polygon. A genuine bow-tie
// has no single simple outline, so it must not be silently filled in.
export function normalizeZone(input){
  const pts=input.filter((p,i)=>!i||String(p)!==String(input[i-1]));
  if(pts.length>1&&String(pts[0])===String(pts.at(-1)))pts.pop();
  if(validPolygon(pts))return {points:pts,dividers:[]};
  if(pts.length<3)return null;
  const outlines=[],faces=rooms(edges(perimeter(pts)),0,0,outlines);
  const sum=faces.reduce((s,p)=>s+area(p),0);
  const shell=outlines.find(p=>validPolygon(p)&&Math.abs(area(p)-sum)<Math.max(1,sum*0.0001));
  if(!shell||!faces.length)return null;
  const seen=new Set(),dividers=[];
  for(const face of faces)for(const side of perimeter(face)){
    const key=side.map(String).sort().join("|");
    if(seen.has(key))dividers.push(side);
    else seen.add(key);
  }
  return {points:shell,dividers};
}

// Intersect the clicked room with the shelter without modifying its roof.
// The anchor selects one face even when the intersection is disconnected.
export function roomAt(scene,p,z,strict=false,detected=null,region=null){
  const zone=region??zones(scene).filter(r=>r.enabled!==false&&atHeight(r,z)&&inside(r.points,...p))
    .sort((a,b)=>Math.abs(area(a.points))-Math.abs(area(b.points)))[0];
  const walls=detected??roomsAt(scene,z);
  const room=walls.find(r=>inside(r,...p));
  if(!zone)return room?{points:room}:null;
  const lines=[...perimeter(zone.points),...(zone.dividers??[])];
  if(room)lines.push(...perimeter(room));
  const face=rooms(edges(lines),0,0.01).find(r=>inside(r,...p));
  if(face&&Math.abs(area(face))<Math.abs(area(zone.points))-1)return {points:face,zone:zone.id};
  if(strict&&!room&&!zone.dividers?.length)return null;
  return {zone:zone.id,points:null};
}
