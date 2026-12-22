/** Coat colours and the shader that paints them. Everything is evaluated in the rest pose so patterns stay glued to the skin. */
import * as THREE from 'three';
import { EYE, HEAD } from './rig';

export interface Coat {
  name: string; swatch: string;
  body: string; shade: string; points: string; muzzle: string; hair: string; hairTip: string; hoof: string;
  /** how far black/dark points climb the legs (0 none … 1 to the knee and above) */
  pointsAmt: number; dapple: number; pinto: number; blaze: number;
  /** white sock height in metres: left fore, right fore, left hind, right hind */
  socks: [number, number, number, number];
}

export const COATS: Coat[] = [
  { name: 'Bay', swatch: '#7a3d1c', body: '#6d462f', shade: '#452b1d', points: '#14100e', muzzle: '#221815', hair: '#100d0c', hairTip: '#2a1c14', hoof: '#3b332c', pointsAmt: 1, dapple: 0.12, pinto: 0, blaze: 0.35, socks: [0, 0, 0.2, 0] },
  { name: 'Chestnut', swatch: '#9c4c1f', body: '#84533a', shade: '#583423', points: '#70402a', muzzle: '#5a3526', hair: '#7d4c33', hairTip: '#a07552', hoof: '#7d6a55', pointsAmt: 0.5, dapple: 0, pinto: 0, blaze: 1, socks: [0.3, 0, 0.36, 0.3] },
  { name: 'Black', swatch: '#1c1a1c', body: '#171518', shade: '#0c0b0d', points: '#0c0b0b', muzzle: '#171313', hair: '#0b0a0b', hairTip: '#1a1717', hoof: '#2b2725', pointsAmt: 1, dapple: 0, pinto: 0, blaze: 0.3, socks: [0, 0, 0, 0] },
  { name: 'Palomino', swatch: '#cf9a4e', body: '#b8976c', shade: '#8f7150', points: '#ad8a5e', muzzle: '#6d5243', hair: '#cbbb99', hairTip: '#ddd1b8', hoof: '#8b7862', pointsAmt: 0.3, dapple: 0.18, pinto: 0, blaze: 0.7, socks: [0.2, 0.22, 0.3, 0.3] },
  { name: 'Dapple grey', swatch: '#a2a3a6', body: '#9b9c9f', shade: '#5e6065', points: '#35363a', muzzle: '#37353a', hair: '#77787c', hairTip: '#c9c9ca', hoof: '#46403b', pointsAmt: 0.9, dapple: 1, pinto: 0, blaze: 0, socks: [0, 0, 0, 0] },
  { name: 'Pinto', swatch: 'linear-gradient(120deg,#6d3319 50%,#efe9df 50%)', body: '#644030', shade: '#46200f', points: '#5e2d17', muzzle: '#4b342b', hair: '#2a1710', hairTip: '#4b2b1c', hoof: '#8f7f6b', pointsAmt: 0.2, dapple: 0, pinto: 1, blaze: 1, socks: [0.42, 0.42, 0.46, 0.46] },
];

export const coatUniforms = {
  uBody: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uPoints: { value: new THREE.Color() },
  uMuzzle: { value: new THREE.Color() }, uHair: { value: new THREE.Color() }, uHairTip: { value: new THREE.Color() },
  uHoof: { value: new THREE.Color() }, uMix: { value: new THREE.Vector4() }, uSocks: { value: new THREE.Vector4() },
  uTime: { value: 0 }, uWind: { value: 0 }, uTwitch: { value: new THREE.Vector4(0, 0, 0, 0) },
};
type ColorKey = 'uBody' | 'uShade' | 'uPoints' | 'uMuzzle' | 'uHair' | 'uHairTip' | 'uHoof';

/** ease the uniforms towards a coat; k = 1 snaps */
export function applyCoat(c: Coat, k: number) {
  const pairs: [ColorKey, string][] = [['uBody', c.body], ['uShade', c.shade], ['uPoints', c.points], ['uMuzzle', c.muzzle], ['uHair', c.hair], ['uHairTip', c.hairTip], ['uHoof', c.hoof]];
  const t = new THREE.Color();
  for (const [key, hex] of pairs) coatUniforms[key].value.lerp(t.set(hex), k);
  coatUniforms.uMix.value.lerp(new THREE.Vector4(c.pointsAmt, c.dapple, c.pinto, c.blaze), k);
  coatUniforms.uSocks.value.lerp(new THREE.Vector4(...c.socks), k);
}

const f = (v: number) => v.toFixed(4);
const NOISE = /* glsl */ `
float h31(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){ vec3 i = floor(p), g = fract(p); g = g*g*(3.-2.*g);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),g.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),g.x),g.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),g.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),g.x),g.y),g.z); }
float fbm(vec3 p){ return vnoise(p)*.55 + vnoise(p*2.03+7.1)*.28 + vnoise(p*4.1+3.7)*.17; }
`;

const PAINT = /* glsl */ `
uniform vec3 uBody, uShade, uPoints, uMuzzle, uHair; uniform vec4 uMix, uSocks;
varying vec3 vBind; varying vec3 vBindN; varying float vAo; varying float vInner;
${NOISE}
vec3 headSpace(vec3 p){ vec2 r = p.xy - vec2(${f(HEAD.o[0])},${f(HEAD.o[1])}); vec2 d = vec2(${f(HEAD.d[0])},${f(HEAD.d[1])});
  return vec3(dot(r,d), dot(r, vec2(-d.y,d.x)), p.z); }
// distance between dapple centres: soft cellular rings
float dapples(vec3 p){ vec3 i = floor(p), g = fract(p); float m = 1.;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) for(int z=-1;z<=1;z++){ vec3 o = vec3(x,y,z);
    vec3 r = o + vec3(h31(i+o),h31(i+o+17.),h31(i+o+41.))*.8 - g; m = min(m, dot(r,r)); }
  return sqrt(m); }
float furLines(vec3 p, vec3 n){
  // hair lies back along the trunk and down the limbs, so stretch the noise along that direction
  float limb = smoothstep(.95,.75,p.y);
  vec3 q = mix(vec3(p.x*55.+p.y*45., p.y*420., p.z*420.), vec3(p.x*420., p.y*45., p.z*420.), limb);
  return vnoise(q)*.6 + vnoise(q*2.1+5.)*.4; }
vec3 coatColor(vec3 p, vec3 n, out float skin){
  vec3 h = headSpace(p); float onHead = smoothstep(-.02,.06,h.x) * step(.85,p.x) * step(1.35,p.y);
  float big = fbm(p*5.), mid = fbm(p*16.);
  float under = smoothstep(.25,-.75,n.y) * smoothstep(.8,.95,p.y);
  vec3 c = mix(uBody, uShade, clamp(.12 + .55*under + (big-.5)*.55, 0., 1.));
  c *= 1. + .16*smoothstep(.2,1.,n.y)*smoothstep(1.2,1.5,p.y);
  // dapples over barrel, quarters and shoulder
  float dz = smoothstep(.75,1.,p.y) * (1.-onHead) * smoothstep(.95,.6,p.x);
  float dp = smoothstep(.72,.22,dapples(p*vec3(17.,17.,15.) + (big-.5)*1.4));
  c = mix(c, mix(c*.72, c*1.32, dp), uMix.y*dz*.6);
  // dark points: legs, ear edges
  float leg = 1. - smoothstep(.42,.86, p.y + (mid-.5)*.12);
  c = mix(c, uPoints, leg*uMix.x*(1.-onHead));
  c = mix(c, uHair, smoothstep(-.80,-.835,p.x + (mid-.5)*.03)*smoothstep(.075,.045,abs(p.z))*smoothstep(1.26,1.3,p.y)); // haired dock
  // muzzle and the skin round the eye
  float mz = smoothstep(.42,.56, h.x + (mid-.5)*.05)*onHead;
  c = mix(c, uMuzzle, mz*.92);
  vec3 e = vec3(h.x-${f(EYE.s)}, (h.y-${f(EYE.u)})*1.25, 0.);
  float eye = smoothstep(.042,.02,length(e)) * onHead * smoothstep(.04,.06,abs(p.z));
  c = mix(c, uMuzzle*.55, eye*.7);
  // white markings
  float ragged = (fbm(p*vec3(34.))-.5);
  float w = 0.;
  float bw = uMix.w*(.034 - .014*smoothstep(.08,.4,h.x) + .012*smoothstep(.45,.58,h.x));
  float blaze = smoothstep(.004,-.004, abs(p.z) - bw + ragged*.022) * smoothstep(.1,.13,h.x+ragged*.04) * smoothstep(.02,.035,h.y) * onHead * step(.02,uMix.w);
  blaze *= mix(smoothstep(.235,.2,h.x+ragged*.05), 1., smoothstep(.36,.6,uMix.w));
  w = max(w, blaze);
  float sock = p.x > 0. ? (p.z < 0. ? uSocks.x : uSocks.y) : (p.z < 0. ? uSocks.z : uSocks.w);
  w = max(w, smoothstep(.006,-.006, p.y - sock + ragged*.05) * step(.04,sock) * (1.-onHead));
  float pt = fbm(vec3(p.x*2.6+1.7, p.y*1.7+.4, p.z*2.2+5.3)) + ragged*.05;
  w = max(w, smoothstep(.515,.53,pt)*uMix.z*(1.-onHead)*step(.3,p.y));
  vec3 white = vec3(.80,.77,.72)*(.93+.12*mid);
  skin = max(eye, smoothstep(.5,.6,h.x)*onHead);
  c = mix(c, white, w*(1.-.75*skin*step(.5,h.x)));
  // nostril, mouth and ear interiors
  float nos = smoothstep(.026,.012, length(vec2(h.x-.558,(h.y-.012)*1.6)))*onHead*step(.03,abs(p.z));
  c = mix(c, vec3(.018,.01,.009), nos*.85);
  float mouth = smoothstep(.006,.0015, abs(h.y+.035+.10*max(0.,h.x-.52)))*smoothstep(.47,.5,h.x)*onHead;
  c = mix(c, c*.25, mouth*.8);
  c = mix(c, uMuzzle*.8+vec3(.025,.016,.013), vInner*.75);
  return c; }
`;

const VERT_DECL = /* glsl */ `
attribute float ao; attribute float inner; varying vec3 vBind; varying vec3 vBindN; varying float vAo; varying float vInner;
uniform float uTime; uniform vec4 uTwitch;
`;

export function makeCoatMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0, sheen: 0.12, sheenRoughness: 0.45, sheenColor: new THREE.Color(0.55, 0.45, 0.38), specularIntensity: 0.55 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, coatUniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>' + VERT_DECL)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vBind = position; vBindN = normal; vAo = ao; vInner = inner;
        // skin twitch, the way a horse shivers off a fly
        float tw = uTwitch.w * exp(-dot(position-uTwitch.xyz, position-uTwitch.xyz)*55.);
        transformed += normal * tw * .006 * sin(uTime*70. + position.x*60.);
        // breathing
        transformed.z += normal.z * .006 * sin(uTime*1.5) * smoothstep(.45,.0,abs(position.x-.0)) * smoothstep(.85,1.1,position.y);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>' + PAINT)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float skinAmt; float fl = furLines(vBind, vBindN);
        float px = length(fwidth(vBind)); float furK = clamp(.0032/max(px,1e-5) - .6, 0., 1.);
        diffuseColor.rgb = coatColor(vBind, normalize(vBindN), skinAmt);
        diffuseColor.rgb *= mix(1., .8 + .4*fl, furK*(1.-.7*skinAmt));
        diffuseColor.rgb *= mix(.5, 1., vAo);`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor + (fl-.5)*.22*furK, .55, skinAmt);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        { // short-hair relief from the screen-space slope of the fur pattern
          float hgt = fl * .00042 * furK * (1.-.6*skinAmt);
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
          vec3 g = sign(det)*(dFdx(hgt)*r1 + dFdy(hgt)*r2);
          normal = normalize(abs(det)*normal - g); }`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= vAo*vAo; reflectedLight.directSpecular *= mix(.3,1.,vAo);`);
  };
  return m;
}

export function makeHairMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.42, side: THREE.DoubleSide, specularIntensity: 0.6, alphaToCoverage: true,
    // coverage comes from alpha, but the canvas itself must stay opaque
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, coatUniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        attribute vec4 lock; varying vec4 vLock; varying float vZ; uniform float uTime, uWind;`)
      // lock: x across, y along, z tone, w seed
      .replace('#include <skinning_vertex>', /* glsl */ `#include <skinning_vertex>
        { float a = lock.y*lock.y; float ph = lock.w*6.28 + position.x*5.;
          float w = .25 + uWind;
          transformed += a * w * vec3(-.05*uWind + .012*sin(uTime*(2.1+3.*uWind)+ph), .018*uWind*(1.+sin(uTime*7.+ph*1.7)), .014*sin(uTime*(1.7+4.*uWind)+ph*1.3)); }
        vLock = lock; vZ = position.y;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vLock; varying float vZ; uniform vec3 uHair, uHairTip;' + NOISE)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float strand = vnoise(vec3(vLock.x*7. + vLock.w*91., vLock.y*3., vLock.w*37.));
        // split the lock into finer strands towards its tip
        float cut = smoothstep(.45,1.,vLock.y)*.62;
        diffuseColor.a = clamp((strand - cut)/max(fwidth(strand),.02) + .5, 0., 1.) * smoothstep(1.02,.8,abs(vLock.x)*smoothstep(0.,.3,1.-vLock.y+.1));
        if (diffuseColor.a < .05) discard;
        diffuseColor.rgb = mix(uHair, uHairTip, clamp(vLock.y*.55 + (vLock.z-.5)*.75, 0., 1.));
        diffuseColor.rgb *= (.55 + .7*strand) * mix(.55, 1., smoothstep(0.,.25,vLock.y));`)
      // hair has no back side: always light it by its outward direction
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  return m;
}

export function makeHoofMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.48, clearcoat: 0.15, clearcoatRoughness: 0.5 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, coatUniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind; uniform vec3 uHoof;' + NOISE)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float rings = vnoise(vec3(vBind.y*190. + vnoise(vBind*30.)*1.5, 1., 1.));
        float grain = vnoise(vec3(vBind.x*260., vBind.y*22., vBind.z*260.));
        diffuseColor.rgb = uHoof * (.62 + .3*rings + .3*grain) * mix(.6, 1., smoothstep(0.,.03,vBind.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, uHoof*1.35, smoothstep(.082,.098,vBind.y)*.6);`);
  };
  return m;
}
