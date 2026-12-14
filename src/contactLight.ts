// Half-resolution ambient obscurance. All distances are measured in metres
// in view space. Sample the resolved depth after the car and track, so
// cliff edges, kerbs, tyres and suspension share one contact model.
export const obscurance = `
varying vec2 p;
uniform vec2 pixel;
uniform vec4 lensInfo;
uniform sampler2D depth;
vec3 surface(vec2 uv){
  float z=lensInfo.z/(1.+texture2D(depth,uv).r*lensInfo.w);
  return vec3((uv*2.-1.)*lensInfo.xy,-1.)*z;
}
float hem(vec3 dir,vec3 N,float r2){
  float l2=max(dot(dir,dir),.000001);
  float w=max(0.,1.-l2/r2);
  return w*w*max(0.,dot(N,dir)*inversesqrt(l2)-.071);
}
void main(){
  vec2 q=(floor(p/pixel)+.5)*pixel;
  vec3 center=surface(q);
  float dist=-center.z;
  if(dist>330.){
    gl_FragColor=vec4(0.,1.,0.,1.);
    return;
  }
  // Choose the shorter neighbour on both axes to reject silhouettes.
  vec3 a=surface(q+vec2(pixel.x,0.))-center;
  vec3 b=center-surface(q-vec2(pixel.x,0.));
  vec3 c=surface(q+vec2(0.,pixel.y))-center;
  vec3 d=center-surface(q-vec2(0.,pixel.y));
  vec3 N=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d));
  float r=clamp(dist*.126,.34,9.);
  // Interleaved spiral with opposite pairs. The pattern stays stationary
  // on a paused replay. Reject far geometry to avoid dark outlines.
  vec2 extent=.45*r/(dist*lensInfo.xy);
  float phi=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))*2.77;
  float sum=0.;
  for(int k=0;k<8;k++){
    float s=(.25+float(k))*.125;
    float theta=phi+float(k)*1.94161;
    vec2 duv=vec2(cos(theta),sin(theta))*extent*(.044+.89*s*s);
    sum+=hem(surface(q+duv)-center,N,r*r)+hem(surface(q-duv)-center,N,r*r);
  }
  float value=sum*.147*(1.-smoothstep(93.,325.,dist));
  float l=log2(1.+dist)*.115;
  gl_FragColor=vec4(min(value,.67),floor(l*255.)/255.,fract(l*255.),1.);
}
`

export const resolveContact = `
uniform sampler2D shade;
uniform vec4 lensInfo;
uniform vec2 halfPixel;
float contactLight(float z){
  float d=lensInfo.z/(1.+z*lensInfo.w);
  if(d>325.)return 0.;
  float target=log2(1.+d)*.115;
  vec2 q=p/halfPixel-.5;
  vec2 f=fract(q);
  float weight=.09,result=0.;
  // Four bilinear taps weighted by the stored depth. Don't let the dark
  // paint under the sidepods bleed across a moving silhouette.
  for(int j=0;j<4;j++){
    vec2 offset=vec2(mod(float(j),2.),j>1?1.:0.);
    vec3 packV=texture2D(shade,(floor(q)+offset+.5)*halfPixel).rgb;
    float delta=abs(packV.g+packV.b/255.-target);
    vec2 b=1.-abs(f-offset);
    float w=(.29+b.x*b.y)/(1.+40500.*delta*delta);
    result+=packV.r*w;
    weight+=w;
  }
  return result/weight;
}
`
