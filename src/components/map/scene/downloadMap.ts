/** Saves the map as it is on screen, with its names, as a picture. */
export function downloadMap(title: string, view: string) {
  const canvas = document.querySelector<HTMLCanvasElement>('.map-canvas canvas');
  const picture = document.createElement('canvas');
  const ctx = picture.getContext('2d');
  if (!canvas || !ctx) return;
  const box = canvas.getBoundingClientRect();
  picture.width = canvas.width;
  picture.height = canvas.height;
  ctx.drawImage(canvas, 0, 0);
  ctx.scale(canvas.width / box.width, canvas.height / box.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const write = (text: string, x: number, y: number) => {
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
    ctx.fillStyle = '#ffffff';
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  };
  for (const el of document.querySelectorAll<HTMLElement>('.map-label[data-shown]')) {
    const place = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    ctx.font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
    write(
      el.firstChild?.textContent ?? '',
      place.left - box.left + place.width / 2,
      place.top - box.top + size * 0.7,
    );
  }
  ctx.font = '600 22px Oxanium, sans-serif';
  write(title, box.width / 2, 32);
  ctx.font = '500 15px Oxanium, sans-serif';
  write(view, box.width / 2, 58);
  const link = document.createElement('a');
  link.download = 'galaxy-map.png';
  link.href = picture.toDataURL('image/png');
  link.click();
}
