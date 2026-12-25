// The last steps of every picture: contact shadows, glow, motion blur, the lens, colour and film grain.

import * as THREE from 'three';
import { NOISE } from './ink.ts';
import type { Quality } from './quality.ts';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }';
const pass = (uniforms: Record<string, { value: unknown }>, fragmentShader: string) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });

/** What the fight does to the lens this frame; the game sets these. */
export interface Lens {
  /** 0..1: how much of what's behind the fighters is painted over, and how far away "behind" starts. */
  paint: number; paintAt: number;
  /** Where the paint bursts from, on the screen (0 to 1 each way). */
  burst: THREE.Vector2;
  /** 0..1: fighters lifted out of the yard behind them: they're brighter and richer, it's darker. */
  pop: number;
  /** The yard goes dark and quiet, so all there is to look at is the one in front of you. */
  hush: number;
  /** Huge letters behind the fighters (`sign.ts`), and how big: 0 for none, 1 as tall as the picture. Only shown on paint. */
  sign: THREE.Texture | null; signSize: number;
  /** What's over the floor: where, and how dark a shadow it throws on the paint (x, z, 0 to 1). */
  under: THREE.Vector3[];
  /** Where the middle of them is across the screen, 0 to 1. */
  signAt: THREE.Vector2;
  /** 0..1: the fighters turned to ink on paper. */
  ink: number;
  /** 0..1: speed lines closing in from the edges. */
  lines: number;
  /** The paint: main, second, dark. As seen on the screen, not as light. */
  ca: THREE.Color; cb: THREE.Color; cd: THREE.Color;
  /** 0..1: how hard the picture was just shaken (colour splitting, blur from the middle). */
  shock: number;
  /** 0..1: how hurt you are (red edges, colour draining). */
  hurt: number;
  /** 0..1: a super or a finish (darker edges, cold colours). */
  drama: number;
  /** 0..1 white flash. */
  flash: number;
  /** 0..1 black (cuts and fades). */
  black: number;
  /** Tint of the flash. */
  tint: THREE.Color;
  blur: number;
  /** 0 or 1: blurs the far background, for close-ups. */
  focus: number;
  /** Metres the focus sits at. */
  focusAt: number;
}

export class Post {
  readonly lens: Lens = { paint: 0, paintAt: 3, burst: new THREE.Vector2(0.5, 0.5), sign: null, signSize: 0, under: Array.from({ length: 6 }, () => new THREE.Vector3()), signAt: new THREE.Vector2(0.5, 0.575), pop: 0, hush: 0, ink: 0, lines: 0, ca: new THREE.Color(1, 0, 0), cb: new THREE.Color(1, 1, 0), cd: new THREE.Color(0, 0, 0), shock: 0, hurt: 0, drama: 0, flash: 0, black: 0, tint: new THREE.Color(1, 1, 1), blur: 1, focus: 0, focusAt: 2 };
  private rt!: THREE.WebGLRenderTarget;
  private ao!: THREE.WebGLRenderTarget;
  private aoB!: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private quad: THREE.Mesh;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private scene = new THREE.Scene();
  private w = 0;
  private h = 0;
  private prevVP = new THREE.Matrix4();
  private hasPrev = false;
  private down = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } }, `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;
    vec3 s( vec2 o ) { vec3 c = min( texture2D( t, vUv + o * px ).rgb, vec3( 40. ) ); return first > .5 ? c / ( 1. + max( c.r, max( c.g, c.b ) ) * .12 ) : c; }
    void main() { vec3 c = s( vec2( 0. ) ) * .125 + ( s( vec2( -1., -1. ) ) + s( vec2( 1., -1. ) ) + s( vec2( -1., 1. ) ) + s( vec2( 1., 1. ) ) ) * .125 + ( s( vec2( -2., 0. ) ) + s( vec2( 2., 0. ) ) + s( vec2( 0., 2. ) ) + s( vec2( 0., -2. ) ) ) * .0625 + ( s( vec2( -2., -2. ) ) + s( vec2( 2., -2. ) ) + s( vec2( -2., 2. ) ) + s( vec2( 2., 2. ) ) ) * .03125;
      if ( first > .5 ) { float l = max( c.r, max( c.g, c.b ) ); c *= smoothstep( .75, 1.8, l ); } gl_FragColor = vec4( c, 1. ); }`);
  private up = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float k;
    void main() { vec3 c = texture2D( t, vUv ).rgb * 4.; for ( int i = -1; i <= 1; i ++ ) for ( int j = -1; j <= 1; j ++ ) if ( i != 0 || j != 0 ) c += texture2D( t, vUv + vec2( i, j ) * px ).rgb * ( ( i == 0 || j == 0 ) ? 2. : 1. ); gl_FragColor = vec4( c / 16. * k, 1. ); }`);
  private aoM = pass({ d: { value: null }, pi: { value: new THREE.Matrix4() }, p: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() } }, `varying vec2 vUv; uniform sampler2D d; uniform mat4 pi, p; uniform vec2 px;
    vec3 at( vec2 u ) { vec4 q = pi * vec4( vec3( u, texture2D( d, u ).r ) * 2. - 1., 1. ); return q.xyz / q.w; }
    void main() { vec3 c = at( vUv ); if ( c.z < -14. ) { gl_FragColor = vec4( 1. ); return; }
      vec3 l = at( vUv - vec2( px.x, 0. ) ), r = at( vUv + vec2( px.x, 0. ) ), u = at( vUv + vec2( 0., px.y ) ), b = at( vUv - vec2( 0., px.y ) );
      vec3 dx = abs( l.z - c.z ) < abs( r.z - c.z ) ? c - l : r - c, dy = abs( b.z - c.z ) < abs( u.z - c.z ) ? c - b : u - c; vec3 n = normalize( cross( dx, dy ) );
      float a = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) * 6.2832, o = 0.; float R = .34; float s = R * p[1][1] * .5 / -c.z; s = min( s, .22 );
      for ( int i = 0; i < 10; i ++ ) { float q = ( float( i ) + .5 ) / 10., t = a + float( i ) * 2.39996; vec2 of = vec2( cos( t ) * p[0][0] / p[1][1], sin( t ) ) * sqrt( q ) * s; vec3 v = at( vUv + of ) - c; float dd = dot( v, v ), vn = dot( v, n ); o += max( 0., vn - .012 + c.z * .0012 ) / ( dd + .012 ) * smoothstep( R * R * 1.6, 0., dd ) * .30; }
      gl_FragColor = vec4( pow( clamp( 1. - o * .36, 0., 1. ), 1.35 ), -c.z / 30., 0., 1. ); }`);
  private aoS = pass({ t: { value: null }, dir: { value: new THREE.Vector2() } }, `varying vec2 vUv; uniform sampler2D t; uniform vec2 dir;
    void main() { vec4 c = texture2D( t, vUv ); float s = c.r, w = 1.; for ( int i = -3; i <= 3; i ++ ) if ( i != 0 ) { vec4 q = texture2D( t, vUv + dir * float( i ) ); float k = exp( - abs( q.g - c.g ) * 400. ); s += q.r * k; w += k; } gl_FragColor = vec4( s / w, c.g, 0., 1. ); }`);
  private final = pass({ t: { value: null }, d: { value: null }, bloom: { value: null }, ao: { value: null }, useAo: { value: 0 }, useBloom: { value: 1 }, re: { value: new THREE.Matrix4() }, blur: { value: 0 }, res: { value: new THREE.Vector2() }, time: { value: 0 }, shock: { value: 0 }, hurt: { value: 0 }, drama: { value: 0 }, flash: { value: 0 }, black: { value: 0 }, tint: { value: this.lens.tint }, expo: { value: 1.28 }, focus: { value: 0 }, focusAt: { value: 2 }, nf: { value: new THREE.Vector2(0.05, 300) }, iv: { value: new THREE.Matrix4() }, paint: { value: 0 }, paintAt: { value: 3 }, ink: { value: 0 }, lines: { value: 0 }, burst: { value: this.lens.burst }, pA: { value: this.lens.ca }, pB: { value: this.lens.cb }, pD: { value: this.lens.cd }, letters: { value: null }, signSize: { value: 0 }, signAt: { value: this.lens.signAt }, hush: { value: 0 }, under: { value: this.lens.under }, pop: { value: 0 } }, `varying vec2 vUv; uniform sampler2D t, d, bloom, ao; uniform mat4 re; uniform vec2 res, nf; uniform vec3 tint; uniform float useAo, useBloom, blur, time, shock, hurt, drama, flash, black, expo, focus, focusAt; uniform mat4 iv; uniform float paint, paintAt, ink, lines; uniform vec3 pA, pB, pD; uniform vec2 burst; uniform sampler2D letters; uniform float signSize, pop, hush; uniform vec2 signAt; uniform vec3 under[ 6 ]; ${NOISE}
    float ramp( float a, float x ) { float w = max( fwidth( x ), .004 ); return smoothstep( a - w, a + w, x ); }
    float n1( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
    vec3 agx( vec3 c ) { const mat3 A = mat3( .842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104 ); c = A * max( c, 0. ); c = clamp( ( log2( max( c, 1e-10 ) ) + 12.47393 ) / 16.5, 0., 1. );
      vec3 x2 = c * c, x4 = x2 * x2; c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232; return c; }
    vec3 agxOut( vec3 c ) { const mat3 B = mat3( 1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116 ); return max( B * c, 0. ); }
    float lin( vec2 u ) { float z = texture2D( d, u ).r * 2. - 1.; return 2. * nf.x * nf.y / ( nf.y + nf.x - z * ( nf.y - nf.x ) ); }
    vec3 px( vec2 u ) { return min( texture2D( t, u ).rgb, vec3( 14. ) ); }
    float body( vec4 p ) { return smoothstep( 1.3, 3.4, p.a ); }
    void main() { vec2 c = vUv - .5; float r2 = dot( c, c ); vec3 col; float z = texture2D( d, vUv ).r;
      vec4 q = re * vec4( vec3( vUv, z ) * 2. - 1., 1. ); vec2 vel = ( vUv - ( q.xy / q.w * .5 + .5 ) ) * blur; float vl = length( vel ); vel *= min( 1., .02 / max( vl, 1e-5 ) ); vel *= smoothstep( .35, 1.1, lin( vUv ) ); vel += c * shock * .055 * smoothstep( .02, .3, r2 );
      // Fighters stay sharp; only what's behind them smears.
      vec4 me4 = texture2D( t, vUv ); float hero = body( me4 ); vel *= 1. - hero;
      float jit = n1( gl_FragCoord.xy + time * 61. ) - .5;
      if ( focus > .01 ) { float f = clamp( abs( lin( vUv ) - focusAt ) / focusAt - .16, 0., 1. ) * focus; vec3 s = vec3( 0. ); float w = 0.; for ( int i = 0; i < 22; i ++ ) { float a = ( float( i ) + jit ) * 2.39996, rr = sqrt( ( float( i ) + .5 ) / 22. ) * f * .014; vec2 u = vUv + vec2( cos( a ) * res.y / res.x, sin( a ) ) * rr; float ok = lin( u ) > focusAt * 1.12 || f < .02 ? 1. : .04; vec3 g = px( u ); s += g * ok; w += ok; } col = s / max( w, .001 ); }
      else if ( dot( vel, vel ) > 2e-7 ) { vec3 s = min( me4.rgb, vec3( 14. ) ) * .05; float w = .05; for ( int i = 0; i < 9; i ++ ) { vec4 p = texture2D( t, vUv + vel * ( ( float( i ) + jit ) / 8. - .5 ) ); float k = 1. - body( p ) * ( 1. - hero ); s += min( p.rgb, vec3( 14. ) ) * k; w += k; } col = s / w; } else col = min( me4.rgb, vec3( 14. ) );
      // Crisper than the camera could manage, with a thin dark line round them, like a drawing.
      if ( focus < .01 ) { vec2 o = max( 1., res.y / 900. ) / res; vec4 a = texture2D( t, vUv + vec2( o.x, 0. ) ), b = texture2D( t, vUv - vec2( o.x, 0. ) ), e = texture2D( t, vUv + vec2( 0., o.y ) ), g = texture2D( t, vUv - vec2( 0., o.y ) );
        vec3 lo = min( min( a.rgb, b.rgb ), min( e.rgb, g.rgb ) ), hi = max( max( a.rgb, b.rgb ), max( e.rgb, g.rgb ) ), sharp = clamp( col + ( col - ( a.rgb + b.rgb + e.rgb + g.rgb ) * .25 ) * .9, lo * .8, hi * 1.15 );
        col = mix( col, sharp, hero ); float line = max( max( body( a ), body( b ) ), max( body( e ), body( g ) ) ) - hero; col *= 1. - .55 * clamp( line, 0., 1. ); }
      float ca = .0004 + min( shock, 1. ) * .0016; if ( focus < .01 && ( r2 > .03 || shock > .02 ) ) { vec2 o = c * ca * smoothstep( 0., .3, r2 + shock * .2 ) * 2.; vec3 me = px( vUv ); col.r = max( 0., col.r + ( px( vUv + o ).r - me.r ) * .8 ); col.b = max( 0., col.b + ( px( vUv - o * .5 ).b - me.b ) * .8 ); }
      if ( useAo > .5 ) col *= mix( 1., texture2D( ao, vUv ).r, .85 );
      if ( useBloom > .5 ) { vec3 b = texture2D( bloom, vUv ).rgb; col += b * ( .085 + drama * .05 ); }
      col *= expo * mix( 1.06, .66, smoothstep( 4.6, 9., lin( vUv ) ) ); col = mix( col, tint * 1.6, flash * .85 );
      col *= mix( 1., mix( .84 - .56 * hush, 1.16, hero ), pop );
      float l = dot( col, vec3( .2126, .7152, .0722 ) );
      col = mix( vec3( l ), col, 1.08 + pop * ( hero * .08 - .06 ) - hurt * .45 - drama * .22 - hush * ( 1. - hero ) * .75 ); col *= mix( vec3( 1. ), vec3( .80, .95, 1.20 ), drama * .6 );
      float v = smoothstep( .95, .18, sqrt( r2 ) * ( 1. + drama * .35 ) ); col *= mix( .42, 1., v );
      float e = smoothstep( .10, .42, r2 + ( n1( floor( vUv * 6. ) ) - .5 ) * .01 ); col = mix( col, vec3( .16, .003, .002 ) * ( .5 + l ), e * hurt * ( .62 + .16 * sin( time * 5.2 ) ) );
      col = agx( col );
      col = mix( col, col * col * ( 3. - 2. * col ), .42 ); vec3 sh = vec3( .985, 1.0, 1.03 ), hi = vec3( 1.03, 1.0, .965 ); col *= mix( sh, hi, smoothstep( .1, .8, dot( col, vec3( .333 ) ) ) ); col = agxOut( col ); col = pow( col, vec3( 1.16 ) ); col = max( mix( vec3( dot( col, vec3( .2126, .7152, .0722 ) ) ), col, 1.30 ), 0. );
      if ( paint > .001 || ink > .001 || lines > .001 ) {
        vec2 q2 = ( vUv - mix( vec2( .5 ), burst, step( .001, paint ) ) ) * vec2( res.x / res.y, 1. ); float R = length( q2 ); vec3 u3 = vec3( q2 / max( R, 1e-4 ), 0. );
        float hid = 0.;
        if ( paint > .001 ) { float s1 = vn( vec3( u3.xy * 3.1, R * 1.5 - time * 1.5 ) ), s2 = vn( vec3( u3.xy * 10.5, R * 2.4 - time * 2.6 ) ), s3 = vn( vec3( u3.xy * 34., R * 3.2 - time * 3.2 ) ), v3 = s1 * .52 + s2 * .33 + s3 * .15;
        vec4 wp = iv * vec4( vec3( vUv, z ) * 2. - 1., 1. ); vec2 o1 = 1.3 / res; float zl = min( lin( vUv ), min( min( lin( vUv + vec2( o1.x, 0. ) ), lin( vUv - vec2( o1.x, 0. ) ) ), min( lin( vUv + vec2( 0., o1.y ) ), lin( vUv - vec2( 0., o1.y ) ) ) ) ), far = max( smoothstep( paintAt - .06, paintAt + .06, zl ), 1. - smoothstep( .012, .03, wp.y / wp.w ) );
        vec3 bg = mix( pD, pD * 2.2 + pB * .10, ramp( .36, v3 ) ); bg = mix( bg, pB, ramp( .47, v3 ) ); bg = mix( bg, pA, ramp( .555, v3 ) ); bg = mix( bg, vec3( 1., .97, .90 ), ramp( .715, v3 ) ); bg *= mix( 1.08, .52, smoothstep( .2, 1.15, R ) );
        if ( signSize > .001 ) { vec2 su = ( vUv - signAt ) * vec2( res.x / res.y, 1. ) / ( signSize * vec2( 1.6, 1. ) ), sh = su + vec2( -.012, .022 ); vec3 g = texture2D( letters, su + .5 ).rgb * step( max( abs( su.x ), abs( su.y ) ), .5 );
          float under = texture2D( letters, vec2( .5 - sh.x, sh.y + .5 ) ).b * step( max( abs( sh.x ), abs( sh.y ) ), .5 );
          bg = mix( bg, pD, max( under, smoothstep( .75, .2, length( su ) ) * .5 ) ); bg = mix( bg, pA * ( .92 + .16 * s2 ), g.b ); bg = mix( bg, pD * .4, max( g.g, g.r ) ); bg = mix( bg, vec3( 1., .98, .94 ), g.r ); }
        float ground = 1. - smoothstep( .012, .03, wp.y / wp.w );
        if ( ground > .01 ) { float sd = 0.; for ( int i = 0; i < 6; i ++ ) sd = max( sd, under[ i ].z * smoothstep( .52, .06, distance( wp.xz / wp.w, under[ i ].xy ) ) ); bg = mix( bg, pD * .55, ground * .88 * ramp( .3, sd + ( s3 - .5 ) * .22 ) ); }
        float rev = ramp( 0., paint * 2.1 - R - .22 + ( s2 - .5 ) * .55 + ( s3 - .5 ) * .2 ); hid = far * rev * ( 1. - hero ); col = mix( col, bg, hid ); }
        if ( ink > .001 ) { float L2 = dot( col, vec3( .30, .59, .11 ) ) + ( vn( vec3( vUv * res / 5., 3. ) ) - .5 ) * .07; vec3 two = mix( pD * .6, pA, ramp( .13, L2 ) ); two = mix( two, vec3( 1., .97, .90 ), ramp( .30, L2 ) ); col = mix( col, two, ink * ( 1. - hid ) ); }
        float edge2 = smoothstep( .62 - lines * .22, 1.02, R + ( n1( floor( vec2( atan( u3.y, u3.x ) * 30., time * 24. ) ) ) - .5 ) * .16 ), ln2 = lines > .001 && edge2 > 0. ? ramp( .60, vn( vec3( u3.xy * 21., floor( time * 24. ) * 7.3 ) ) ) * edge2 : 0.; col = mix( col, mix( vec3( 1. ), pA, .45 ), ln2 * lines * .75 );
      }
      col += ( n1( gl_FragCoord.xy + fract( time ) * 317. ) - .5 ) * .018 * ( 1. - .6 * dot( col, vec3( .333 ) ) );
      gl_FragColor = vec4( clamp( col, 0., 1. ) * ( 1. - black ), 1. ); }`);

  constructor(private r: THREE.WebGLRenderer, private q: Quality) {
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Bigger numbers cost more; call when the window or the quality changes. */
  resize(w: number, h: number, q: Quality) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    if (w === this.w && h === this.h && q === this.q && this.rt) return;
    this.free();
    this.w = w; this.h = h; this.q = q;
    const rt = (x: number, y: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(x)), Math.max(1, Math.round(y)), { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.rt = rt(w, h, { depthBuffer: true, samples: q.msaa, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    if (q.ao) { this.ao = rt(w / 2, h / 2, { type: THREE.HalfFloatType }); this.aoB = rt(w / 2, h / 2); }
    if (q.bloom) for (let i = 1; i <= 6; i++) this.mips.push(rt(w / 2 ** i, h / 2 ** i));
    this.hasPrev = false;
  }

  /** The camera jumped: nothing to blur from. */
  cut() { this.hasPrev = false; }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, time: number, dt: number) {
    const { r, rt, lens: L } = this, f = this.final.uniforms;
    r.setRenderTarget(rt);
    r.clear();
    r.render(scene, cam);
    if (this.q.ao) {
      const a = this.aoM.uniforms;
      a.d.value = rt.depthTexture; a.pi.value.copy(cam.projectionMatrixInverse); a.p.value.copy(cam.projectionMatrix); a.px.value.set(2 / this.w, 2 / this.h);
      this.draw(this.aoM, this.ao);
      this.aoS.uniforms.t.value = this.ao.texture; this.aoS.uniforms.dir.value.set(2 / this.w, 0); this.draw(this.aoS, this.aoB);
      this.aoS.uniforms.t.value = this.aoB.texture; this.aoS.uniforms.dir.value.set(0, 2 / this.h); this.draw(this.aoS, this.ao);
      f.ao.value = this.ao.texture;
    }
    f.useAo.value = this.q.ao ? 1 : 0;
    f.useBloom.value = this.mips.length ? 1 : 0;
    if (this.mips.length) {
      let src = rt.texture, w = this.w, h = this.h;
      this.mips.forEach((m, i) => { const u = this.down.uniforms; u.t.value = src; u.px.value.set(1 / w, 1 / h); u.first.value = i ? 0 : 1; this.draw(this.down, m); src = m.texture; w = m.width; h = m.height; });
      this.up.blending = THREE.CustomBlending; this.up.blendSrc = this.up.blendDst = THREE.OneFactor; this.up.blendEquation = THREE.AddEquation;
      const auto = r.autoClear; r.autoClear = false;
      for (let i = this.mips.length - 1; i > 0; i--) { const u = this.up.uniforms, m = this.mips[i]; u.t.value = m.texture; u.px.value.set(1 / m.width, 1 / m.height); u.k.value = 0.85; this.draw(this.up, this.mips[i - 1]); }
      r.autoClear = auto;
      f.bloom.value = this.mips[0].texture;
    }
    const vp = M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    f.re.value.copy(this.hasPrev ? this.prevVP : vp).multiply(M2.copy(vp).invert());
    this.prevVP.copy(vp);
    this.hasPrev = true;
    f.t.value = rt.texture; f.d.value = rt.depthTexture; f.res.value.set(this.w, this.h); f.time.value = time % 100;
    f.blur.value = Math.min(1, 0.5 / 60 / Math.max(dt, 0.004)) * L.blur;
    f.shock.value = L.shock; f.hurt.value = L.hurt; f.drama.value = L.drama; f.flash.value = L.flash; f.black.value = L.black; f.focus.value = L.focus; f.focusAt.value = L.focusAt;
    f.nf.value.set(cam.near, cam.far);
    f.iv.value.copy(M2); f.paint.value = L.paint; f.paintAt.value = L.paintAt; f.ink.value = L.ink; f.lines.value = L.lines; f.letters.value = L.sign; f.signSize.value = L.sign ? L.signSize : 0; f.pop.value = L.pop; f.hush.value = L.hush;
    this.draw(this.final, null);
  }

  private draw(m: THREE.Material, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.r.setRenderTarget(to);
    this.r.render(this.scene, this.cam);
  }

  private free() {
    this.rt?.depthTexture?.dispose();
    this.rt?.dispose(); this.ao?.dispose(); this.aoB?.dispose();
    this.mips.forEach((m) => m.dispose());
    this.mips = [];
  }

  dispose() {
    this.free();
    this.quad.geometry.dispose();
    for (const m of [this.down, this.up, this.aoM, this.aoS, this.final]) m.dispose();
  }
}
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4();
