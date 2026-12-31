import { addDays } from '@/lib/engine/date';
import { drawPlate } from '@/lib/tour/draw';
import { LAYERS, outline, shapeOf } from '@/lib/tour/profile';
import { rangeText } from '@/lib/verdictStyle';
import type { Plan } from '@/lib/tour/types';
import { MODE_LABEL, SERIES, dateText, hoursText, placeCount, plural, priceWarning, titleOf } from './copy';
import { typeOf } from './type';

const W = 1200;
const H = 1680;
const INK = '#12303a';
const SOFT = '#4b646b';

const loaded = async (src: string): Promise<HTMLImageElement> => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

/** The whole trip as one picture, for people to send. The estimates' small print goes with it. */
export async function posterOf(plan: Plan, facts: { people: number; money: (usd: number) => string; link: string; warned: string[]; checked: string }): Promise<Blob> {
  const { money } = facts;
  const type = typeOf(document.querySelector('.tour')!);
  const relief = await loaded('/tour/relief.webp');
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [W * 1.5, H * 1.5];
  const ctx = canvas.getContext('2d')!;
  ctx.scale(1.5, 1.5);
  ctx.fillStyle = '#fbfcf9';
  ctx.fillRect(0, 0, W, H);
  drawPlate(ctx, relief, plan, W, 800, type);

  const put = (s: string, x: number, y: number, font: string, colour = INK, align: CanvasTextAlign = 'left', most?: number) => {
    ctx.font = font;
    ctx.fillStyle = colour;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    let shown = s;
    if (most) while (shown.length > 4 && ctx.measureText(shown).width > most) shown = `${shown.slice(0, -2).trimEnd()}…`;
    ctx.fillText(shown, x, y);
  };
  const M = 64;
  const title = titleOf(plan);
  let big = 84;
  do ctx.font = `600 ${big}px ${type.serif}`;
  while (ctx.measureText(title).width > W - 2 * M && (big -= 4) > 40);
  put(title, M - 3, 906, `600 ${big}px ${type.serif}`);
  const first = plan.days[0].date;
  put(`${plural(plan.days.length, 'day')} from ${plan.origin.name}, ${dateText(first)} to ${dateText(plan.days[plan.days.length - 1].date)}. ${placeCount(plan)}.`, M, 952, `400 25px ${type.sans}`, SOFT);

  // The stops, in one column or two.
  const n = plan.stops.length;
  const cols = n > 5 ? 2 : 1;
  const rows = Math.ceil(n / cols);
  const pitch = Math.min(82, 380 / rows);
  const wide = (W - 2 * M - (cols - 1) * 48) / cols;
  const size = Math.min(34, pitch * 0.5);
  plan.stops.forEach((s, i) => {
    const x = M + Math.floor(i / rows) * (wide + 48);
    const y = 1026 + (i % rows) * pitch;
    ctx.beginPath();
    ctx.arc(x + 17, y - size * 0.32, 17, 0, 7);
    ctx.fillStyle = INK;
    ctx.fill();
    put(String(i + 1), x + 17, y - size * 0.32 + 6.5, `600 18px ${type.sans}`, '#fff', 'center');
    const right = `${dateText(addDays(first, s.firstDay))} to ${dateText(addDays(first, s.firstDay + s.nights))}`;
    const small = Math.min(21, size * 0.72);
    put(right, x + wide, y, `400 ${small}px ${type.sans}`, SOFT, 'right');
    const room = wide - 50 - ctx.measureText(right).width - 16;
    put(s.city.name, x + 50, y, `600 ${size}px ${type.serif}`, INK, 'left', room);
    if (pitch > 44) {
      const leg = plan.legs[i];
      put(`${plural(s.nights, 'night')}. ${MODE_LABEL[leg.mode]} from ${i ? plan.stops[i - 1].city.name : plan.origin.name}, about ${hoursText(leg.hours)}`, x + 50, y + small * 1.35, `400 ${small * 0.9}px ${type.sans}`, SOFT, 'left', wide - 50);
    }
  });

  // The profile, and what it adds up to.
  const [pw, ph, py] = [W - 2 * M, 96, 1420];
  ctx.save();
  ctx.translate(M, py);
  const shape = shapeOf(plan);
  LAYERS.forEach((k, i) => {
    const area = new Path2D(outline(shape, i, pw, ph));
    ctx.fillStyle = SERIES.find((s) => s.key === k)!.colour;
    ctx.fill(area);
  });
  ctx.restore();
  put(`${rangeText(plan.total, money)} for ${plural(facts.people, 'traveller')}`, M, 1574, `600 36px ${type.serif}`);
  const weak = plan.stops.filter(priceWarning).map((s) => s.city.name);
  put('Estimates, not quotes. No timetable, operator or live fare was checked, and a direct service may not exist.', M, 1614, `400 19px ${type.sans}`, SOFT, 'left', W - 2 * M);
  put(facts.warned.length ? `The UK government advises against some or all travel to ${facts.warned.join(', ')} (${facts.checked}).` : facts.checked && `No UK government travel warning for these countries as of ${facts.checked}. Check again before you go.`, M, 1666, `400 19px ${type.sans}`, SOFT, 'left', W - 2 * M);
  put(`${weak.length ? `Rougher costs: ${weak.join(', ')}. ` : ''}${facts.link}`, M, 1642, `400 19px ${type.sans}`, SOFT, 'left', W - 2 * M);
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('No picture'))), 'image/png'));
}

/** Draws the printed sheet's map with whatever relief the page already holds. */
export function drawSheetMap(canvas: HTMLCanvasElement, plan: Plan): void {
  const relief = document.querySelector<HTMLImageElement>('.t-relief img');
  if (!relief?.complete || !relief.naturalWidth) return;
  const [w, h] = [900, plan.stops.length > 9 ? 330 : plan.stops.length > 6 ? 390 : 560];
  canvas.width = w * 2;
  canvas.height = h * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);
  drawPlate(ctx, relief, plan, w, h, typeOf(canvas));
}
