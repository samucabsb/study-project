import type { ParallaxRendererPort, RenderFramePayload } from '../../application/ports';
import { evaluateCameraAt } from '../../domain/cameraKinematics';
import { hexToRgbNormalized, sanitizeOpticsSpec } from '../../domain/invariants';
import type { OcclusionTexturesArtifact, RenderDimensions } from '../../domain/models';
import {
  BLOOM_BLUR_FRAG,
  COMPOSITE_GRADE_FRAG,
  FULLSCREEN_VERT,
  OPTICS_BLUR_FRAG,
  RELIEF_PARALLAX_FRAG,
} from './shaders';

interface FboTarget {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

function assertGlObject<T>(val: T | null, message: string): T {
  if (val === null) {
    throw new Error(message);
  }
  return val;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('Falha ao criar WebGLShader.');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) ?? 'Erro desconhecido ao compilar shader';
    gl.deleteShader(shader);
    throw new Error(`Shader compilation failed: ${info}`);
  }
  return shader;
}

function createProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const program = assertGlObject<WebGLProgram>(gl.createProgram(), 'Falha ao criar WebGLProgram.');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) ?? 'Erro ao linkar WebGLProgram';
    gl.deleteProgram(program);
    throw new Error(`Program link failed: ${info}`);
  }
  return program;
}

function createRgbaTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const tex = assertGlObject<WebGLTexture>(gl.createTexture(), 'Falha ao alocar WebGLTexture.');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function createFbo(gl: WebGL2RenderingContext, width: number, height: number): FboTarget {
  const texture = createRgbaTexture(gl);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

  const fbo = assertGlObject<WebGLFramebuffer>(
    gl.createFramebuffer(),
    'Falha ao criar WebGLFramebuffer.',
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  return { fbo, texture, width, height };
}

function disposeFbo(gl: WebGL2RenderingContext, target: FboTarget | null): void {
  if (!target) return;
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.texture);
}

export class WebGL2ParallaxRenderer implements ParallaxRendererPort {
  private readonly glCanvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly vao: WebGLVertexArrayObject;

  private readonly parallaxProg: WebGLProgram;
  private readonly opticsProg: WebGLProgram;
  private readonly bloomProg: WebGLProgram;
  private readonly compositeProg: WebGLProgram;

  private readonly origTex: WebGLTexture;
  private readonly bgFillTex: WebGLTexture;
  private readonly depthTex: WebGLTexture;

  private sceneFbo: FboTarget | null = null;
  private opticsFbo: FboTarget | null = null;
  private bloomPingFbo: FboTarget | null = null;
  private bloomPongFbo: FboTarget | null = null;

  private uploadedArtifact: OcclusionTexturesArtifact | null = null;
  private isDisposed = false;

  constructor() {
    this.glCanvas = document.createElement('canvas');
    const context = this.glCanvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!context) {
      throw new Error('WebGL2 não está disponível neste navegador/dispositivo.');
    }
    this.gl = context;

    this.vao = assertGlObject<WebGLVertexArrayObject>(
      context.createVertexArray(),
      'Falha ao criar VAO WebGL2.',
    );

    this.parallaxProg = createProgram(context, FULLSCREEN_VERT, RELIEF_PARALLAX_FRAG);
    this.opticsProg = createProgram(context, FULLSCREEN_VERT, OPTICS_BLUR_FRAG);
    this.bloomProg = createProgram(context, FULLSCREEN_VERT, BLOOM_BLUR_FRAG);
    this.compositeProg = createProgram(context, FULLSCREEN_VERT, COMPOSITE_GRADE_FRAG);

    this.origTex = createRgbaTexture(context);
    this.bgFillTex = createRgbaTexture(context);
    this.depthTex = createRgbaTexture(context);
  }

  private ensureTexturesUploaded(artifact: OcclusionTexturesArtifact): void {
    if (this.uploadedArtifact === artifact) return;
    const { gl } = this;
    const { width, height, originalRgba, backgroundFillRgba, refinedDepthNormalized } = artifact;

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    gl.bindTexture(gl.TEXTURE_2D, this.origTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(originalRgba.buffer, originalRgba.byteOffset, originalRgba.byteLength),
    );

    gl.bindTexture(gl.TEXTURE_2D, this.bgFillTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(
        backgroundFillRgba.buffer,
        backgroundFillRgba.byteOffset,
        backgroundFillRgba.byteLength,
      ),
    );

    const depthBytes = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      const byteVal = Math.max(0, Math.min(255, Math.round((refinedDepthNormalized[i] ?? 0) * 255)));
      const p = i * 4;
      depthBytes[p] = byteVal;
      depthBytes[p + 1] = byteVal;
      depthBytes[p + 2] = byteVal;
      depthBytes[p + 3] = 255;
    }

    gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, depthBytes);

    this.uploadedArtifact = artifact;
  }

  private ensureFbos(width: number, height: number): void {
    const { gl } = this;
    if (this.glCanvas.width !== width || this.glCanvas.height !== height) {
      this.glCanvas.width = width;
      this.glCanvas.height = height;
    }

    if (!this.sceneFbo || this.sceneFbo.width !== width || this.sceneFbo.height !== height) {
      disposeFbo(gl, this.sceneFbo);
      disposeFbo(gl, this.opticsFbo);
      this.sceneFbo = createFbo(gl, width, height);
      this.opticsFbo = createFbo(gl, width, height);
    }

    const halfW = Math.max(64, Math.floor(width / 2));
    const halfH = Math.max(64, Math.floor(height / 2));

    if (
      !this.bloomPingFbo ||
      !this.bloomPongFbo ||
      this.bloomPingFbo.width !== halfW ||
      this.bloomPingFbo.height !== halfH
    ) {
      disposeFbo(gl, this.bloomPingFbo);
      disposeFbo(gl, this.bloomPongFbo);
      this.bloomPingFbo = createFbo(gl, halfW, halfH);
      this.bloomPongFbo = createFbo(gl, halfW, halfH);
    }
  }

  getRenderCanvas(): HTMLCanvasElement {
    return this.glCanvas;
  }

  renderDirect(dimensions: RenderDimensions, payload: RenderFramePayload): void {
    if (this.isDisposed) {
      throw new Error('WebGL2ParallaxRenderer foi descartado e não pode mais renderizar.');
    }
    const { width, height } = dimensions;
    this.ensureTexturesUploaded(payload.textures);
    this.ensureFbos(width, height);

    const { gl, sceneFbo, opticsFbo, bloomPingFbo, bloomPongFbo } = this;
    if (!sceneFbo || !opticsFbo || !bloomPingFbo || !bloomPongFbo) return;

    const camera = evaluateCameraAt(payload.tNorm, payload.motion);
    const optics = sanitizeOpticsSpec(payload.optics);
    const imageAspect = payload.textures.width / Math.max(1, payload.textures.height);
    const canvasAspect = width / Math.max(1, height);
    const bypassExtras = payload.showDepthOnly || payload.showOriginalOnly ? 1 : 0;

    gl.bindVertexArray(this.vao);

    // Pass 1A: Relief Parallax Ray-Marching -> sceneFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo.fbo);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.parallaxProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.origTex);
    gl.uniform1i(gl.getUniformLocation(this.parallaxProg, 'uOriginalTex'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.bgFillTex);
    gl.uniform1i(gl.getUniformLocation(this.parallaxProg, 'uBgFillTex'), 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.depthTex);
    gl.uniform1i(gl.getUniformLocation(this.parallaxProg, 'uDepthTex'), 2);

    gl.uniform1f(gl.getUniformLocation(this.parallaxProg, 'uImageAspect'), imageAspect);
    gl.uniform1f(gl.getUniformLocation(this.parallaxProg, 'uCanvasAspect'), canvasAspect);
    gl.uniform2f(
      gl.getUniformLocation(this.parallaxProg, 'uTexelSize'),
      1 / payload.textures.width,
      1 / payload.textures.height,
    );
    gl.uniform2f(gl.getUniformLocation(this.parallaxProg, 'uOffset'), camera.offsetX, camera.offsetY);
    gl.uniform1f(gl.getUniformLocation(this.parallaxProg, 'uZoom'), camera.zoom);
    gl.uniform1f(gl.getUniformLocation(this.parallaxProg, 'uRollRad'), camera.rollRad);
    gl.uniform1f(
      gl.getUniformLocation(this.parallaxProg, 'uDepthIntensity'),
      payload.motion.depthIntensity,
    );
    gl.uniform1f(gl.getUniformLocation(this.parallaxProg, 'uFocusDepth'), optics.focusDepth);
    gl.uniform1f(
      gl.getUniformLocation(this.parallaxProg, 'uChromaticAberration'),
      optics.chromaticAberration,
    );
    gl.uniform3f(
      gl.getUniformLocation(this.parallaxProg, 'uVel'),
      camera.velX,
      camera.velY,
      camera.velZoom,
    );
    gl.uniform1i(
      gl.getUniformLocation(this.parallaxProg, 'uShowDepthOnly'),
      payload.showDepthOnly ? 1 : 0,
    );
    gl.uniform1i(
      gl.getUniformLocation(this.parallaxProg, 'uShowOriginalOnly'),
      payload.showOriginalOnly ? 1 : 0,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 1B: Screen-Space Velocity Motion Blur + Optical Z-Blur DoF -> opticsFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, opticsFbo.fbo);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.opticsProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneFbo.texture);
    gl.uniform1i(gl.getUniformLocation(this.opticsProg, 'uSceneTex'), 0);
    gl.uniform1f(gl.getUniformLocation(this.opticsProg, 'uCanvasAspect'), canvasAspect);
    gl.uniform1f(gl.getUniformLocation(this.opticsProg, 'uFocusDepth'), optics.focusDepth);
    gl.uniform1f(gl.getUniformLocation(this.opticsProg, 'uApertureBlur'), optics.apertureBlur);
    gl.uniform1f(gl.getUniformLocation(this.opticsProg, 'uMotionBlur'), optics.motionBlur);
    gl.uniform3f(
      gl.getUniformLocation(this.opticsProg, 'uVel'),
      camera.velX,
      camera.velY,
      camera.velZoom,
    );
    gl.uniform1i(gl.getUniformLocation(this.opticsProg, 'uBypassOptics'), bypassExtras);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2A: Bright-pass + Horizontal blur -> bloomPingFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomPingFbo.fbo);
    gl.viewport(0, 0, bloomPingFbo.width, bloomPingFbo.height);
    gl.useProgram(this.bloomProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, opticsFbo.texture);
    gl.uniform1i(gl.getUniformLocation(this.bloomProg, 'uSourceTex'), 0);
    gl.uniform2f(
      gl.getUniformLocation(this.bloomProg, 'uDirection'),
      1 / bloomPingFbo.width,
      0,
    );
    gl.uniform1i(gl.getUniformLocation(this.bloomProg, 'uBrightPass'), 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2B: Vertical blur -> bloomPongFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomPongFbo.fbo);
    gl.viewport(0, 0, bloomPongFbo.width, bloomPongFbo.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, bloomPingFbo.texture);
    gl.uniform2f(
      gl.getUniformLocation(this.bloomProg, 'uDirection'),
      0,
      1 / bloomPongFbo.height,
    );
    gl.uniform1i(gl.getUniformLocation(this.bloomProg, 'uBrightPass'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 3: Final composite + Supernova color grade -> default framebuffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.compositeProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, opticsFbo.texture);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uSceneTex'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomPongFbo.texture);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uBloomTex'), 1);

    const shadowRgb = hexToRgbNormalized(optics.shadowTintHex);
    const highlightRgb = hexToRgbNormalized(optics.highlightTintHex);

    gl.uniform1f(gl.getUniformLocation(this.compositeProg, 'uTimeNorm'), payload.tNorm);
    gl.uniform1f(
      gl.getUniformLocation(this.compositeProg, 'uHalationBloom'),
      optics.halationBloom,
    );
    gl.uniform1f(gl.getUniformLocation(this.compositeProg, 'uLightLeak'), optics.lightLeak);
    gl.uniform1f(
      gl.getUniformLocation(this.compositeProg, 'uFlashContrast'),
      optics.flashContrast,
    );
    gl.uniform1f(gl.getUniformLocation(this.compositeProg, 'uVignette'), optics.vignette);
    gl.uniform1f(gl.getUniformLocation(this.compositeProg, 'uFilmGrain'), optics.filmGrain);
    gl.uniform3f(
      gl.getUniformLocation(this.compositeProg, 'uShadowTint'),
      shadowRgb[0],
      shadowRgb[1],
      shadowRgb[2],
    );
    gl.uniform3f(
      gl.getUniformLocation(this.compositeProg, 'uHighlightTint'),
      highlightRgb[0],
      highlightRgb[1],
      highlightRgb[2],
    );
    gl.uniform1f(gl.getUniformLocation(this.compositeProg, 'uSaturation'), optics.saturation);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uBypassGrade'), bypassExtras);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindVertexArray(null);
  }

  renderToCanvas(
    targetCanvas: HTMLCanvasElement | OffscreenCanvas,
    dimensions: RenderDimensions,
    payload: RenderFramePayload,
  ): void {
    this.renderDirect(dimensions, payload);
    const { width, height } = dimensions;
    if (targetCanvas === this.glCanvas) return;

    if (targetCanvas.width !== width || targetCanvas.height !== height) {
      targetCanvas.width = width;
      targetCanvas.height = height;
    }
    const ctx2d = targetCanvas.getContext('2d') as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (ctx2d) {
      ctx2d.drawImage(this.glCanvas, 0, 0, width, height);
    }
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    const { gl } = this;
    gl.deleteTexture(this.origTex);
    gl.deleteTexture(this.bgFillTex);
    gl.deleteTexture(this.depthTex);
    disposeFbo(gl, this.sceneFbo);
    disposeFbo(gl, this.opticsFbo);
    disposeFbo(gl, this.bloomPingFbo);
    disposeFbo(gl, this.bloomPongFbo);
    gl.deleteProgram(this.parallaxProg);
    gl.deleteProgram(this.opticsProg);
    gl.deleteProgram(this.bloomProg);
    gl.deleteProgram(this.compositeProg);
    gl.deleteVertexArray(this.vao);
  }
}
