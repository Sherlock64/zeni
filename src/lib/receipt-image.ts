export const MIN_WIDTH = 800;

export function targetSize(width: number, height: number): { width: number; height: number } {
  if (width >= MIN_WIDTH) return { width, height };
  return { width: MIN_WIDTH, height: Math.round((height * MIN_WIDTH) / width) };
}

export const canvasToBase64 = (canvas: HTMLCanvasElement) => canvas.toDataURL("image/jpeg", 0.92).split(",")[1];

async function draw(source: ImageBitmap, turn: boolean) {
  const { width, height } = targetSize(source.width, source.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Zeni couldn't prepare the picture.");
  if (turn) {
    context.translate(width, height);
    context.rotate(Math.PI);
  }
  context.drawImage(source, 0, 0, width, height);
  source.close();
  return canvasToBase64(canvas);
}

export async function prepareImage(bytes: ArrayBuffer): Promise<string> {
  return draw(await createImageBitmap(new Blob([bytes])), false);
}

export async function turnUpsideDown(image: string): Promise<string> {
  const data = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
  return draw(await createImageBitmap(new Blob([data])), true);
}
