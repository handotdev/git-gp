import * as T from 'three'
import type { Course } from './course.ts'
// The city already is a regular acceleration grid. One float texel pair
// describes the occupied box of each day. A reflected ray can visit the
// next six blocks without a capture camera or per-building cube maps.
export function district(t: Course) {
  const bins = new Float32Array(53 * 14 * 4)
  for (const { x, z, dx, dz, d, h, kind } of t.towers) {
    const n = (d.w + 53 * d.r) * 4
    bins.set([x, z, dx, dz], n)
    bins.set([h, d.level, kind, d.id], n + 53 * 7 * 4)
  }
  const map = new T.DataTexture(bins, 53, 14, T.RGBAFormat, T.FloatType)
  map.needsUpdate = true
  return map
}
export const traceDistrict = `
uniform sampler2D calendarGrid;
vec3 adjacent(vec3 wp,vec3 ray,vec3 sky,bool current){
  vec2 g=wp.xz/88.+vec2(26.5,3.5);
  vec2 signV=step(vec2(0.),ray.xz)*2.-1.;
  vec2 inv=1./max(abs(ray.xz),vec2(.0001));
  vec2 signedInv=inv*signV;
  vec2 farEdge=88.*inv;
  vec2 next=(.5+(.5-fract(g))*signV)*farEdge;
  ivec2 cell=ivec2(floor(g));
  vec3 env=sky;
  for(int j=0;j<6;j++){
    if(current&&j==0){
      // A car shares a week with the tower on its own side of the road.
    }else if(next.x<next.y){
      cell.x+=int(signV.x);next.x+=farEdge.x;
    }else{
      cell.y+=int(signV.y);next.y+=farEdge.y;
    }
    if(cell.x<0||cell.x>=53||cell.y<0||cell.y>=7)break;
    vec4 box=texelFetch(calendarGrid,cell,0);
    if(box.z<.01)continue;
    vec2 dt=(box.xy-wp.xz)*signedInv;
    vec2 nearT=dt-box.zw*inv,farT=dt+box.zw*inv;
    float first=max(nearT.x,nearT.y),last=min(farT.x,farT.y);
    if(last<first||first<.1)continue;
    vec4 props=texelFetch(calendarGrid,cell+ivec2(0,7),0);
    float y=wp.y+first*ray.y;
    if(y<.65||y>props.x)continue;
    vec2 hit=wp.xz+ray.xz*first-box.xy;
    float elevation=y/props.x;
    float along=nearT.x>nearT.y?hit.y:hit.x;
    float face=nearT.x>nearT.y?-signV.x:-signV.y;
    float sunlit=step(0.,face);
    vec3 hull=mix(vec3(.046,.164,.149),vec3(.42,.83,.508),sat(.16+elevation*.87+sunlit*.31-props.y*.094));
    float floors=fract(y/(3.38+props.z*.16));
    float panel=fract(along*.415+props.w);
    hull*=.79+.23*smoothstep(.035,.36,floors)+.105*smoothstep(.187,.32,panel);
    hull+=vec3(.24,.21,.104)*smoothstep(.955,.97,fract(sin(floor(y*.26)*49.13+floor(along*.415)*35.11)*7115.4));
    hull+=vec3(.28,.43,.21)*smoothstep(.974,.988,elevation);
    hull=mix(hull,vec3(.77,.83,.66),.49*smoothstep(57.,376.,first));
    // The crossing interval gives a soft tangency as a reflected corner
    // grazes a window. It remains stable when a ray changes grid cells.
    env=mix(env,hull,smoothstep(0.,3.3,last-first)*smoothstep(0.,1.5,props.x-y));
    break;
  }
  return env;
}
`
