"use client";

import { useEffect, useRef } from "react";

/* A grainy ribbon of cream silk that drifts slowly across the deep green hero,
   from the top right to the bottom left, behind the cross. Drawn with one
   WebGL fragment shader at half resolution; paused when off screen, and a
   single still frame for visitors who ask for reduced motion. */

// Near-black evergreen field, deep green, sage, and the brand cream for the crest of each fold.
const STOPS = ["#06120f", "#1d4a3f", "#9fbfae", "#f7f3ea"];

const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 r; uniform float t;
uniform vec3 c0; uniform vec3 c1; uniform vec3 c2; uniform vec3 c3;
float sq(float x){ return x*x; }   // pow(x, 2.0) is undefined for x < 0 on many GPUs
// Hash without sin(): sin() of large numbers loses precision on many GPUs, and the
// old sin hash then broke along one straight diagonal (127x + 311y = const) across the hero.
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){
  vec2 uv = gl_FragCoord.xy / r;                  // y up: (1,1) is the top right
  float along = (uv.x + uv.y) * 0.5;              // 0 bottom left, 1 top right
  float across = (uv.x - uv.y) * 0.85 + 0.04;     // 0 on the diagonal, nudged off the headline
  float T = t * 0.05;
  // One slow, low-frequency bend for the whole ribbon: it sways, it never crumples.
  float bend = (n(vec2(along*1.1 - T, 0.5)) - 0.5) * 0.16 + 0.035 * sin(t*0.21 + along*2.6);
  // A gentle arc, so it drapes like fabric rather than shining like a beam.
  float arc = 0.22 * (along - 0.55) * (along - 0.55) - 0.02;
  float a = across + bend + arc;
  float band = exp(-sq(a / 0.24));
  // Parallel folds of the silk: smooth sines whose phase drifts slowly along the ribbon.
  float ph = n(vec2(along*1.6 + T*0.8, 7.0)) * 2.2;
  float f1 = 0.5 + 0.5 * sin(a * 26.0 + ph + t*0.18);
  float f2 = 0.5 + 0.5 * sin(a * 47.0 - ph*1.3 - t*0.11 + along*2.0);
  float folds = 0.6 * f1*f1*f1 + 0.4 * sq(f2*f2);
  // A soft sheen that glides up and down the length of the ribbon.
  float sheen = exp(-sq((along - (0.56 + 0.2*sin(t*0.09))) / 0.32));
  float I = band * (0.28 + 0.55*folds) * (0.55 + 0.65*sheen);
  I += exp(-sq(a / 0.07)) * sheen * 0.42;    // the bright crest of the fold
  I *= smoothstep(0.0, 0.4, along);                // fade out towards the bottom left copy
  vec3 col = mix(c0, c1, smoothstep(0.0, 0.3, I));
  col = mix(col, c2, smoothstep(0.25, 0.7, I));
  col = mix(col, c3, smoothstep(0.62, 1.05, I));
  float v = length((uv - vec2(0.62, 0.55)) * vec2(1.0, 1.2));
  col *= 1.0 - 0.35 * smoothstep(0.45, 1.0, v);   // deepen the corners towards black
  col += (h(mod(gl_FragCoord.xy, 512.0) + floor(fract(t*7.0)*64.0)*7.0) - 0.5) * 0.05;   // fine film grain, small inputs
  gl_FragColor = vec4(col, 1.0);
}`;

function rgb(hex: string) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

export function HeroFlow() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl) return;
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (k: string) => gl.getUniformLocation(prog, k);
    STOPS.forEach((c, i) => gl.uniform3fv(u(`c${i}`), rgb(c)));
    const uR = u("r"), uT = u("t");

    const scale = 0.5; // half resolution: the grain and blur hide it, and it keeps the GPU cool
    const resize = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth * scale));
      const hgt = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; gl.viewport(0, 0, w, hgt); }
      gl.uniform2f(uR, w, hgt);
    };
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, visible = true, last = 0;
    const start = performance.now() - 20000;
    const draw = (now: number) => {
      raf = 0;
      if (now - last >= 33) { // ~30 fps is plenty for slow light
        last = now;
        resize();
        gl.uniform1f(uT, (now - start) / 1000);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      if (visible && !reduce) raf = requestAnimationFrame(draw);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(draw);
    });
    io.observe(canvas);
    const onResize = () => { last = 0; if (!raf) raf = requestAnimationFrame(draw); };
    window.addEventListener("resize", onResize);
    raf = requestAnimationFrame(draw);
    canvas.dataset.ready = "";
    return () => { cancelAnimationFrame(raf); io.disconnect(); window.removeEventListener("resize", onResize); };
  }, []);

  return <canvas ref={ref} className="pm-hero-flow" aria-hidden="true" />;
}
