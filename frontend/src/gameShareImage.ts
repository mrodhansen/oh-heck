import { pips } from './components/cardArt';
import type { GameScorecard } from './shareGame';

const WIDTH = 1080;
const MARGIN = 44;
const SCORE_RIGHT = WIDTH - 2 * MARGIN;
const HEADER = 108;
const FOOTER = 104;
const GAP = 18;
const ROW_MIN = 110;
const PODIUM = [
  { weight: 5, nameSize: 156 },
  { weight: 2, nameSize: 86 },
  { weight: 1, nameSize: 66 },
];

type Context = CanvasRenderingContext2D;
type Player = GameScorecard['standings'][number];

export function scorecardLayout(standings: GameScorecard['standings']) {
  // Keep a readable row for everyone. Tied players split their place's extra space.
  const height = WIDTH + 90 * Math.max(0, standings.length - 4);
  const lastPlace = standings[standings.length - 1].place;
  const counts = PODIUM.map((_, i) => standings.filter((player) => player.place === i + 1).length);
  const gaps = Math.min(counts[0], standings.length - 1);
  const available = height - HEADER - FOOTER - gaps * GAP - ROW_MIN * standings.length;
  const weights = PODIUM.reduce((sum, tier, i) => counts[i] ? sum + tier.weight : sum, 0);
  let y = HEADER;
  const rows = standings.map((player) => {
    const { place } = player;
    const tier = PODIUM[place - 1];
    const top = y;
    const rowHeight = ROW_MIN + (tier ? available * tier.weight / weights / counts[place - 1] : 0);
    y += rowHeight + (place === 1 ? GAP : 0);
    const rank = place === lastPlace && place !== 1 ? 'L' : String(place);
    const nameSize = Math.min(rowHeight * 0.44, tier ? tier.nameSize : 48);
    return { player, rank, top, height: rowHeight, nameSize };
  });
  return { height, rows };
}

type Row = ReturnType<typeof scorecardLayout>['rows'][number];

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

function rect(ctx: Context, color: string | CanvasGradient, x: number, y: number, w: number, h: number, radius: number) {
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

function drawHeader(ctx: Context, theme: Theme, card: GameScorecard) {
  const backdrop = ctx.createLinearGradient(0, 0, WIDTH, ctx.canvas.height);
  backdrop.addColorStop(0, theme.felt);
  backdrop.addColorStop(1, theme.ink);
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, WIDTH, ctx.canvas.height);

  shape(ctx, pips.S, theme.gold, MARGIN + 19, HEADER / 2, 40);
  ctx.fillStyle = theme.paper;
  ctx.textAlign = 'left';
  fitLabel(ctx, card.name, MARGIN + 56, HEADER / 2, 665, theme.sans, 650, 36, 30);
  ctx.fillStyle = theme.mint;
  ctx.textAlign = 'right';
  ctx.font = `500 33px ${theme.sans}`;
  ctx.fillText(card.date, WIDTH - MARGIN, HEADER / 2, 246);
}

function fitLabel(
  ctx: Context, label: string, x: number, y: number, width: number,
  family: string, weight: number, size: number, wrapSize: number,
) {
  ctx.font = `${weight} ${size}px ${family}`;
  const singleSize = Math.floor(size * width / ctx.measureText(label).width);
  const minSize = 29;
  const hasSpaces = /\s/.test(label);
  if (singleSize >= wrapSize || (!hasSpaces && singleSize >= Math.max(minSize / 1.1, wrapSize * 0.7))) {
    ctx.font = `${weight} ${Math.min(size, Math.max(minSize, singleSize))}px ${family}`;
    ctx.fillText(label, x, y, width);
    return;
  }
  const lines = balancedLines(ctx, label, hasSpaces);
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

function drawCrest(ctx: Context, theme: Theme, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 240, size / 240);
  const gold = ctx.createLinearGradient(0, -110, 0, 110);
  gold.addColorStop(0, theme.medals[0].fill);
  gold.addColorStop(0.33, theme.gold);
  gold.addColorStop(0.55, theme.medals[0].fill);
  gold.addColorStop(1, theme.gold);
  ctx.fillStyle = gold;
  ctx.fill(new Path2D('M-50 -99 L-22 -81 0 -114 22 -81 50 -99 39 -65 H-39 Z M-38 -60 H38 V-53 H-38 Z'));
  shape(ctx, pips.D, theme.felt, 0, -81, 18);
  const leaf = new Path2D('M0 88 Q9 70 30 69 Q23 84 0 88 M0 88 Q13 102 35 95 Q23 83 0 88');
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    shape(ctx, sparkle, theme.gold, 83, -84, 30);
    shape(ctx, sparkle, theme.paper, 107, -59, 13);
    ctx.translate(0, 16);
    ctx.rotate(-0.08);
    for (let i = 0; i < 7; i++) {
      ctx.rotate(-0.28);
      ctx.fill(leaf);
    }
    ctx.restore();
  }
  shape(ctx, sparkle, theme.gold, 0, 100, 30);
  ctx.textAlign = 'center';
  ctx.font = `850 160px ${theme.display}`;
  ctx.fillText('1', 0, 22);
  ctx.restore();
}

function drawWinner(ctx: Context, theme: Theme, row: Row, caption: string) {
  const { top, height, nameSize, player } = row;
  const mid = top + height / 2;
  const size = Math.min(height * 0.77, 254);
  const center = MARGIN + 35 + size / 2;
  const left = center + size / 2 + 28;
  const full = height >= 260;
  ctx.save();
  const light = ctx.createRadialGradient(center, mid, 0, center, mid, WIDTH * 0.83);
  light.addColorStop(0, theme.accent);
  light.addColorStop(0.55, theme.felt);
  light.addColorStop(1, theme.ink);
  rect(ctx, light, MARGIN, top, WIDTH - 2 * MARGIN, height, 30);
  ctx.clip();
  ctx.save();
  ctx.translate(center, mid);
  const rays = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 1.6);
  rays.addColorStop(0, theme.gold);
  rays.addColorStop(1, 'transparent');
  ctx.fillStyle = rays;
  ctx.globalAlpha = 0.13;
  const ray = new Path2D('M0 0 L500 -30 V30 Z');
  for (let i = 0; i < 30; i++) {
    ctx.fill(ray);
    ctx.rotate(Math.PI / 15);
  }
  ctx.restore();
  ctx.lineWidth = 6;
  ctx.strokeStyle = theme.gold;
  ctx.stroke();
  ctx.restore();
  drawCrest(ctx, theme, center, mid, size);

  const scoreSize = Math.min(132, height * 0.46);
  const score = String(player.total);
  ctx.font = `750 ${scoreSize}px ${theme.display}`;
  const scoreWidth = Math.min(202, ctx.measureText(score).width);
  ctx.textAlign = 'right';
  ctx.fillStyle = theme.medals[0].fill;
  ctx.fillText(score, SCORE_RIGHT, mid - 16, scoreWidth);
  ctx.font = `700 27px ${theme.sans}`;
  ctx.letterSpacing = '3px';
  ctx.textAlign = 'center';
  ctx.fillText('PTS', SCORE_RIGHT - scoreWidth / 2, mid + scoreSize * 0.48);
  ctx.textAlign = 'left';
  const offset = Math.min(height * 0.325, 124);
  if (full) {
    ctx.font = `750 30px ${theme.sans}`;
    ctx.fillStyle = theme.gold;
    ctx.fillText(caption, left, mid - offset);
  }
  ctx.letterSpacing = '0px';
  ctx.fillStyle = theme.paper;
  fitLabel(ctx, player.playerName, left - 3, full ? mid : mid - 19,
    SCORE_RIGHT - scoreWidth - left - 34, theme.display, 750, nameSize, nameSize / 2);
  drawBids(ctx, theme, player, left, full ? mid + offset : mid + height * 0.28);
}

function drawBids(ctx: Context, theme: Theme, player: Player, x: number, y: number) {
  const first = player.place === 1;
  ctx.textAlign = 'left';
  ctx.fillStyle = first ? theme.mint : theme.muted;
  ctx.font = `550 ${first ? 33 : 28}px ${theme.sans}`;
  const label = `${player.bidsMade}/${player.roundsPlayed} bids`;
  ctx.fillText(label, x, y);
  const marks = x + ctx.measureText(label).width + 22;
  // Left to right, one mark per round. Shape also distinguishes made and missed bids.
  player.hits.forEach((made, i) => {
    const h = made ? 19 : 7;
    const color = made ? (first ? theme.gold : theme.accent) : theme.coral;
    rect(ctx, color, marks + i * 14, y - h / 2, 9, h, 4);
  });
}

function drawRank(ctx: Context, theme: Theme, row: Row, x: number, y: number) {
  const { rank, player, height } = row;
  const medal = theme.medals[player.place - 1];
  ctx.save();
  ctx.translate(x, y);
  ctx.textAlign = 'center';
  if (rank === 'L') {
    ctx.rotate(-0.14);
    ctx.font = `900 ${Math.min(160, height * 0.94)}px ${theme.display}`;
    ctx.fillStyle = theme.negative;
    ctx.fillText('L', 0, 5);
    ctx.fillStyle = theme.coral;
    ctx.fillText('L', 0, 0);
  } else if (medal) {
    const r = Math.min(height * 0.32, player.place === 2 ? 69 : 52);
    const shine = ctx.createLinearGradient(-r, -r, r, r);
    shine.addColorStop(0, medal.text);
    shine.addColorStop(0.32, medal.fill);
    shine.addColorStop(0.55, medal.text);
    shine.addColorStop(0.72, medal.fill);
    shine.addColorStop(1, medal.text);
    rect(ctx, shine, -r, -r, 2 * r, 2 * r, r);
    rect(ctx, medal.fill, -r * 0.85, -r * 0.85, r * 1.7, r * 1.7, r);
    ctx.strokeStyle = medal.text;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = `750 ${r * 1.45}px ${theme.display}`;
    ctx.fillStyle = medal.text;
    ctx.fillText(rank, 0, 2);
    shape(ctx, sparkle, theme.paper, r * 0.62, -r * 0.68, r * 0.55);
  } else {
    ctx.font = `650 48px ${theme.sans}`;
    ctx.fillStyle = theme.muted;
    ctx.fillText(rank, 0, 1);
  }
  ctx.restore();
}

function drawPlayerRow(ctx: Context, theme: Theme, row: Row) {
  const { player, top, height, nameSize } = row;
  const mid = top + height / 2;
  const podium = player.place <= 3;
  drawRank(ctx, theme, row, 138, mid);
  ctx.textAlign = 'right';
  ctx.fillStyle = player.total < 0 ? theme.negative : theme.felt;
  ctx.font = `700 ${nameSize * 1.2}px ${theme.display}`;
  const score = String(player.total);
  const scoreWidth = Math.min(182, ctx.measureText(score).width);
  ctx.fillText(score, SCORE_RIGHT, mid, scoreWidth);
  const left = 234;
  ctx.textAlign = 'left';
  ctx.fillStyle = theme.ink;
  fitLabel(ctx, player.playerName, left, mid - 17, SCORE_RIGHT - scoreWidth - left - 34,
    podium ? theme.display : theme.sans, podium ? 650 : 600, nameSize, Math.max(29, nameSize / 2));
  drawBids(ctx, theme, player, left, mid + nameSize * 0.54 + 7);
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
  const { height, rows } = scorecardLayout(card.standings);
  canvas.width = WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.textBaseline = 'middle';
  drawHeader(ctx, theme, card);
  const caption = card.tied ? 'TIED FOR FIRST' : `WON BY ${rows[0].player.total - rows[1].player.total}`;
  rows.forEach((row, index) => {
    if (row.player.place === 1) {
      drawWinner(ctx, theme, row, caption);
      return;
    }
    if (rows[index - 1].player.place === 1) {
      rect(ctx, theme.paper, MARGIN, row.top, WIDTH - 2 * MARGIN, height - FOOTER - row.top, 30);
    } else {
      ctx.fillStyle = theme.line;
      ctx.fillRect(MARGIN + 40, row.top, WIDTH - 2 * (MARGIN + 40), 2);
    }
    drawPlayerRow(ctx, theme, row);
  });
  drawBrand(ctx, theme);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not encode the scorecard.');
  return new File([blob], filename, { type: 'image/png' });
}
