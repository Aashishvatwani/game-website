import { Candle } from './types';

function noise(pct = 0.015): number {
  return 1 + (Math.random() * 2 - 1) * pct;
}

function makeCandle(time: number, open: number, close: number, volBase: number): Candle {
  const hi = Math.max(open, close) * noise(0.02);
  const lo = Math.min(open, close) * (1 - Math.random() * 0.02);
  return {
    time,
    open: parseFloat((open * noise()).toFixed(2)),
    high: parseFloat(hi.toFixed(2)),
    low: parseFloat(lo.toFixed(2)),
    close: parseFloat((close * noise()).toFixed(2)),
    volume: parseFloat((volBase * noise(0.3)).toFixed(0)),
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function generateCandles(startTime: number): Candle[] {
  const candles: Candle[] = [];
  const interval = 5; // seconds per candle

  // Segment 1: Bull Flag (candles 0–95)
  // Rally $10 -> $28 (0-49), consolidate $28 -> $24 (50-74), breakout $24 -> $45 (75-95)
  for (let i = 0; i < 50; i++) {
    const t = i / 49;
    const o = lerp(10, 28, t);
    const c = lerp(10, 28, (i + 1) / 49);
    candles.push(makeCandle(startTime + i * interval, o, c, 5000 + i * 80));
  }
  for (let i = 0; i < 25; i++) {
    const t = i / 24;
    const o = lerp(28, 24, t);
    const c = lerp(28, 24, (i + 1) / 24);
    candles.push(makeCandle(startTime + (50 + i) * interval, o, c, 3000));
  }
  for (let i = 0; i < 21; i++) {
    const t = i / 20;
    const o = lerp(24, 45, t);
    const c = lerp(24, 45, (i + 1) / 20);
    candles.push(makeCandle(startTime + (75 + i) * interval, o, c, 7000 + i * 100));
  }

  // Segment 2: Head & Shoulders (candles 96–205)
  // Left shoulder $45->$48->$42 (96-125), Head $42->$62->$42 (126-175), Right shoulder $42->$50->$42 (176-205), breakdown $42->$22 (180-205)
  for (let i = 0; i < 15; i++) {
    const t = i / 14;
    const o = lerp(45, 48, t);
    const c = lerp(45, 48, (i + 1) / 14);
    candles.push(makeCandle(startTime + (96 + i) * interval, o, c, 4000));
  }
  for (let i = 0; i < 15; i++) {
    const t = i / 14;
    const o = lerp(48, 42, t);
    const c = lerp(48, 42, (i + 1) / 14);
    candles.push(makeCandle(startTime + (111 + i) * interval, o, c, 4500));
  }
  for (let i = 0; i < 25; i++) {
    const t = i / 24;
    const o = lerp(42, 62, t);
    const c = lerp(42, 62, (i + 1) / 24);
    candles.push(makeCandle(startTime + (126 + i) * interval, o, c, 8000 + i * 100));
  }
  for (let i = 0; i < 25; i++) {
    const t = i / 24;
    const o = lerp(62, 42, t);
    const c = lerp(62, 42, (i + 1) / 24);
    candles.push(makeCandle(startTime + (151 + i) * interval, o, c, 6000));
  }
  for (let i = 0; i < 15; i++) {
    const t = i / 14;
    const o = lerp(42, 50, t);
    const c = lerp(42, 50, (i + 1) / 14);
    candles.push(makeCandle(startTime + (176 + i) * interval, o, c, 3500));
  }
  for (let i = 0; i < 15; i++) {
    const t = i / 14;
    const o = lerp(50, 22, t);
    const c = lerp(50, 22, (i + 1) / 14);
    candles.push(makeCandle(startTime + (191 + i) * interval, o, c, 9000 + i * 200));
  }

  // Segment 3: Double Bottom + Bull Trap (candles 206–300)
  // Double bounce at $20 (206-249), breakout $20->$55 (250-274), crash $55->$12 (275-300)
  for (let i = 0; i < 22; i++) {
    const mid = 10;
    const t = i / 21;
    const wave = Math.sin(t * Math.PI * 2) * 4;
    const base = 20 + wave;
    candles.push(makeCandle(startTime + (206 + i) * interval, base, base + (Math.random() - 0.5) * 2, 3000));
  }
  for (let i = 0; i < 22; i++) {
    const t = i / 21;
    const wave = Math.sin(t * Math.PI * 2) * 3;
    const base = 20 + wave;
    candles.push(makeCandle(startTime + (228 + i) * interval, base, base + (Math.random() - 0.5) * 2, 3200));
  }
  for (let i = 0; i < 25; i++) {
    const t = i / 24;
    const o = lerp(20, 55, t);
    const c = lerp(20, 55, (i + 1) / 24);
    candles.push(makeCandle(startTime + (250 + i) * interval, o, c, 10000 + i * 200));
  }
  for (let i = 0; i < 25; i++) {
    const t = i / 24;
    const o = lerp(55, 12, t);
    const c = lerp(55, 12, (i + 1) / 24);
    candles.push(makeCandle(startTime + (275 + i) * interval, o, c, 12000 + i * 300));
  }

  return candles.slice(0, 300);
}
