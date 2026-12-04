export interface DecodedImageBuffer {
  readonly fileName: string;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  readonly thumbnailUrl: string;
}

const MAX_WORKING_SIDE = 1600;

function extractCanvasBuffer(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  fileName: string,
): DecodedImageBuffer {
  const longest = Math.max(srcWidth, srcHeight);
  const scale = longest > MAX_WORKING_SIDE ? MAX_WORKING_SIDE / longest : 1;
  const width = Math.max(64, Math.round(srcWidth * scale));
  const height = Math.max(64, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Contexto Canvas 2D indisponível neste navegador.');
  }

  ctx.drawImage(source, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);

  // Small crisp thumbnail for the queue rail
  const thumbCanvas = document.createElement('canvas');
  const thumbScale = 140 / Math.max(width, height);
  thumbCanvas.width = Math.max(32, Math.round(width * thumbScale));
  thumbCanvas.height = Math.max(32, Math.round(height * thumbScale));
  const thumbCtx = thumbCanvas.getContext('2d');
  thumbCtx?.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);

  return {
    fileName,
    width,
    height,
    rgba: new Uint8ClampedArray(imageData.data),
    thumbnailUrl: thumbCanvas.toDataURL('image/jpeg', 0.82),
  };
}

export async function decodeImageFile(file: File): Promise<DecodedImageBuffer> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`Arquivo "${file.name}" não é uma imagem suportada.`);
  }

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    try {
      return extractCanvasBuffer(bitmap, bitmap.width, bitmap.height, file.name);
    } finally {
      bitmap.close();
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => {
        resolve(el);
      };
      el.onerror = () => {
        reject(new Error(`Falha ao carregar imagem "${file.name}".`));
      };
      el.src = url;
    });
    return extractCanvasBuffer(img, img.naturalWidth, img.naturalHeight, file.name);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Generates an instant multi-plane studio-flash demonstration image offline
 * so users and automated tests can preview the 2.5D pipeline in one click.
 */
export function createDemoStudioSample(): DecodedImageBuffer {
  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto Canvas 2D indisponível.');
  }

  // Deep studio room background
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#090b0f');
  bgGrad.addColorStop(0.55, '#121a22');
  bgGrad.addColorStop(1, '#07080a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Backlit doorway rectangle (depth plane: far)
  const doorGrad = ctx.createLinearGradient(520, 60, 520, 560);
  doorGrad.addColorStop(0, '#c8dce4');
  doorGrad.addColorStop(0.65, '#425e6b');
  doorGrad.addColorStop(1, '#121920');
  ctx.fillStyle = doorGrad;
  ctx.fillRect(500, 55, 290, 480);

  // Standing silhouette in doorway (background plane)
  ctx.fillStyle = '#14191f';
  ctx.beginPath();
  ctx.arc(645, 210, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(592, 248, 106, 210, 26);
  ctx.fill();

  // Midground flash-lit subjects (center figures)
  const drawArtist = (cx: number, cy: number, scale: number, jacketCol: string, skinLit: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Specular shoulder rim
    ctx.fillStyle = jacketCol;
    ctx.beginPath();
    ctx.roundRect(-85, 35, 170, 260, 42);
    ctx.fill();

    // Flash highlight on left shoulder
    const flash = ctx.createLinearGradient(-85, 35, 45, 180);
    flash.addColorStop(0, 'rgba(255,235,205,0.65)');
    flash.addColorStop(0.5, 'rgba(255,235,205,0.08)');
    flash.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = flash;
    ctx.beginPath();
    ctx.roundRect(-85, 35, 170, 260, 42);
    ctx.fill();

    // Head & cap
    ctx.fillStyle = skinLit;
    ctx.beginPath();
    ctx.arc(0, -18, 44, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1f232b';
    ctx.beginPath();
    ctx.ellipse(2, -44, 48, 22, -0.08, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-52, -46, 86, 12);

    // Specular chain highlight
    ctx.strokeStyle = '#f8e6c1';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 56, 30, 0.25, Math.PI - 0.25);
    ctx.stroke();

    ctx.restore();
  };

  drawArtist(390, 340, 1.05, '#2b241d', '#d8ab7e');
  drawArtist(625, 370, 0.96, '#262b33', '#cca077');
  drawArtist(855, 350, 1.0, '#2e2721', '#dab087');

  // Foreground right silhouette holding cup (nearest depth plane)
  ctx.fillStyle = '#0e0e11';
  ctx.beginPath();
  ctx.roundRect(1020, 140, 240, 580, 48);
  ctx.fill();
  ctx.fillStyle = '#e7dcc8';
  ctx.beginPath();
  ctx.roundRect(968, 365, 76, 118, 8);
  ctx.fill();

  return extractCanvasBuffer(canvas, width, height, 'supernova-demo-flash.png');
}
