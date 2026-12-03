import { useEffect, useRef, useState } from 'react';
import { createChart, IChartApi, ISeriesApi, CandlestickData, HistogramData, SeriesMarker, Time } from 'lightweight-charts';
import { Socket } from 'socket.io-client';
import { Candle, Player, TradeRecord } from '../types';

interface Props {
  socket: Socket;
  player: Player;
  candles: Candle[];
}

export default function TradingView({ socket, player, candles }: Props) {
  const chartRef = useRef<HTMLDivElement>(null);
  const chartApi = useRef<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeries = useRef<ISeriesApi<'Histogram'> | null>(null);

  const currentPrice = candles.length > 0 ? candles[candles.length - 1].close : 0;
  const portfolioValue = player.usdBalance + player.coinBalance * currentPrice;

  // Init chart
  useEffect(() => {
    if (!chartRef.current) return;
    const chart = createChart(chartRef.current, {
      layout: { background: { color: '#020617' }, textColor: '#94a3b8' },
      grid: { vertLines: { color: '#1e293b' }, horzLines: { color: '#1e293b' } },
      width: chartRef.current.clientWidth,
      height: 380,
      timeScale: { timeVisible: true, secondsVisible: false },
    });
    chartApi.current = chart;

    candleSeries.current = chart.addCandlestickSeries({
      upColor: '#10b981', downColor: '#ef4444',
      borderUpColor: '#10b981', borderDownColor: '#ef4444',
      wickUpColor: '#10b981', wickDownColor: '#ef4444',
    });

    volumeSeries.current = chart.addHistogramSeries({
      color: '#334155',
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
    });
    chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });

    const ro = new ResizeObserver(() => {
      if (chartRef.current) chart.applyOptions({ width: chartRef.current.clientWidth });
    });
    ro.observe(chartRef.current);

    return () => { ro.disconnect(); chart.remove(); };
  }, []);

  // Update candles
  useEffect(() => {
    if (!candleSeries.current || !volumeSeries.current) return;
    const cdData: CandlestickData[] = candles.map(c => ({
      time: c.time as Time, open: c.open, high: c.high, low: c.low, close: c.close,
    }));
    const volData: HistogramData[] = candles.map(c => ({
      time: c.time as Time,
      value: c.volume,
      color: c.close >= c.open ? '#065f4620' : '#7f1d1d20',
    }));
    candleSeries.current.setData(cdData);
    volumeSeries.current.setData(volData);
    updateMarkers(player.trades);
  }, [candles]);

  const updateMarkers = (trades: TradeRecord[]) => {
    if (!candleSeries.current || candles.length === 0) return;
    const markers: SeriesMarker<Time>[] = trades.map(t => ({
      time: (candles.find(c => c.time >= Math.floor(t.time / 1000))?.time ?? candles[0].time) as Time,
      position: t.type === 'BUY' ? 'belowBar' : 'aboveBar',
      color: t.type === 'BUY' ? '#10b981' : '#ef4444',
      shape: t.type === 'BUY' ? 'arrowUp' : 'arrowDown',
      text: `${t.type} $${t.price.toFixed(2)}`,
    }));
    candleSeries.current.setMarkers(markers);
  };

  useEffect(() => { updateMarkers(player.trades); }, [player.trades]);

  const [tradeInput, setTradeInput] = useState('');

  const maxBuyCoins = currentPrice > 0 ? player.usdBalance / currentPrice : 0;

  const executeSell = (coins: number) => {
    if (coins <= 0 || currentPrice <= 0) return;
    socket.emit('trade', { type: 'SELL', coins });
    setTradeInput('');
  };

  const executeBuy = (coins: number) => {
    if (coins <= 0 || currentPrice <= 0) return;
    socket.emit('trade', { type: 'BUY', coins });
    setTradeInput('');
  };

  return (
    <div className="min-h-screen p-4 max-w-6xl mx-auto">
      {/* HUD */}
      <div className="grid grid-cols-4 gap-3 mb-4">
        <div className="bg-slate-900 border border-slate-700 rounded-lg p-3 text-center">
          <div className="text-slate-400 text-xs">PRICE</div>
          <div className="text-slate-100 font-bold text-lg">${currentPrice.toFixed(2)}</div>
        </div>
        <div className="bg-slate-900 border border-slate-700 rounded-lg p-3 text-center">
          <div className="text-slate-400 text-xs">COINS HELD</div>
          <div className="text-amber-400 font-bold text-lg">{player.coinBalance.toFixed(4)}</div>
        </div>
        <div className="bg-slate-900 border border-slate-700 rounded-lg p-3 text-center">
          <div className="text-slate-400 text-xs">REALIZED USD</div>
          <div className="text-emerald-400 font-bold text-lg">${player.usdBalance.toFixed(2)}</div>
        </div>
        <div className="bg-slate-900 border border-slate-700 rounded-lg p-3 text-center">
          <div className="text-slate-400 text-xs">PORTFOLIO</div>
          <div className="text-emerald-300 font-bold text-lg">${portfolioValue.toFixed(2)}</div>
        </div>
      </div>

      {/* Chart */}
      <div className="bg-slate-900 border border-slate-700 rounded-xl p-3 mb-4">
        <div ref={chartRef} className="w-full" />
      </div>

      {/* Trade Controls */}
      <div className="bg-slate-900 border border-slate-700 rounded-xl p-4">
        {/* Amount input */}
        <div className="flex gap-2 mb-3">
          <div className="flex-1">
            <div className="text-slate-400 text-xs mb-1">Amount (coins)</div>
            <input
              type="number"
              min={0}
              placeholder="0.0000"
              value={tradeInput}
              onChange={e => setTradeInput(e.target.value)}
              className="w-full bg-slate-800 border border-slate-600 rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="text-slate-500 text-xs mt-5">
            ≈ ${((parseFloat(tradeInput) || 0) * currentPrice).toFixed(2)} USD
          </div>
        </div>

        {/* Quick-fill buttons */}
        <div className="flex gap-2 mb-3">
          {[0.25, 0.5, 0.75, 1].map(f => (
            <button key={f} onClick={() => setTradeInput((player.coinBalance * f).toFixed(4))}
              className="flex-1 text-xs bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 py-1 rounded transition-colors">
              {f * 100}%
            </button>
          ))}
          <button onClick={() => setTradeInput(maxBuyCoins.toFixed(4))}
            className="flex-1 text-xs bg-slate-800 hover:bg-slate-700 border border-slate-600 text-emerald-300 py-1 rounded transition-colors">
            Max Buy
          </button>
        </div>

        {/* Buy / Sell */}
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => executeSell(parseFloat(tradeInput) || player.coinBalance)}
            disabled={player.coinBalance <= 0 || currentPrice <= 0}
            className="bg-red-800 hover:bg-red-700 disabled:opacity-40 border border-red-600 text-red-200 font-bold py-3 rounded-lg transition-colors"
          >
            Sell {tradeInput ? `${tradeInput} coins` : 'All'}
          </button>
          <button
            onClick={() => executeBuy(parseFloat(tradeInput) || maxBuyCoins)}
            disabled={player.usdBalance <= 0 || currentPrice <= 0}
            className="bg-emerald-800 hover:bg-emerald-700 disabled:opacity-40 border border-emerald-600 text-emerald-200 font-bold py-3 rounded-lg transition-colors"
          >
            Buy {tradeInput ? `${tradeInput} coins` : 'Max'}
          </button>
        </div>
      </div>

      {/* Recent Trades */}
      {player.trades.length > 0 && (
        <div className="mt-4 bg-slate-900 border border-slate-700 rounded-xl p-4">
          <h3 className="text-slate-400 text-sm font-bold mb-2">Recent Trades</h3>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {[...player.trades].reverse().slice(0, 10).map((t, i) => (
              <div key={i} className="flex justify-between text-xs">
                <span className={t.type === 'BUY' ? 'text-emerald-400' : 'text-red-400'}>{t.type}</span>
                <span className="text-slate-300">{t.coins.toFixed(4)} coins @ ${t.price.toFixed(2)}</span>
                <span className="text-slate-400">${t.usd.toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
