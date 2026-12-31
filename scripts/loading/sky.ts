/** A planet seen from orbit, half in the dark, with air, clouds and city lights, before a nebula. */
export type Sky = Record<string, number | number[]>;

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float; precision highp int; out vec4 o; uniform vec2 size; uniform vec3 land, land2, sea, cloud, air, neb1, neb2, city, sun; uniform vec4 ball; uniform float seed, cities, clouds, wet, exact;
float h(vec3 p){ if(exact>.5){ uvec3 u=floatBitsToUint(p+vec3(seed*3.,seed*5.,seed*7.)+.5); u=u*1664525u+1013904223u; u.x+=u.y*u.z; u.y+=u.z*u.x; u.z+=u.x*u.y; u^=u>>16u; u.x+=u.y*u.z; u.y+=u.z*u.x; u.z+=u.x*u.y; return float(u.x>>8u)/16777216.; } p=fract(p*.1031+seed*.013); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float n(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
const mat3 R=mat3(.0,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
float fb(vec3 p,int k){ float a=.5,s=0.; for(int i=0;i<k;i++){ s+=a*n(p); p=R*p*2.03+1.7; a*=.52; } return s; }
float ground(vec3 p){ vec3 w=vec3(fb(p*1.6,5),fb(p*1.6+9.,5),fb(p*1.6+21.,5)); return fb(p*2.2+w*1.5,10); }
void main(){ vec2 uv=(gl_FragCoord.xy-size*.5)/size.y; vec3 rd=normalize(vec3(uv,-1.866)); vec3 L=normalize(sun);
  // sky
  vec3 col=vec3(.004,.007,.016); vec3 q=vec3(uv*1.5,seed); float w=fb(q*1.3,5); float a=fb(q*1.6+w*2.2,8), b=fb(q*1.2-w*1.8+13.,8);
  col+=neb1*pow(smoothstep(.36,.82,a),1.6)*(.35+.9*smoothstep(.3,.7,fb(q*4.+w*3.,6)))+neb2*pow(smoothstep(.38,.85,b),1.8);
  for(float k=0.;k<3.;k++){ vec2 g=uv*(38.+k*46.); vec2 id=floor(g); float r=h(vec3(id,k+3.)); if(r>.90){ vec2 c=id+.5+(vec2(h(vec3(id,k+5.)),h(vec3(id,k+7.)))-.5)*.8; float d=length(g-c); float m=pow(h(vec3(id,k+9.)),9.); float px=(38.+k*46.)/size.y; col+=mix(vec3(.75,.85,1.),vec3(1.,.88,.7),h(vec3(id,k+11.)))*(.10+m*1.5)*(smoothstep(px*(1.+m*1.5),0.,d)+m*.10*exp(-d*9.)); } }
  // planet
  vec3 C=ball.xyz; float rad=ball.w; float tb=dot(C,rd); float d2=dot(C,C)-tb*tb; float d=sqrt(max(d2,0.)); float edge=(d-rad)/rad;
  vec3 near=normalize(rd*tb-C); float lit=smoothstep(-.35,.55,dot(near,L));
  if(edge<0.){ float t=tb-sqrt(rad*rad-d2); vec3 N=normalize(rd*t-C); vec3 p=N*3.2+seed;
    float e=.0022; float g=ground(p); vec3 T=normalize(cross(N,vec3(.13,1,.21))), B=cross(N,T); vec3 bump=N-(T*(ground(p+T*e)-g)+B*(ground(p+B*e)-g))/e*.10; float water=smoothstep(.50,.485,g)*wet;
    vec3 M=normalize(mix(bump,N,water)); float mu=dot(N,L); float day=smoothstep(-.06,.32,mu); float dif=max(dot(M,L),0.);
    vec3 s=mix(mix(land,land2,smoothstep(.42,.66,g+fb(p*9.,5)*.22-.1)),sea,water)*(.72+.56*fb(p*14.,5));
    vec3 V=-rd, H=normalize(L+V); vec3 c=s*dif*1.25+water*vec3(1.,.9,.75)*pow(max(dot(N,H),0.),90.)*.9;
    vec3 cw=vec3(fb(p*2.+4.,5),fb(p*2.+31.,5),0.); float cl=smoothstep(.50,.78,fb(p*2.6+cw*2.4,9))*clouds; float sh=smoothstep(.50,.78,fb((p+L*.03)*2.6+cw*2.4,6))*clouds;
    c*=1.-sh*.45*day; c=mix(c,cloud*(max(mu,0.)*.8+.02),cl*.92);
    float web=smoothstep(.44,.66,fb(p*5.,6)); float grid=(pow(n(p*170.),6.)*5.+pow(1.-abs(n(p*46.)*2.-1.),14.)*n(p*210.)*1.6+.10)*web*web; c+=city*grid*cities*(1.-day)*(1.-cl*.85);
    float fres=pow(1.-max(dot(N,V),0.),3.2); vec3 warm=mix(vec3(1.,.42,.16),air,smoothstep(-.02,.30,mu)); c+=warm*fres*smoothstep(-.22,.35,mu)*1.25+air*.05*smoothstep(-.1,.5,mu); 
    col=mix(col,c,smoothstep(0.,-.0012,edge)); }
  if(edge>-.0012){ col+=air*(exp(-max(edge,0.)*170.)*1.15+exp(-max(edge,0.)*34.)*.28)*lit*smoothstep(-.0012,.0,edge); }
  col=col*(2.51*col+.03)/(col*(2.43*col+.59)+.14); col=pow(clamp(col,0.,1.),vec3(1./2.2)); col+=(h(vec3(gl_FragCoord.xy,1.))-.5)/160.; o=vec4(col,1.); }`;

/** Drawn in small pieces. In one piece it takes so long that the graphics card gives up on it. */
const PIECES = 24;
const AT_ONCE = 4;

export function drawSky(canvas: HTMLCanvasElement, sky: Sky) {
  const { width, height } = canvas;
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true })!;
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'The graphics card is gone.');
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const at = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform2f(at('size'), width, height);
  for (const [name, value] of Object.entries(sky)) {
    if (typeof value === 'number') gl.uniform1f(at(name), value);
    else if (value.length === 4) gl.uniform4fv(at(name), value);
    else gl.uniform3fv(at(name), value);
  }
  gl.enable(gl.SCISSOR_TEST);
  return new Promise<void>((done) => {
    let piece = 0;
    const next = () => {
      for (let i = 0; i < AT_ONCE && piece < PIECES ** 2; i++, piece++) {
        const [x, y] = [piece % PIECES, Math.floor(piece / PIECES)];
        const [w, h] = [width / PIECES, height / PIECES];
        gl.scissor(Math.floor(x * w), Math.floor(y * h), Math.ceil(w) + 1, Math.ceil(h) + 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      // Reading something back waits until it has really been drawn.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      if (piece < PIECES ** 2) requestAnimationFrame(next);
      else done();
    };
    next();
  });
}
