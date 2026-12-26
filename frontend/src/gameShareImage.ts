import { aceArt, fanCards, pips } from './components/cardArt';
import type { GameScorecard } from './shareGame';

const WIDTH = 1080;
type Context = CanvasRenderingContext2D;

function scorecardTheme() {
  const styles = getComputedStyle(document.documentElement);
  function token(name: string) {
    const value = styles.getPropertyValue(`--${name}`).trim();
    if (!value) throw new Error(`Missing theme value: ${name}`);
    return value;
  }
  return {
    display: token('font-display'),
    sans: token('font-sans'),
    felt: token('color-felt'),
    accent: token('color-accent'),
    ink: token('color-grey-900'),
    muted: token('color-grey-600'),
    paper: token('color-card-face'),
    edge: token('color-parchment-line'),
    line: token('color-line'),
    mint: token('color-mint'),
    gold: token('color-gold'),
    coral: token('color-coral'),
    negative: token('color-danger'),
    medals: ['gold', 'silver', 'bronze'].map((metal) => ({
      fill: token(`color-place-${metal}`), text: token(`color-place-${metal}-fg`),
    })),
  };
}

type Theme = ReturnType<typeof scorecardTheme>;

function rect(ctx: Context, color: string, x: number, y: number, w: number, h: number, radius: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = color;
  ctx.fill();
}

function shape(ctx: Context, path: string, color: string, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(path));
  ctx.restore();
}

const sparkle = 'M12 0Q13 11 22 12Q13 13 12 24Q11 13 2 12Q11 11 12 0';
const crown = 'M2 7 7.5 11 12 3 16.5 11 22 7 20 18H4ZM4 20H20V22H4Z';

function ace(ctx: Context, theme: Theme, { suit, x, y, angle }: typeof fanCards[number]) {
  const ink = suit === 'H' ? theme.coral : theme.ink;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle * Math.PI / 180);
  ctx.globalAlpha = 0.24;
  rect(ctx, theme.ink, 0, 7, 111, 157, 10);
  ctx.globalAlpha = 1;
  rect(ctx, theme.edge, 0, 2.5, 111, 157, 10);
  rect(ctx, theme.paper, 0, 0, 111, 157, 10);
  ctx.strokeStyle = theme.line;
  ctx.stroke();
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = ink;
    ctx.fill(new Path2D(aceArt.rank));
    shape(ctx, pips[suit], ink, 17, 36, 15);
    shape(ctx, pips.D, theme.edge, 100, 9.5, 11);
    ctx.strokeStyle = theme.edge;
    ctx.lineWidth = 1.2;
    ctx.stroke(new Path2D(aceArt.border));
    ctx.translate(111, 157);
    ctx.rotate(Math.PI);
  }
  shape(ctx, pips[suit], ink, 56, 78.5, 72);
  if (suit === 'S') {
    ctx.strokeStyle = theme.gold;
    ctx.stroke(new Path2D(aceArt.inlay));
    ctx.fillStyle = theme.gold;
    ctx.fill(new Path2D(aceArt.star));
  }
  ctx.restore();
}

function drawHeader(ctx: Context, theme: Theme, card: GameScorecard, height: number) {
  const center = height / 2;
  const backdrop = ctx.createLinearGradient(0, 0, WIDTH, ctx.canvas.height);
  backdrop.addColorStop(0, theme.felt);
  backdrop.addColorStop(0.48, theme.accent);
  backdrop.addColorStop(1, theme.ink);
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, WIDTH, ctx.canvas.height);

  ctx.save();
  ctx.translate(830, center);
  const scale = Math.min(1.78, (height - 56) / 200);
  ctx.scale(scale, scale);
  ctx.translate(-124, -118);
  for (const card of fanCards) ace(ctx, theme, card);
  shape(ctx, sparkle, theme.gold, 24, 42, 27);
  shape(ctx, sparkle, theme.paper, 45, 26, 10);
  shape(ctx, sparkle, theme.gold, 201, 25, 20);
  shape(ctx, sparkle, theme.gold, 225, 174, 24);
  shape(ctx, sparkle, theme.paper, 209, 191, 10);
  ctx.restore();

  const offset = center * 0.55;
  shape(ctx, crown, theme.gold, 95, center - offset, 49);
  ctx.fillStyle = theme.gold;
  ctx.textAlign = 'left';
  ctx.font = `750 32px ${theme.sans}`;
  ctx.letterSpacing = '4px';
  ctx.fillText(card.tied ? 'TIED FOR FIRST' : 'WINNER', 136, center - offset + 2);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = theme.paper;
  const [leader, second, third] = card.standings;
  const pair = card.tied && third?.place !== 1 ? [leader.playerName, second.playerName] : undefined;
  fitLabel(ctx, card.headline, 69, center + 1, 535, theme.display, 700, 111, 55, pair);
  ctx.fillStyle = theme.mint;
  ctx.font = `550 40px ${theme.sans}`;
  ctx.fillText(card.result, 74, center + offset + 2, 520);
}

// Keep two winners on separate lines when they don't fit side by side.
function fitLabel(
  ctx: Context, label: string, x: number, y: number, width: number,
  family: string, weight: number, size: number, wrapSize: number, pair?: string[],
) {
  ctx.font = `${weight} ${size}px ${family}`;
  const singleSize = Math.floor(size * width / ctx.measureText(label).width);
  const minSize = Math.max(29, Math.round(wrapSize * 0.75));
  const hasSpaces = /\s/.test(label);
  if (singleSize >= wrapSize || (!hasSpaces && singleSize >= minSize / 1.1)) {
    ctx.font = `${weight} ${Math.min(size, Math.max(minSize, singleSize))}px ${family}`;
    ctx.fillText(label, x, y, width);
    return;
  }
  const lines = pair ?? balancedLines(ctx, label, hasSpaces);
  const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
  const lineSize = Math.min(wrapSize, Math.max(minSize, Math.floor(size * width / widest)));
  ctx.font = `${weight} ${lineSize}px ${family}`;
  lines.forEach((line, i) => {
    const offset = lines.length === 1 ? 0 : (i - 0.5) * lineSize * 1.12;
    ctx.fillText(shorten(ctx, line, width), x, y + offset, width);
  });
}

function graphemes(label: string) {
  return typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter().segment(label), (item) => item.segment)
    : Array.from(label);
}

function balancedLines(ctx: Context, label: string, hasSpaces: boolean) {
  // A long username or a name written without spaces can still use both lines.
  const parts = hasSpaces ? label.split(/\s+/) : graphemes(label);
  const separator = hasSpaces ? ' ' : '';
  let lines = [label];
  let best = ctx.measureText(label).width;
  for (let i = 1; i < parts.length; i++) {
    const left = parts.slice(0, i).join(separator);
    const right = parts.slice(i).join(separator);
    const widest = Math.max(ctx.measureText(left).width, ctx.measureText(right).width);
    if (widest < best) {
      best = widest;
      lines = [left, right];
    }
  }
  return lines;
}

function shorten(ctx: Context, label: string, width: number) {
  // Canvas can condense a slightly oversized label without losing a name.
  if (ctx.measureText(label).width <= width * 1.1) return label;
  // Keep distinctive endings, including a seat number or an emoji, intact.
  const chars = graphemes(label);
  const end = chars.splice(-3).join('');
  do {
    chars.pop();
    label = `${chars.join('').trimEnd()}…${end}`;
  } while (chars.length && ctx.measureText(label).width > width);
  return label;
}

function drawStandings(ctx: Context, theme: Theme, card: GameScorecard, top: number) {
  const bottom = ctx.canvas.height - 116;
  const rowsTop = top + 184;
  const rowHeight = (bottom - rowsTop - 18) / card.standings.length;
  const bidsX = 694;
  const pointsX = 972;
  rect(ctx, theme.edge, 48, top + 6, 984, bottom - top, 36);
  rect(ctx, theme.paper, 48, top, 984, bottom - top, 36);
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'left';
  fitLabel(ctx, card.name, 100, top + 66, 590, theme.display, 650, 52, 34);
  ctx.fillStyle = theme.muted;
  ctx.textAlign = 'right';
  ctx.font = `550 34px ${theme.sans}`;
  ctx.fillText(card.date, pointsX, top + 69, 253);
  ctx.fillStyle = theme.line;
  ctx.fillRect(100, top + 116, 880, 2);
  ctx.fillStyle = theme.muted;
  ctx.font = `700 28px ${theme.sans}`;
  ctx.letterSpacing = '2px';
  ctx.fillText('POINTS', pointsX, top + 152);
  ctx.textAlign = 'center';
  ctx.fillText('BIDS MADE', bidsX, top + 152);
  ctx.textAlign = 'left';
  ctx.fillText('PLAYER', 100, top + 152);
  ctx.letterSpacing = '0px';

  card.standings.forEach((player, index) => {
    const y = rowsTop + index * rowHeight;
    const mid = y + rowHeight / 2;
    const first = player.place === 1;
    const medal = theme.medals[player.place - 1];
    if (first) {
      rect(ctx, theme.mint, 72, y + 3, 936, rowHeight - 6, 19);
    } else if (card.standings[index - 1].place !== 1) {
      ctx.fillStyle = theme.line;
      ctx.fillRect(100, y, 880, 2);
    }
    ctx.textAlign = 'center';
    if (medal) rect(ctx, medal.fill, 98, mid - 30, 60, 60, 30);
    ctx.fillStyle = medal ? medal.text : theme.muted;
    ctx.font = `700 34px ${theme.sans}`;
    ctx.fillText(String(player.place), 128, mid + 2);
    ctx.textAlign = 'left';
    ctx.fillStyle = theme.ink;
    fitLabel(ctx, player.playerName, 182, mid + 2, 378, theme.sans, first ? 750 : 600, 46, 32);
    ctx.textAlign = 'center';
    ctx.font = `600 39px ${theme.sans}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(`${player.bidsMade}/${player.roundsPlayed}`, bidsX, mid - 12);

    // Left to right, one mark per round. Shape also distinguishes made and missed bids.
    const step = 195 / player.hits.length;
    player.hits.forEach((made, i) => {
      const x = bidsX + (i - (player.hits.length - 1) / 2) * step;
      const h = made ? 19 : 7;
      rect(ctx, made ? theme.accent : theme.coral, x - 5, mid + 23 - h / 2, 10, h, 4);
    });
    ctx.textAlign = 'right';
    ctx.fillStyle = player.total < 0 ? theme.negative : theme.felt;
    ctx.font = `700 58px ${theme.display}`;
    ctx.fillText(String(player.total), pointsX, mid + 1);
  });
}

function drawBrand(ctx: Context, theme: Theme) {
  const y = ctx.canvas.height - 55;
  ctx.fillStyle = theme.paper;
  ctx.font = `700 47px ${theme.display}`;
  ctx.textAlign = 'center';
  ctx.fillText('Oh Heck', WIDTH / 2, y);
  shape(ctx, pips.S, theme.paper, 354, y, 31);
  shape(ctx, pips.H, theme.gold, 401, y + 1, 31);
  shape(ctx, pips.D, theme.gold, 679, y, 31);
  shape(ctx, pips.C, theme.paper, 726, y, 31);
}

export async function renderGameImage(card: GameScorecard, filename: string): Promise<File> {
  const theme = scorecardTheme();
  await Promise.all([
    document.fonts.load(`700 58px ${theme.display}`, card.alt),
    document.fonts.load(`600 46px ${theme.sans}`, card.alt),
  ]);
  const canvas = document.createElement('canvas');
  // Square for small tables, growing to a 4:5 portrait for seven players.
  canvas.width = WIDTH;
  canvas.height = WIDTH + 90 * Math.max(0, card.standings.length - 4);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.textBaseline = 'middle';
  const top = 340 + 48 * Math.max(0, 4 - card.standings.length);
  drawHeader(ctx, theme, card, top);
  drawStandings(ctx, theme, card, top);
  drawBrand(ctx, theme);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not encode the scorecard.');
  return new File([blob], filename, { type: 'image/png' });
}
