export const FULLSCREEN_VERT = `#version 300 es
precision highp float;

const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);

out vec2 vUv;

void main() {
  vec2 pos = POS[gl_VertexID];
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const RELIEF_PARALLAX_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uOriginalTex;
uniform sampler2D uBgFillTex;
uniform sampler2D uDepthTex;

uniform float uImageAspect;
uniform float uCanvasAspect;
uniform vec2 uTexelSize;

uniform vec2 uOffset;
uniform float uZoom;
uniform float uRollRad;
uniform float uDepthIntensity;

uniform float uFocusDepth;
uniform float uChromaticAberration;
uniform vec3 uVel;

uniform int uShowDepthOnly;
uniform int uShowOriginalOnly;

vec2 screenToImageUv(vec2 screenUv) {
  vec2 p = screenUv - 0.5;
  if (uCanvasAspect > uImageAspect) {
    p.y *= uImageAspect / uCanvasAspect;
  } else {
    p.x *= uCanvasAspect / uImageAspect;
  }
  float c = cos(uRollRad);
  float s = sin(uRollRad);
  p = mat2(c, -s, s, c) * p;
  p /= max(1.0, uZoom);
  return p + 0.5;
}

float sampleDepthClamped(vec2 uv) {
  return texture(uDepthTex, clamp(uv, vec2(0.001), vec2(0.999))).r;
}

void main() {
  if (uShowOriginalOnly == 1) {
    vec2 p = vUv - 0.5;
    if (uCanvasAspect > uImageAspect) {
      p.y *= uImageAspect / uCanvasAspect;
    } else {
      p.x *= uCanvasAspect / uImageAspect;
    }
    vec2 flatUv = clamp(p + 0.5, vec2(0.001), vec2(0.999));
    fragColor = vec4(texture(uOriginalTex, flatUv).rgb, 1.0);
    return;
  }

  vec2 baseImgUv = screenToImageUv(vUv);

  if (uShowDepthOnly == 1) {
    float d = sampleDepthClamped(baseImgUv);
    vec3 nearCol = vec3(0.97, 0.72, 0.38);
    vec3 farCol = vec3(0.05, 0.16, 0.24);
    fragColor = vec4(mix(farCol, nearCol, d), 1.0);
    return;
  }

  vec2 cameraPan = vec2(uOffset.x, -uOffset.y);
  vec2 pannedBaseUv = baseImgUv - cameraPan;
  vec2 parallaxVec = cameraPan * (0.25 + 0.95 * uDepthIntensity);

  const int LINEAR_STEPS = 16;
  const int BINARY_STEPS = 5;

  vec2 startUv = pannedBaseUv - parallaxVec * (1.0 - uFocusDepth);
  vec2 endUv = pannedBaseUv + parallaxVec * uFocusDepth;

  float stepSize = 1.0 / float(LINEAR_STEPS);
  float hitT = 1.0;
  bool hit = false;

  for (int i = 0; i <= LINEAR_STEPS; i += 1) {
    float t = float(i) * stepSize;
    float rayHeight = 1.0 - t;
    vec2 uv = mix(startUv, endUv, t);
    float d = sampleDepthClamped(uv);
    if (d >= rayHeight) {
      hitT = t;
      hit = true;
      break;
    }
  }

  if (hit) {
    float tLo = max(0.0, hitT - stepSize);
    float tHi = hitT;
    for (int j = 0; j < BINARY_STEPS; j += 1) {
      float mid = 0.5 * (tLo + tHi);
      float midRay = 1.0 - mid;
      float dMid = sampleDepthClamped(mix(startUv, endUv, mid));
      if (dMid >= midRay) {
        tHi = mid;
      } else {
        tLo = mid;
      }
    }
    hitT = 0.5 * (tLo + tHi);
  }

  vec2 hitUv = clamp(mix(startUv, endUv, hitT), vec2(0.001), vec2(0.999));
  float hitDepth = sampleDepthClamped(hitUv);

  // Detect steep occlusion cliffs so uncovered regions use background-priority fill
  float dR = sampleDepthClamped(hitUv + vec2(uTexelSize.x * 2.0, 0.0));
  float dL = sampleDepthClamped(hitUv - vec2(uTexelSize.x * 2.0, 0.0));
  float dU = sampleDepthClamped(hitUv + vec2(0.0, uTexelSize.y * 2.0));
  float dD = sampleDepthClamped(hitUv - vec2(0.0, uTexelSize.y * 2.0));
  float localMax = max(max(dR, dL), max(dU, dD));
  float cliffScore = smoothstep(0.06, 0.16, localMax - hitDepth);

  vec2 radial = vUv - 0.5;
  vec2 motionVec = vec2(uVel.x, -uVel.y) * 0.012 + radial * (uVel.z * 0.045);
  vec2 chromaShift = (radial * 0.0045 + motionVec * 0.22) * uChromaticAberration;

  vec3 origCol;
  if (length(chromaShift) > 1e-5) {
    vec2 uvR = clamp(hitUv + chromaShift, vec2(0.001), vec2(0.999));
    vec2 uvB = clamp(hitUv - chromaShift, vec2(0.001), vec2(0.999));
    origCol = vec3(
      texture(uOriginalTex, uvR).r,
      texture(uOriginalTex, hitUv).g,
      texture(uOriginalTex, uvB).b
    );
  } else {
    origCol = texture(uOriginalTex, hitUv).rgb;
  }

  vec3 bgFillCol = texture(uBgFillTex, hitUv).rgb;
  vec3 finalCol = mix(origCol, bgFillCol, cliffScore * 0.92);

  fragColor = vec4(finalCol, hitDepth);
}
`;

export const OPTICS_BLUR_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform float uCanvasAspect;
uniform float uFocusDepth;
uniform float uApertureBlur;
uniform float uMotionBlur;
uniform vec3 uVel;
uniform int uBypassOptics;

void main() {
  vec4 center = texture(uSceneTex, vUv);
  if (uBypassOptics == 1) {
    fragColor = center;
    return;
  }

  float centerDepth = center.a;
  vec3 accum = center.rgb;
  float totalWeight = 1.0;

  // Velocity-coupled directional + radial zoom motion blur
  vec2 radial = vUv - 0.5;
  vec2 motionVec = (vec2(uVel.x, -uVel.y) * 0.012 + radial * (uVel.z * 0.045)) * uMotionBlur;
  if (length(motionVec) > 0.0004) {
    const int MB_SAMPLES = 6;
    for (int i = 1; i <= MB_SAMPLES; i += 1) {
      float k = (float(i) / float(MB_SAMPLES) - 0.5) * 2.0;
      vec2 sampleUv = clamp(vUv + motionVec * k, vec2(0.001), vec2(0.999));
      accum += texture(uSceneTex, sampleUv).rgb;
      totalWeight += 1.0;
    }
  }

  vec3 baseCol = accum / totalWeight;

  // Optical Z-Blur (Depth-of-Field) via golden-angle disc in screen space
  float coc = abs(centerDepth - uFocusDepth) * uApertureBlur * 0.016;
  if (coc > 0.0006) {
    const int DOF_TAPS = 8;
    const float GOLDEN_ANGLE = 2.39996323;
    vec3 dofAccum = baseCol;
    float dofWeight = 1.0;

    for (int i = 0; i < DOF_TAPS; i += 1) {
      float r = sqrt((float(i) + 0.5) / float(DOF_TAPS)) * coc;
      float theta = float(i) * GOLDEN_ANGLE;
      vec2 tapUv = clamp(
        vUv + vec2(cos(theta), sin(theta)) * vec2(r / max(0.5, uCanvasAspect), r),
        vec2(0.001),
        vec2(0.999)
      );
      vec4 tapSample = texture(uSceneTex, tapUv);
      float tapCoc = abs(tapSample.a - uFocusDepth);
      float w = tapSample.a > centerDepth + 0.08 ? smoothstep(0.0, 0.2, tapCoc) * 0.35 : 1.0;
      dofAccum += tapSample.rgb * w;
      dofWeight += w;
    }
    baseCol = dofAccum / dofWeight;
  }

  fragColor = vec4(baseCol, centerDepth);
}
`;

export const BLOOM_BLUR_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSourceTex;
uniform vec2 uDirection;
uniform int uBrightPass;

const float WEIGHTS[5] = float[5](0.227027, 0.1945946, 0.1216216, 0.054054, 0.016216);

vec3 sampleFiltered(vec2 uv) {
  vec3 c = texture(uSourceTex, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
  if (uBrightPass == 1) {
    float luma = dot(c, vec3(0.299, 0.587, 0.114));
    float mask = smoothstep(0.64, 0.98, luma);
    // Warm halation bleed characteristic of flash film highlights
    vec3 halationTint = mix(vec3(1.0), vec3(1.0, 0.44, 0.24), 0.38);
    return c * mask * halationTint;
  }
  return c;
}

void main() {
  vec3 result = sampleFiltered(vUv) * WEIGHTS[0];
  for (int i = 1; i < 5; i += 1) {
    vec2 offset = uDirection * float(i) * 2.2;
    result += sampleFiltered(vUv + offset) * WEIGHTS[i];
    result += sampleFiltered(vUv - offset) * WEIGHTS[i];
  }
  fragColor = vec4(result, 1.0);
}
`;

export const COMPOSITE_GRADE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;

uniform float uTimeNorm;
uniform float uHalationBloom;
uniform float uLightLeak;
uniform float uFlashContrast;
uniform float uVignette;
uniform float uFilmGrain;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uSaturation;
uniform int uBypassGrade;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 scene = texture(uSceneTex, vUv).rgb;
  if (uBypassGrade == 1) {
    fragColor = vec4(scene, 1.0);
    return;
  }

  vec3 bloom = texture(uBloomTex, vUv).rgb;
  vec3 bloomContrib = bloom * (uHalationBloom * 0.95);
  vec3 col = 1.0 - (1.0 - scene) * (1.0 - clamp(bloomContrib, 0.0, 0.85));

  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, uSaturation);

  if (uFlashContrast > 0.001) {
    vec3 toe = smoothstep(vec3(0.04 * uFlashContrast), vec3(1.0 - 0.04 * uFlashContrast), col);
    vec3 scurve = toe * toe * (3.0 - 2.0 * toe);
    col = mix(col, scurve, uFlashContrast * 0.78);
    col = max(vec3(0.0), col - vec3(0.03 * uFlashContrast * (1.0 - luma)));
  }

  float gradedLuma = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
  float shadowWeight = pow(1.0 - gradedLuma, 2.2) * (0.25 + 0.55 * uFlashContrast);
  float highlightWeight = pow(gradedLuma, 1.65) * (1.0 - gradedLuma * 0.25) * (0.2 + 0.45 * uFlashContrast);
  col = mix(col, col * 0.55 + uShadowTint * 0.65, clamp(shadowWeight * 0.65, 0.0, 0.7));
  col = mix(col, col * uHighlightTint * 1.15, clamp(highlightWeight * 0.55, 0.0, 0.65));

  if (uLightLeak > 0.001) {
    float sweep = 0.5 + 0.5 * sin(uTimeNorm * 6.2831853 + 0.6);
    vec2 leakCenter1 = vec2(0.08 + 0.08 * sweep, 0.92 - 0.12 * sweep);
    vec2 leakCenter2 = vec2(0.95, 0.2 + 0.25 * cos(uTimeNorm * 6.2831853));
    float d1 = exp(-length((vUv - leakCenter1) * vec2(0.85, 1.4)) * 3.6);
    float d2 = exp(-length((vUv - leakCenter2) * vec2(1.4, 0.8)) * 4.2);
    vec3 leakColor = d1 * vec3(1.0, 0.18, 0.08) + d2 * vec3(1.0, 0.52, 0.14);
    col = 1.0 - (1.0 - col) * (1.0 - clamp(leakColor * uLightLeak * 0.68, 0.0, 0.75));
  }

  if (uVignette > 0.001) {
    float dist = length((vUv - 0.5) * vec2(1.18, 1.0));
    float vigMask = smoothstep(0.32, 0.98, dist);
    col *= 1.0 - vigMask * uVignette * 0.82;
  }

  if (uFilmGrain > 0.001) {
    float seed = floor(uTimeNorm * 120.0);
    float noise = hash12(gl_FragCoord.xy + seed * 17.3) - 0.5;
    col += noise * (uFilmGrain * 0.075);
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
