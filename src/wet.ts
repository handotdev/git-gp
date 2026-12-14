// Reflection of visible light sources in damp road paint. Alpha in the
// linear MSAA attachment carries a material mask from the asphalt shader.
// March at half resolution and use perspective-correct reciprocal depth
// along the projected segment. No previous frame means a camera cut or
// a scrubbed replay needs no warm-up and cannot leave a ghost image.
export const reflectionPass = `
uniform sampler2D frame,depth;
uniform vec4 lensInfo;
uniform vec2 pixel;
uniform vec3 normalHint;
varying vec2 p;
float rangeAt(vec2 uv){return lensInfo.z/(1.+texture2D(depth,uv).r*lensInfo.w);}
vec3 viewPoint(vec2 uv){return vec3((uv*2.-1.)*lensInfo.xy,-1.)*rangeAt(uv);}
float edge(vec2 uv){return max(abs(uv.x-.5),abs(uv.y-.5));}
void main(){
  gl_FragColor=vec4(0.);
  vec2 uv=(floor(p/pixel)+.5)*pixel;
  float mask=texture2D(frame,uv).a;
  if(mask>.58)return;
  vec3 start=viewPoint(uv);
  if(-start.z>83.)return;
  vec2 dx=vec2(2.*pixel.x,0.),dy=vec2(0.,2.*pixel.y);
  vec3 u=viewPoint(uv+dx)-viewPoint(uv-dx);
  vec3 v=viewPoint(uv+dy)-viewPoint(uv-dy);
  vec3 n=normalize(cross(u,v));
  float trust=smoothstep(.946,.995,dot(normalHint,n));
  n=normalize(mix(normalHint,n,trust*.87));
  float salt=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
  vec3 d=normalize(start);
  float facing=-dot(n,d);
  if(facing<.02||facing>.91)return;
  vec3 r=reflect(d,n);
  // A narrow distribution of microfacets gives a broken, elongated
  // footprint to each window. Stagger the step locations independently.
  float grit=fract(salt*27.11);
  r.xy+=vec2((grit-.5)*.008,(salt-.5)*.064);
  vec3 end=start+r*69.;
  if(end.z>-.25)end=start+r*((-.25-start.z)/r.z);
  vec2 farUV=end.xy/(-2.*end.z*lensInfo.xy)+.5;
  float a=-1./start.z,b=-1./end.z;
  float prev=0.;
  for(int i=0;i<23;i++){
    float f=(float(i)+.25+.74*grit)/23.;
    vec2 at=mix(uv,farUV,f);
    if(edge(at)>.498)break;
    float z=1./mix(a,b,f);
    float diff=z-rangeAt(at);
    if(diff>max(.056,.003*z)){
      float lo=prev,hi=f;
      for(int j=0;j<4;j++){
        float mid=(lo+hi)*.5;
        float h=rangeAt(mix(uv,farUV,mid));
        if(h<1./mix(a,b,mid))hi=mid;else lo=mid;
      }
      vec2 hit=mix(uv,farUV,hi);
      float dz=1./mix(a,b,hi)-rangeAt(hit);
      if(dz<4.+z*.06){
        vec4 scene=texture2D(frame,hit);
        float fade=(1.-smoothstep(.422,.5,edge(hit)))*(1.-smoothstep(48.,83.,-start.z));
        float fresnel=.22+.45*pow(1.-facing,4.);
        vec3 glow=max(scene.rgb-.021,vec3(0.))*fade*fresnel*smoothstep(.25,.98,scene.a);
        gl_FragColor=vec4(glow,1.);
        break;
      }
    }
    prev=f;
  }
}`

export const resolveWet = `
uniform sampler2D wet;
vec3 glancing(vec2 uv){
  vec3 light=texture2D(wet,uv).rgb;
  for(int i=1;i<=4;i++){
    vec2 dir=pixel*vec2(1.23*sin(2.4*float(i)),2.25*float(i));
    light+=texture2D(wet,uv+dir).rgb+texture2D(wet,uv-dir).rgb;
  }
  return light/9.;
}`
